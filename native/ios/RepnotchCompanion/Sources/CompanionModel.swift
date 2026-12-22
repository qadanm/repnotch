// App state and controller for the optional companion. The phone is the
// authority for its own confirmed queue only: events are created from
// HealthKit, previewed, committed atomically with anchors, then sent one by
// one with stable operation IDs. No background Health access or Watch writer
// exists in this experimental companion.
import Foundation
import SwiftUI

@MainActor
final class CompanionModel: ObservableObject {
    @Published var config: PairingConfig?
    @Published var queue: [QueuedEvent] = []
    @Published var preview: HealthScanPreview?
    @Published var previewDays: Int = 30
    @Published var lastReceipts: [NativeReceipt] = []
    @Published var busy = false
    @Published var statusMessage: String?
    @Published var errorMessage: String?
    @Published var healthAuthorizationRequested = false

    private let store = LocalStore()
    private let client = CompanionClient()
    private let defaults = UserDefaults.standard
    private let configKey = "repnotch.companion.config.v1"
    private let sourceIdKey = "repnotch.companion.sourceId.v1"

    var isConnected: Bool {
        config != nil && KeychainStore.readToken() != nil
    }

    var hasToken: Bool { KeychainStore.readToken() != nil }

    func load() {
        if let data = defaults.data(forKey: configKey),
           let saved = try? JSONDecoder().decode(PairingConfig.self, from: data) {
            config = saved
        } else {
            config = nil
        }
        if config != nil && !hasToken {
            // A config without a Keychain token is disconnected; never invent one.
            config = nil
            defaults.removeObject(forKey: configKey)
        }
        store.load()
        queue = store.state.events
    }

    private func sourceId() -> UUID {
        if let raw = defaults.string(forKey: sourceIdKey), let id = UUID(uuidString: raw) {
            return id
        }
        let fresh = UUID()
        defaults.set(fresh.uuidString.lowercased(), forKey: sourceIdKey)
        return fresh
    }

    private func persist(config value: PairingConfig) {
        if let data = try? JSONEncoder().encode(value) {
            defaults.set(data, forKey: configKey)
        }
    }

    private func clearPairing() {
        defaults.removeObject(forKey: configKey)
        KeychainStore.deleteToken()
        config = nil
    }

    /// Completes a pairing exchange. Accepts a pasted repnotch:// pairing link
    /// or a host URL plus either a one-time challenge (from QR) or manual code.
    func pair(hostInput: String, linkOrCodeInput: String, deviceName: String, bodyMassOptIn: Bool) async {
        guard !busy else { return }
        busy = true
        errorMessage = nil
        statusMessage = nil
        defer { busy = false }
        let trimmedInput = linkOrCodeInput.trimmingCharacters(in: .whitespacesAndNewlines)
        var hostURL: URL
        var challenge: String?
        var code: String?
        if let parsed = PairingLink.parse(trimmedInput) {
            hostURL = parsed.host
            challenge = parsed.challenge
        } else if let parsed = PairingLink.parse(hostInput) {
            hostURL = parsed.host
            challenge = parsed.challenge
        } else {
            do {
                hostURL = try HostPolicy.normalizedHost(hostInput)
            } catch {
                errorMessage = (error as? LocalizedError)?.errorDescription ?? "Invalid host URL."
                return
            }
            let normalized = trimmedInput.uppercased().replacingOccurrences(of: "-", with: "").replacingOccurrences(of: " ", with: "")
            if normalized.range(of: "^[A-HJ-NP-Z2-9]{8}$", options: .regularExpression) != nil {
                code = normalized
            } else {
                errorMessage = "Enter the 8-character pairing code from Repnotch settings, or paste the full pairing link/QR content."
                return
            }
        }
        do {
            let grant = try await client.exchange(
                host: hostURL,
                challenge: challenge,
                code: code,
                sourceId: sourceId(),
                deviceName: deviceName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? "iPhone companion"
                    : String(deviceName.trimmingCharacters(in: .whitespacesAndNewlines).prefix(60)),
                bodyMassOptIn: bodyMassOptIn
            )
            let previousHost = config?.host
            guard KeychainStore.saveToken(grant.token) else {
                errorMessage = "Could not store the device token in Keychain."
                return
            }
            // Changing to a different server must never sync old queued events
            // there: clear local queue/anchors on a host change.
            if let previousHost, previousHost != hostURL.absoluteString {
                try? store.clearAll()
            }
            let newConfig = PairingConfig(
                host: hostURL.absoluteString,
                sourceId: sourceId(),
                deviceId: grant.device.id,
                deviceName: grant.device.name,
                tokenLast4: grant.device.tokenLast4,
                bodyMassOptIn: grant.device.bodyMassOptIn,
                pairedAt: Date()
            )
            persist(config: newConfig)
            config = newConfig
            store.load()
            queue = store.state.events
            preview = nil
            healthAuthorizationRequested = false
            statusMessage = "Paired with \(hostURL.host ?? hostURL.absoluteString). Scopes: health:import and health:receipt:read only."
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Pairing failed."
        }
    }

