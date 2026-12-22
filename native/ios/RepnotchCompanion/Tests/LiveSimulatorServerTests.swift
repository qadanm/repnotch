import XCTest
@testable import RepnotchCompanion

/// Live simulator-to-server protocol v2 check using a clearly synthetic event
/// fixture (NOT HealthKit samples). It runs only when a host config file exists
/// at REPNOTCH_LIVE_CONFIG or /tmp/repnotch-live-test.json with a fresh one-time
/// pairing challenge produced by the local disposable server.
final class LiveSimulatorServerTests: XCTestCase {
    private struct LiveConfig: Codable {
        let origin: String
        let challenge: String
        let deviceName: String?
    }

    private func loadConfig() throws -> LiveConfig {
        let envPath = ProcessInfo.processInfo.environment["REPNOTCH_LIVE_CONFIG"]
        let path = envPath ?? "/tmp/repnotch-live-test.json"
        guard FileManager.default.fileExists(atPath: path),
              let data = try? Data(contentsOf: URL(fileURLWithPath: path))
        else {
            throw XCTSkip("No live simulator config at \(path); live pairing check skipped.")
        }
        return try JSONDecoder().decode(LiveConfig.self, from: data)
    }

    func testLivePairVerifyAndSyntheticV2Ingest() async throws {
        let config = try loadConfig()
        let host = try HostPolicy.normalizedHost(config.origin)
        let expectedOrigin = HostPolicy.normalizedOrigin(host)
        let client = CompanionClient()
        let sourceId = UUID()
        // 1. Pair with a fresh one-time challenge (loopback HTTP allowed only in DEBUG).
        let grant = try await client.exchangeV2(
            host: host,
            challenge: config.challenge,
            code: nil,
            sourceId: sourceId,
            deviceName: config.deviceName ?? "Simulator synthetic fixture",
            bodyMassOptIn: false
        )
        XCTAssertEqual(grant.protocolVersion, 2)
        XCTAssertEqual(grant.binding.origin, expectedOrigin)
        XCTAssertFalse(grant.binding.instanceId.isEmpty)
        XCTAssertFalse(grant.binding.accountBinding.isEmpty)
        XCTAssertFalse(grant.binding.deviceId.isEmpty)
        XCTAssertGreaterThan(grant.binding.epoch, 0)

        let credential = StoredCredential(
            token: grant.token,
            binding: grant.binding,
            sourceId: sourceId,
            accountLabel: grant.accountLabel,
            deviceName: grant.device.name,
            tokenLast4: grant.device.tokenLast4,
            bodyMassOptIn: grant.device.bodyMassOptIn,
            pairedAt: Date()
        )
        // 2. Keychain credential storage/read-back.
        XCTAssertTrue(KeychainStore.saveCredential(credential))
        let readBack = KeychainStore.readCredential()
        XCTAssertNotNil(readBack)
        XCTAssertEqual(readBack?.token, credential.token)
        XCTAssertEqual(readBack?.binding, credential.binding)
        XCTAssertEqual(readBack?.sourceId, credential.sourceId)
        XCTAssertEqual(readBack?.accountLabel, credential.accountLabel)
        XCTAssertEqual(readBack?.tokenLast4, credential.tokenLast4)
        defer { KeychainStore.deleteCredential() }

        // 3. Verified connection handshake returns the same binding.
        let identity = try await client.verifyConnection(credential: credential)
        XCTAssertEqual(identity.protocolVersion, 2)
        XCTAssertEqual(identity.binding, grant.binding)

        // 4. Durable partition + exact receipt for a SYNTHETIC v2 walk event.
        //    This is intentionally an invented event fixture, not HealthKit.
        let tempBase = FileManager.default.temporaryDirectory
            .appendingPathComponent("repnotch-live-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: tempBase) }
        let localStore = LocalStore(baseDirectory: tempBase)
        let partition = localStore.partition(for: PartitionKey(grant.binding))
        let syntheticUUID = UUID()
        let start = Date(timeIntervalSince1970: 1_780_000_000) // synthetic past interval
        let event = try HealthEvent.walkingV2(
            accountBinding: grant.binding.accountBinding,
            sourceId: sourceId,
            healthKitUUID: syntheticUUID,
            start: start,
            end: start.addingTimeInterval(1200),
            distanceM: 1609.344
        )
        XCTAssertTrue(event.validate())
        try partition.commit(events: [event])
        XCTAssertEqual(partition.state.events.count, 1)

        let response = try await client.send(event: event, credential: credential)
        XCTAssertEqual(response.receipt.status, "imported")
        XCTAssertEqual(response.receipt.kind, "walk")
        XCTAssertEqual(response.receipt.operationId, event.operationId.uuidString.lowercased())
        XCTAssertEqual(response.receipt.fingerprint, event.canonicalFingerprint())
        XCTAssertTrue(
            mayRemoveQueuedEvent(
                response: response,
                expected: event,
                credentialBinding: grant.binding
            )
        )
        XCTAssertNotNil(response.receipt.sessionId)
        try partition.remove(id: QueuedEvent(event: event).id)
        XCTAssertTrue(partition.state.events.isEmpty)
        XCTAssertEqual(partition.status, .loaded)

        // Identical retry returns the original receipt/session, never a duplicate.
        let replay = try await client.send(event: event, credential: credential)
        XCTAssertTrue(replay.duplicate)
        XCTAssertEqual(replay.receipt.sessionId, response.receipt.sessionId)
        XCTAssertEqual(replay.receipt.fingerprint, response.receipt.fingerprint)

        // 5. Watch projection endpoint is readable and initially empty; then
        //    device-initiated self-revoke clears the credential server-side.
        let initialProjection = try await client.watchProjection(credential: credential)
        XCTAssertNil(initialProjection)
        try await client.revokeSelf(credential: credential)
        do {
            _ = try await client.verifyConnection(credential: credential)
            XCTFail("revoked token must not verify")
        } catch let error as CompanionError {
            XCTAssertEqual(error, .unauthorized)
        }

        print(
            "LIVE_SIM_PAIR_INGEST_PASS origin=\(expectedOrigin) instance=\(grant.binding.instanceId) epoch=\(grant.binding.epoch) operation=\(response.receipt.operationId) session=\(response.receipt.sessionId ?? "")"
        )
    }
}
