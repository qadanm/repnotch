import XCTest
@testable import RepnotchCompanion

final class ContractTests: XCTestCase {
    private func fixtureData() throws -> Data {
        guard let url = Bundle(for: ContractTests.self).url(forResource: "events.fixture", withExtension: "json") else {
            throw XCTSkip("events.fixture.json missing from test bundle")
        }
        return try Data(contentsOf: url)
    }

    func testFixtureDecodesAndValidates() throws {
        let events = try JSONDecoder().decode([HealthEvent].self, from: fixtureData())
        XCTAssertEqual(events.count, 4)
        XCTAssertTrue(events.allSatisfy { $0.validate() })
        XCTAssertEqual(events[0].kind, .walk)
        XCTAssertEqual(events[0].payload.distanceM ?? -1, 1609.344, accuracy: 0.0001)
        XCTAssertEqual(events[1].payload.distanceM, nil)
        XCTAssertEqual(events[2].kind, .bodyMass)
        XCTAssertEqual(events[2].payload.kg, 82 as Double? ?? nil)
        XCTAssertEqual(events[3].kind, .deleteWalk)
    }

    func testPayloadEncodingMatchesVersionOneContract() throws {
        let events = try JSONDecoder().decode([HealthEvent].self, from: fixtureData())
        for event in events {
            let data = try JSONEncoder().encode(event)
            let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
            let payload = try XCTUnwrap(object["payload"] as? [String: Any])
            switch event.kind {
            case .walk:
                XCTAssertEqual(Set(payload.keys), ["endAt", "distanceM"])
                XCTAssertTrue(payload["distanceM"] is NSNull || payload["distanceM"] is NSNumber)
            case .bodyMass:
                XCTAssertEqual(Set(payload.keys), ["kg"])
            case .deleteWalk, .deleteBodyMass:
                XCTAssertTrue(payload.isEmpty)
            }
            XCTAssertEqual(object["source"] as? String, "apple-health")
            XCTAssertEqual(object["version"] as? Int, 1)
        }
    }

    func testDeterministicOperationIdsAreStableAndSeparated() {
        let source = UUID(uuidString: "10000000-0000-4000-8000-000000000001")!
        let a = HealthEvent.deterministicOperationId(kind: "walk", sourceId: source, value: "sample-uuid")
        let b = HealthEvent.deterministicOperationId(kind: "walk", sourceId: source, value: "sample-uuid")
        let c = HealthEvent.deterministicOperationId(kind: "walk", sourceId: source, value: "other-uuid")
        let d = HealthEvent.deterministicOperationId(kind: "delete-walk", sourceId: source, value: "sample-uuid")
        let otherSource = HealthEvent.deterministicOperationId(
            kind: "walk",
            sourceId: UUID(uuidString: "20000000-0000-4000-8000-000000000002")!,
            value: "sample-uuid"
        )
        XCTAssertEqual(a, b)
        XCTAssertNotEqual(a, c)
        XCTAssertNotEqual(a, d)
        XCTAssertNotEqual(a, otherSource)
        XCTAssertEqual(a.uuidString.count, 36)
        XCTAssertNotNil(UUID(uuidString: a.uuidString))
    }

    func testEventValidationRejectsInvalidSamples() throws {
        let source = UUID()
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertThrowsError(try HealthEvent.walking(operationId: UUID(), sourceId: source, start: start, end: start, distanceM: 100))
        XCTAssertThrowsError(try HealthEvent.walking(operationId: UUID(), sourceId: source, start: start, end: start.addingTimeInterval(60), distanceM: -1))
        XCTAssertThrowsError(try HealthEvent.walking(operationId: UUID(), sourceId: source, start: start, end: start.addingTimeInterval(60), distanceM: 2_000_000))
        XCTAssertThrowsError(try HealthEvent.bodyMass(operationId: UUID(), sourceId: source, at: start, kg: 0))
        let valid = try HealthEvent.walking(operationId: UUID(), sourceId: source, start: start, end: start.addingTimeInterval(1200), distanceM: nil)
        XCTAssertTrue(valid.validate())
        XCTAssertEqual(valid.eventAt, HealthEvent.utc(start))
        XCTAssertNotNil(HealthEvent.date(fromUTC: valid.eventAt))
    }