    func requestHealthAccess() async {
        guard let config else {
            errorMessage = "Pair a host first."
            return
        }
        guard !busy else { return }
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            _ = try await HealthKitService.requestReadAccess(includeBodyMass: config.bodyMassOptIn)
            healthAuthorizationRequested = true
            statusMessage = "Request complete. Apple Health does not reveal read permission; fetch a preview to see readable samples."
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not request Health access."
        }
    }

    func fetchPreview() async {
        guard let config else {
            errorMessage = "Pair a host first."
            return
        }
        guard !busy else { return }
        busy = true
        errorMessage = nil
        statusMessage = nil
        defer { busy = false }
        do {
            let scan = try await HealthKitService.scan(
                days: previewDays,
                previousWorkoutAnchor: store.state.workoutAnchor,
                previousBodyMassAnchor: store.state.bodyMassAnchor,
                includeBodyMass: config.bodyMassOptIn,
                sourceId: config.sourceId
            )
            preview = scan
            if scan.events.isEmpty {
                statusMessage = "No readable samples yet; check Health permissions or choose a wider date range."
            } else {
                statusMessage = "Preview ready. Review the counts above, then confirm to add them to the local queue."
            }
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not read Health samples."
        }
    }

    func discardPreview() {
        preview = nil
        statusMessage = nil
    }

    func confirmImport() async {
        guard let preview else { return }
        guard !preview.events.isEmpty else {
            statusMessage = "No readable samples to import."
            return
        }
        guard !busy else { return }
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            // Queue + anchors commit in one atomic write before any upload.
            try store.commitScan(
                events: preview.events,
                workoutAnchor: preview.workoutAnchor,
                bodyMassAnchor: preview.bodyMassAnchor
            )
            self.preview = nil
            queue = store.state.events
            statusMessage = "Added \(preview.events.count) event(s) to the encrypted local queue. Syncing…"
            await syncQueueInternal()
        } catch {
            errorMessage = "Could not save the confirmed events on this device."
        }
    }

    func syncQueue() async {
        guard !busy else { return }
        busy = true
        errorMessage = nil
        defer { busy = false }
        await syncQueueInternal()
    }

    private func syncQueueInternal() async {
        guard let config else {
            errorMessage = "Pair a host first."
            return
        }
        guard let token = KeychainStore.readToken() else {
            errorMessage = "No device token found. Pair again."
            return
        }
        if store.state.events.isEmpty {
            queue = []
            return
        }
        var delivered = 0
        var reviewCount = 0
        for var queued in store.state.events {
            do {
                let result = try await client.send(event: queued.event, config: config, token: token)
                try store.remove(id: queued.id)
                lastReceipts.insert(result.receipt, at: 0)
                if lastReceipts.count > 25 { lastReceipts.removeLast(lastReceipts.count - 25) }
                delivered += 1
                if result.receipt.status.contains("review") { reviewCount += 1 }
                queue = store.state.events
            } catch let error as CompanionError {
                queued.attempts += 1
                queued.lastError = error.localizedDescription
                try? store.update(queued)
                queue = store.state.events
                errorMessage = error.localizedDescription
                statusMessage = delivered > 0
                    ? "Synced \(delivered) item(s); remaining items stay queued on this device."
                    : nil
                if case .offline = error { return }
                if case .unauthorized = error { return }
                if case .bodyMassDisabled = error { return }
                return
            } catch {
                queued.attempts += 1
                queued.lastError = "Could not send this item."
                try? store.update(queued)
                queue = store.state.events
                errorMessage = "Could not send this item. It stays queued on this device."
                return
            }
        }
        queue = store.state.events
        if delivered > 0 {
            statusMessage = reviewCount > 0
                ? "Sent \(delivered) item(s); \(reviewCount) need review in your Repnotch log (overlap, missing distance, existing day or source deletion)."
                : "Synced \(delivered) item(s) to \(URL(string: config.host)?.host ?? "your host")."
            errorMessage = nil
        } else {
            statusMessage = "Nothing queued."
        }
    }

    func clearLocalQueue() {
        do {
            try store.clearQueue()
            queue = []
            statusMessage = "Local queue cleared. Records already sent to your host stay in your history."
            errorMessage = nil
        } catch {
            errorMessage = "Could not clear the local queue."
        }
    }

    /// Disconnect asks the host to revoke this token (best effort), deletes the
    /// Keychain token, local queue, anchors and preview. Server-owned records
    /// remain in the user's log. No automatic sync to another host/account.
    func disconnect() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        if let config, let token = KeychainStore.readToken() {
            _ = try? await client.revokeSelf(config: config, token: token)
        }
        clearPairing()
        try? store.clearAll()
        queue = []
        preview = nil
        lastReceipts = []
        healthAuthorizationRequested = false
        errorMessage = nil
        statusMessage = "Disconnected and cleared this device. Records already imported stay in your Repnotch history."
    }

    /// Best-effort flush of already-confirmed queued events when the app
    /// becomes active. Never reads HealthKit or creates events in the background.
    func flushConfirmedQueueOnForeground() async {
        guard !busy, isConnected, !store.state.events.isEmpty else { return }
        busy = true
        defer { busy = false }
        await syncQueueInternal()
    }
}
