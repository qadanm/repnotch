import XCTest
@testable import RepnotchCompanion

final class ContractTests: XCTestCase {
    private func fixtureData() throws -> Data {
        guard let url = Bundle(for: ContractTests.self).url(forResource: "events.fixture", withExtension: "json") else {
            throw XCTSkip("events.fixture.json missing from test bundle")
        }
        return try Data(contentsOf: url)
    }

    private let accountBinding = "acct_0123456789abcdef0123456789abcdef"
    private let sourceId = UUID(uuidString: "10000000-0000-4000-8000-000000000001")!
    private let hkUUID = UUID(uuidString: "20000000-0000-4000-8000-000000000002")!
    private let start = Date(timeIntervalSince1970: 1_800_000_000)

    func testFixtureDecodesAndValidates() throws {
        let events = try JSONDecoder().decode([HealthEvent].self, from: fixtureData())
        XCTAssertEqual(events.count, 4)
        XCTAssertTrue(events.allSatisfy { $0.validate() })
        XCTAssertEqual(events[0].kind, .walk)
        XCTAssertEqual(events[0].payload.distanceM ?? -1, 1609.344, accuracy: 0.0001)
        XCTAssertNil(events[1].payload.distanceM)
        XCTAssertEqual(events[2].kind, .bodyMass)
        XCTAssertEqual(events[2].payload.kg, 82)
        XCTAssertEqual(events[3].kind, .deleteWalk)
        XCTAssertTrue(events.allSatisfy { $0.version == 1 && $0.sampleKey == nil })
    }