    func testPairingLinkAndHostPolicy() throws {
        let challenge = String(repeating: "a", count: 43)
        let raw = "repnotch://pair?host=\(("https://repnotch.example.ts.net").addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)!)&challenge=\(challenge)"
        let link = try XCTUnwrap(PairingLink.parse(raw))
        XCTAssertEqual(link.host.absoluteString, "https://repnotch.example.ts.net")
        XCTAssertEqual(link.challenge, challenge)
        XCTAssertNil(PairingLink.parse("repnotch://pair?host=https%3A%2F%2Fexample.com&challenge=short"))
        XCTAssertNil(PairingLink.parse("https://example.com/other"))

        XCTAssertEqual(try HostPolicy.normalizedHost("repnotch.example.ts.net").absoluteString, "https://repnotch.example.ts.net")
        XCTAssertEqual(try HostPolicy.normalizedHost("https://host.example/base/").absoluteString, "https://host.example/base")
        XCTAssertThrowsError(try HostPolicy.normalizedHost("http://example.com"))
        XCTAssertThrowsError(try HostPolicy.normalizedHost("ftp://example.com"))
        XCTAssertThrowsError(try HostPolicy.normalizedHost("https://user:pass@example.com"))
        XCTAssertThrowsError(try HostPolicy.normalizedHost("https://example.com/?token=x"))
        // Debug builds allow loopback HTTP for simulator development only.
        XCTAssertEqual(try HostPolicy.normalizedHost("http://localhost:3032").absoluteString, "http://localhost:3032")
        XCTAssertEqual(try HostPolicy.normalizedHost("http://127.0.0.1:3032").absoluteString, "http://127.0.0.1:3032")
    }

    func testLocalStoreCommitsQueueAndAnchorsAtomically() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("repnotch-store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: dir) }
        let source = UUID()
        let start = Date(timeIntervalSince1970: 1_800_000_000)
        let walk = try HealthEvent.walking(operationId: UUID(), sourceId: source, start: start, end: start.addingTimeInterval(600), distanceM: 800)
        let mass = try HealthEvent.bodyMass(operationId: UUID(), sourceId: source, at: start, kg: 80)
        let store = LocalStore(directoryURL: dir)
        XCTAssertTrue(store.state.events.isEmpty)
        try store.commitScan(events: [walk, mass], workoutAnchor: Data("anchor-w".utf8), bodyMassAnchor: Data("anchor-m".utf8))
        XCTAssertEqual(store.state.events.count, 2)
        XCTAssertEqual(store.state.workoutAnchor, Data("anchor-w".utf8))

        // Reopen from disk: queue and anchors survived the single atomic write.
        let reopened = LocalStore(directoryURL: dir)
        XCTAssertEqual(reopened.state.events.map(\.id), [QueuedEvent(event: walk).id, QueuedEvent(event: mass).id])
        XCTAssertEqual(reopened.state.workoutAnchor, Data("anchor-w".utf8))
        XCTAssertEqual(reopened.state.bodyMassAnchor, Data("anchor-m".utf8))

        // Re-committing the same event deduplicates it; a new event appends.
        let secondWalk = try HealthEvent.walking(operationId: UUID(), sourceId: source, start: start.addingTimeInterval(3600), end: start.addingTimeInterval(4200), distanceM: nil)
        try reopened.commitScan(events: [walk, secondWalk], workoutAnchor: Data("anchor-w2".utf8), bodyMassAnchor: nil)
        XCTAssertEqual(reopened.state.events.count, 3)
        XCTAssertEqual(reopened.state.workoutAnchor, Data("anchor-w2".utf8))
        XCTAssertEqual(reopened.state.bodyMassAnchor, Data("anchor-m".utf8))

        // Update attempts/lastError without changing the immutable event body.
        var queued = reopened.state.events[0]
        queued.attempts = 2
        queued.lastError = "offline"
        try reopened.update(queued)
        XCTAssertEqual(reopened.state.events[0].attempts, 2)
        XCTAssertEqual(reopened.state.events[0].event, walk)

        try reopened.remove(id: queued.id)
        XCTAssertEqual(reopened.state.events.count, 2)
        try reopened.clearQueue()
        XCTAssertTrue(reopened.state.events.isEmpty)
        // Clearing the queue keeps anchors so already-confirmed samples aren't re-read.
        XCTAssertEqual(reopened.state.workoutAnchor, Data("anchor-w2".utf8))
        try reopened.clearAll()
        XCTAssertNil(reopened.state.workoutAnchor)
        XCTAssertNil(reopened.state.bodyMassAnchor)
    }
}