    func testV2FactoriesProduceStableIdentityAndCanonicalFingerprints() throws {
        let walk1 = try HealthEvent.walkingV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            start: start,
            end: start.addingTimeInterval(1200),
            distanceM: 1609.344
        )
        let walk2 = try HealthEvent.walkingV2(
            accountBinding: accountBinding,
            sourceId: UUID(),
            healthKitUUID: hkUUID,
            start: start,
            end: start.addingTimeInterval(1200),
            distanceM: 1609.344
        )
        XCTAssertEqual(walk1.version, 2)
        XCTAssertEqual(walk1.sampleKey, walk2.sampleKey)
        XCTAssertEqual(walk1.operationId, walk2.operationId)
        XCTAssertTrue(HealthEvent.isValidSampleKey(try XCTUnwrap(walk1.sampleKey)))
        XCTAssertTrue(walk1.validate())
        // Fingerprint covers the canonical v2 fields including sourceId;
        // identical events produce the same fingerprint.
        let walkSame = try HealthEvent.walkingV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            start: start,
            end: start.addingTimeInterval(1200),
            distanceM: 1609.344
        )
        XCTAssertEqual(walk1.canonicalFingerprint(), walkSame.canonicalFingerprint())
        XCTAssertNotEqual(walk1.canonicalFingerprint(), walk2.canonicalFingerprint())
        XCTAssertEqual(walk1.canonicalFingerprint().count, 64)

        let otherAccount = try HealthEvent.walkingV2(
            accountBinding: "acct_other",
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            start: start,
            end: start.addingTimeInterval(1200),
            distanceM: 1609.344
        )
        XCTAssertNotEqual(walk1.sampleKey, otherAccount.sampleKey)
        XCTAssertNotEqual(walk1.operationId, otherAccount.operationId)

        let differentDistance = try HealthEvent.walkingV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            start: start,
            end: start.addingTimeInterval(1200),
            distanceM: 1500
        )
        XCTAssertNotEqual(walk1.canonicalFingerprint(), differentDistance.canonicalFingerprint())

        let mass = try HealthEvent.bodyMassV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            at: start,
            kg: 82
        )
        XCTAssertTrue(mass.validate())
        XCTAssertNotEqual(walk1.sampleKey, mass.sampleKey)
        XCTAssertNotEqual(walk1.operationId, mass.operationId)

        // Deletion uses the SAME stable sampleKey as the original walk and
        // excludes the observation wall-clock from its canonical fingerprint.
        let deletionEarly = HealthEvent.deleteWalkV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            observedAt: start.addingTimeInterval(5000)
        )
        let deletionLate = HealthEvent.deleteWalkV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: hkUUID,
            observedAt: start.addingTimeInterval(9000)
        )
        XCTAssertEqual(deletionEarly.kind, .deleteWalk)
        XCTAssertEqual(deletionEarly.sampleKey, walk1.sampleKey)
        XCTAssertEqual(deletionEarly.validate(), true)
        XCTAssertEqual(deletionEarly.canonicalFingerprint(), deletionLate.canonicalFingerprint())

        // JSON shape carries sampleKey only for v2.
        let encoded = try JSONEncoder().encode(walk1)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        XCTAssertEqual(object["version"] as? Int, 2)
        XCTAssertEqual(object["sampleKey"] as? String, walk1.sampleKey)
        XCTAssertEqual(object["kind"] as? String, "walk")
    }

    func testPayloadEncodingMatchesVersionOneFixtureContract() throws {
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
            XCTAssertNil(object["sampleKey"])
        }
    }

    func testEventValidationRejectsInvalidSamples() throws {
        XCTAssertThrowsError(try HealthEvent.walkingV2(accountBinding: accountBinding, sourceId: sourceId, healthKitUUID: hkUUID, start: start, end: start, distanceM: 100))
        XCTAssertThrowsError(try HealthEvent.walkingV2(accountBinding: accountBinding, sourceId: sourceId, healthKitUUID: hkUUID, start: start, end: start.addingTimeInterval(60), distanceM: -1))
        XCTAssertThrowsError(try HealthEvent.walkingV2(accountBinding: accountBinding, sourceId: sourceId, healthKitUUID: hkUUID, start: start, end: start.addingTimeInterval(60), distanceM: 2_000_000))
        XCTAssertThrowsError(try HealthEvent.bodyMassV2(accountBinding: accountBinding, sourceId: sourceId, healthKitUUID: hkUUID, at: start, kg: 0))
        let validV2 = try HealthEvent.walkingV2(accountBinding: accountBinding, sourceId: sourceId, healthKitUUID: hkUUID, start: start, end: start.addingTimeInterval(1200), distanceM: nil)
        XCTAssertTrue(validV2.validate())
        XCTAssertEqual(validV2.eventAt, HealthEvent.utc(start))
        XCTAssertNotNil(HealthEvent.date(fromUTC: validV2.eventAt))
        // v1 with a sampleKey or v2 without one is invalid.
        let v1 = try HealthEvent.walking(operationId: UUID(), sourceId: sourceId, start: start, end: start.addingTimeInterval(60), distanceM: 100)
        let v1WithKey = HealthEvent(version: 1, operationId: v1.operationId, source: v1.source, sourceId: v1.sourceId, kind: v1.kind, eventAt: v1.eventAt, sampleKey: validV2.sampleKey, payload: v1.payload)
        XCTAssertFalse(v1WithKey.validate())
        let v2WithoutKey = HealthEvent(version: 2, operationId: v1.operationId, source: v1.source, sourceId: v1.sourceId, kind: v1.kind, eventAt: v1.eventAt, sampleKey: nil, payload: v1.payload)
        XCTAssertFalse(v2WithoutKey.validate())
        let badKey = HealthEvent(version: 2, operationId: v1.operationId, source: v1.source, sourceId: v1.sourceId, kind: v1.kind, eventAt: v1.eventAt, sampleKey: "not-a-key", payload: v1.payload)
        XCTAssertFalse(badKey.validate())
    }

    func testPairingLinkAndHostPolicyAndOrigin() throws {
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
        XCTAssertEqual(try HostPolicy.normalizedHost("http://localhost:3032").absoluteString, "http://localhost:3032")
        XCTAssertEqual(try HostPolicy.normalizedHost("http://127.0.0.1:3032").absoluteString, "http://127.0.0.1:3032")
        XCTAssertEqual(HostPolicy.normalizedOrigin(URL(string: "HTTPS://Repnotch.Example.TS.NET:443/base?x=1")!), "https://repnotch.example.ts.net:443")
        XCTAssertEqual(HostPolicy.normalizedOrigin(URL(string: "http://localhost:3032/")!), "http://localhost:3032")
    }

    private func makeBinding(_ suffix: String, instance: String = "inst_1", origin: String = "https://host.invalid") -> VerifiedBinding {
        VerifiedBinding(origin: origin, instanceId: instance, accountBinding: "acct_\(suffix)", deviceId: "device_\(suffix)", epoch: 1)
    }

    private func makeWalk(seed: UUID = UUID()) throws -> HealthEvent {
        try HealthEvent.walkingV2(
            accountBinding: accountBinding,
            sourceId: sourceId,
            healthKitUUID: seed,
            start: start,
            end: start.addingTimeInterval(600),
            distanceM: 800
        )
    }

    func testPartitionedStoreIsBoundAtomicAndNeverCoercesCorruption() throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("repnotch-v2-store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: base) }
        let store = LocalStore(baseDirectory: base)
        let bindingA = makeBinding("a")
        let keyA = PartitionKey(bindingA)
        let storeA = store.partition(for: keyA)
        XCTAssertEqual(storeA.status, .absent)
        XCTAssertTrue(storeA.state.events.isEmpty)

        let walk = try makeWalk()
        let newer = try makeWalk(seed: UUID())
        let preview = PendingPreview(
            id: "preview-1",
            mode: "incremental",
            windowStart: start.addingTimeInterval(-1000),
            windowEnd: start,
            includesBodyMass: true,
            events: [walk],
            workoutAnchor: Data("anchor-w".utf8),
            bodyMassAnchor: Data("anchor-m".utf8),
            complete: true,
            startedAt: start
        )
        // Commit queue changes + preview in one checked manifest write.
        try storeA.commit(
            events: [walk],
            workoutAnchor: Data("anchor-w".utf8),
            bodyMassAnchor: Data("anchor-m".utf8),
            incrementalStart: start.addingTimeInterval(-1000),
            pendingPreview: preview
        )
        XCTAssertEqual(storeA.status, .loaded)
        XCTAssertEqual(storeA.state.events.count, 1)
        XCTAssertEqual(storeA.state.pendingPreview, preview)

        // Reopen from disk: everything survived; dedupe ignores same op ID.
        let reopened = store.partition(for: keyA)
        XCTAssertEqual(reopened.status, .loaded)
        XCTAssertEqual(reopened.state.events, [QueuedEvent(event: walk, queuedAt: reopened.state.events[0].queuedAt)])
        XCTAssertEqual(reopened.state.workoutAnchor, Data("anchor-w".utf8))
        XCTAssertEqual(reopened.state.incrementalStart, start.addingTimeInterval(-1000))
        try reopened.commit(events: [walk])
        XCTAssertEqual(reopened.state.events.count, 1)

        // Another account/instance/device gets a different empty partition:
        // the same host name never resumes a foreign queue.
        let bindingB = makeBinding("b")
        let storeB = store.partition(for: PartitionKey(bindingB))
        XCTAssertEqual(storeB.status, .absent)
        XCTAssertTrue(storeB.state.events.isEmpty)
        XCTAssertNotEqual(PartitionKey(bindingA).storageKey, PartitionKey(bindingB).storageKey)
        XCTAssertNotEqual(
            PartitionKey(bindingA).storageKey,
            PartitionKey(makeBinding("a", instance: "inst_2")).storageKey
        )
        XCTAssertNotEqual(
            PartitionKey(bindingA).storageKey,
            PartitionKey(makeBinding("a", origin: "https://other.invalid")).storageKey
        )

        // Update attempts/lastError without mutating the immutable event body.
        var queued = reopened.state.events[0]
        queued.attempts = 2
        queued.lastError = "offline"
        try reopened.update(queued)
        XCTAssertEqual(reopened.state.events[0].attempts, 2)
        XCTAssertEqual(reopened.state.events[0].event, walk)

        // Confirming a preview adds events + clears preview atomically.
        try reopened.commit(events: [newer], clearPreview: true)
        XCTAssertEqual(reopened.state.events.count, 2)
        XCTAssertNil(reopened.state.pendingPreview)
        try reopened.remove(id: QueuedEvent(event: walk).id)
        XCTAssertEqual(reopened.state.events.count, 1)
        try reopened.clearQueue()
        XCTAssertTrue(reopened.state.events.isEmpty)
        // Clearing queue keeps anchors; clearAll resets them.
        XCTAssertEqual(reopened.state.workoutAnchor, Data("anchor-w".utf8))
        try reopened.clearAll()
        XCTAssertNil(reopened.state.workoutAnchor)
        XCTAssertNil(reopened.state.incrementalStart)

        // Corrupt bytes are preserved, never treated as empty, never overwritten.
        let rawCorrupt = Data("{ definitely not a manifest".utf8)
        try rawCorrupt.write(to: reopened.fileURL)
        let corruptStore = store.partition(for: keyA)
        if case .corrupt = corruptStore.status {} else { XCTFail("expected corrupt status") }
        XCTAssertTrue(corruptStore.state.events.isEmpty)
        XCTAssertThrowsError(try corruptStore.commit(events: [walk])) { error in
            if case LocalStoreError.blocked(_) = error {} else { XCTFail("expected blocked error") }
        }
        XCTAssertEqual(try Data(contentsOf: corruptStore.fileURL), rawCorrupt)
        let exportDir = base.appendingPathComponent("exports")
        let exported = try corruptStore.exportRaw(into: exportDir)
        XCTAssertEqual(try Data(contentsOf: exported), rawCorrupt)

        // Checksum mismatch is corrupt too.
        let goodData = try Data(contentsOf: corruptStore.fileURL)
        XCTAssertGreaterThan(goodData.count, 0)
        let base2 = FileManager.default.temporaryDirectory.appendingPathComponent("repnotch-v2-store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: base2) }
        let store2 = LocalStore(baseDirectory: base2)
        let p2 = store2.partition(for: PartitionKey(bindingA))
        try p2.commit(events: [walk])
        var json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: p2.fileURL)) as? [String: Any])
        json["checksum"] = String(repeating: "0", count: 64)
        try JSONSerialization.data(withJSONObject: json).write(to: p2.fileURL)
        let tampered = store2.partition(for: PartitionKey(bindingA))
        if case .corrupt = tampered.status {} else { XCTFail("expected checksum corrupt status") }
        XCTAssertThrowsError(try tampered.commit(events: [walk]))

        // Unsupported future schema is not downgraded or overwritten.
        json["schemaVersion"] = 999
        try JSONSerialization.data(withJSONObject: json).write(to: p2.fileURL)
        let future = store2.partition(for: PartitionKey(bindingA))
        XCTAssertEqual(future.status, .unsupportedVersion(999))
        XCTAssertThrowsError(try future.commit(events: [walk]))

        // Legacy global v1 data is never attached; explicit quarantine keeps
        // raw bytes exportable.
        let legacyData = Data("{\"events\":[{\"legacy\":true}]}".utf8)
        try legacyData.write(to: store.legacyFileURL)
        if case .hasData(let bytes, _) = store.inspectLegacy() {
            XCTAssertEqual(bytes, legacyData.count)
        } else {
            XCTFail("expected legacy data inspection")
        }
        let freshAfterLegacy = store.partition(for: PartitionKey(makeBinding("legacy")))
        XCTAssertEqual(freshAfterLegacy.status, .absent)
        XCTAssertTrue(freshAfterLegacy.state.events.isEmpty)
        let quarantined = try XCTUnwrap(try store.quarantineLegacy())
        XCTAssertEqual(try Data(contentsOf: quarantined), legacyData)
        XCTAssertEqual(store.inspectLegacy(), .absent)
        XCTAssertEqual(store.quarantinedFiles().count, 1)
        try store.removeQuarantinedFile(quarantined)
        XCTAssertEqual(store.quarantinedFiles().count, 0)
    }

    func testSharedWatchMirrorContract() throws {
        let now = 1_000_000.0
        let snapshot = WatchMirrorSnapshot(
            v: 1,
            sessionId: "session-1",
            epoch: 2,
            seq: 4,
            sentAt: now,
            expiresAt: now + 60_000,
            mode: "rest",
            done: 1,
            total: 16,
            station: "Leg press",
            restEndsAt: now + 30_000
        )
        XCTAssertTrue(snapshot.isValid)
        XCTAssertEqual(watchMirrorState(snapshot, nowMs: now + 5000), WatchMirrorDisplayState(kind: .rest, remainingMs: 25_000))
        XCTAssertEqual(watchMirrorState(snapshot, nowMs: now + 31000), WatchMirrorDisplayState(kind: .rest, remainingMs: 0))
        XCTAssertEqual(watchMirrorState(snapshot, nowMs: now + 60_000), WatchMirrorDisplayState(kind: .stale, remainingMs: nil))

        // Old seq/epoch, wrong session, expired, or future clock cannot overwrite.
        let rejected: [WatchMirrorSnapshot] = [
            WatchMirrorSnapshot(v: 1, sessionId: "session-1", epoch: 2, seq: 3, sentAt: now, expiresAt: now + 60_000, mode: "station", done: 1, total: 16, station: "Leg press", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "session-1", epoch: 1, seq: 9, sentAt: now, expiresAt: now + 60_000, mode: "station", done: 1, total: 16, station: "Leg press", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "other", epoch: 2, seq: 9, sentAt: now, expiresAt: now + 60_000, mode: "station", done: 1, total: 16, station: "Leg press", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "session-1", epoch: 2, seq: 9, sentAt: now, expiresAt: now - 1, mode: "station", done: 1, total: 16, station: "Leg press", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "session-1", epoch: 2, seq: 9, sentAt: now + 31_000, expiresAt: now + 60_000, mode: "station", done: 1, total: 16, station: "Leg press", restEndsAt: nil),
        ]
        for next in rejected {
            XCTAssertEqual(acceptWatchMirror(current: snapshot, next: next, sessionId: "session-1", epoch: 2, nowMs: now), snapshot)
        }
        // Newer valid accepted; ended resets display to idle.
        let ended = WatchMirrorSnapshot(v: 1, sessionId: "session-1", epoch: 2, seq: 5, sentAt: now, expiresAt: now + 60_000, mode: "ended", done: 4, total: 16, station: "Chest press", restEndsAt: nil)
        XCTAssertEqual(acceptWatchMirror(current: snapshot, next: ended, sessionId: "session-1", epoch: 2, nowMs: now), ended)
        XCTAssertEqual(watchMirrorState(ended, nowMs: now).kind, .idle)
        XCTAssertEqual(watchMirrorState(nil, nowMs: now).kind, .idle)

        // Encoding round-trip and invalid shapes.
        let data = try XCTUnwrap(encodeWatchMirror(snapshot))
        XCTAssertEqual(decodeWatchMirror(data), snapshot)
        for bad in [
            WatchMirrorSnapshot(v: 1, sessionId: "s", epoch: 1, seq: 1, sentAt: now, expiresAt: now + 120_001, mode: "station", done: 0, total: 16, station: "x", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "s", epoch: 1, seq: 1, sentAt: now, expiresAt: now + 60_000, mode: "station", done: 0, total: 17, station: "x", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "s", epoch: 1, seq: 1, sentAt: now, expiresAt: now + 60_000, mode: "logging", done: 0, total: 16, station: "x", restEndsAt: nil),
            WatchMirrorSnapshot(v: 1, sessionId: "s", epoch: 0, seq: 1, sentAt: now, expiresAt: now + 60_000, mode: "station", done: 0, total: 16, station: "x", restEndsAt: nil),
        ] {
            XCTAssertFalse(bad.isValid)
        }
    }

    func testExactReceiptGuardRequiresBindingOperationFingerprintAndDurableReview() throws {
        let event = try makeWalk()
        let credentialBinding = makeBinding("a")
        func response(
            operationId: String? = nil,
            kind: String? = nil,
            fingerprint: String? = nil,
            status: String = "imported",
            reviewDurablyStored: Bool? = nil,
            binding: VerifiedBinding? = nil
        ) -> NativeEventResponse {
            NativeEventResponse(
                receipt: NativeReceipt(
                    operationId: operationId ?? event.operationId.uuidString.lowercased(),
                    kind: kind ?? event.kind.rawValue,
                    status: status,
                    reason: nil,
                    sessionId: nil,
                    bodyweightEntryId: nil,
                    fingerprint: fingerprint ?? event.canonicalFingerprint(),
                    createdAt: "2026-12-01T00:00:00.000Z",
                    reviewId: nil,
                    protocolVersion: 2
                ),
                duplicate: false,
                reviewDurablyStored: reviewDurablyStored,
                reviewId: nil,
                protocolVersion: 2,
                binding: binding ?? VerifiedBinding(origin: credentialBinding.origin, instanceId: credentialBinding.instanceId, accountBinding: credentialBinding.accountBinding, deviceId: credentialBinding.deviceId, epoch: credentialBinding.epoch)
            )
        }
        XCTAssertTrue(mayRemoveQueuedEvent(response: response(), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(operationId: UUID().uuidString), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(kind: "body-mass"), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(fingerprint: String(repeating: "0", count: 64)), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(), expected: event, credentialBinding: nil))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(binding: makeBinding("b")), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(status: "review-required"), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(status: "review-required", reviewDurablyStored: false), expected: event, credentialBinding: credentialBinding))
        XCTAssertTrue(mayRemoveQueuedEvent(response: response(status: "review-required", reviewDurablyStored: true), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(status: "source-deleted-review"), expected: event, credentialBinding: credentialBinding))
        XCTAssertTrue(mayRemoveQueuedEvent(response: response(status: "source-deleted-review", reviewDurablyStored: true), expected: event, credentialBinding: credentialBinding))
        XCTAssertFalse(mayRemoveQueuedEvent(response: response(status: "unknown"), expected: event, credentialBinding: credentialBinding))
    }
}
