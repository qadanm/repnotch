// App state and controller for the optional companion (protocol v2).
//
// Every verified server/account/device binding owns a separate checksummed
// local partition. The credential (token + binding context) lives in Keychain.
// Scanning is preview-only until explicit confirmation; confirmed events and
// their anchors commit atomically. Events are removed from the queue only
// after an exact receipt for the same operation/kind/fingerprint and verified
// binding; review receipts must also be durably stored on the server.
import Foundation
import SwiftUI

enum CompanionConnectionState: Equatable {
    case disconnected
    case verifying
    case connected
    case revoked
    case mismatch
    case offline
    case storageBlocked
}

enum HealthScanMode: String, CaseIterable, Identifiable {
    case incremental
    case backfill
    var id: String { rawValue }
}

private struct InactivePartitionRecord: Codable, Equatable {
    let binding: VerifiedBinding
    let accountLabel: String
    let deviceName: String
}

@MainActor
final class CompanionModel: ObservableObject {
    @Published var credential: StoredCredential?
    @Published var connectionState: CompanionConnectionState = .disconnected
    @Published var queue: [QueuedEvent] = []
    @Published var pendingPreview: PendingPreview?
    @Published var scanMode: HealthScanMode = .incremental
    @Published var previewDays: Int = 30
    @Published var lastReceipts: [NativeReceipt] = []
    @Published var busy = false
    @Published var statusMessage: String?
    @Published var errorMessage: String?
    @Published var healthAuthorizationRequested = false
    @Published var storageStatus: PartitionLoadStatus = .absent
    @Published var legacyInspection: LegacyInspection = .absent
    @Published var quarantinedFiles: [URL] = []
    @Published var accountLabel = ""
    @Published var inactiveSummary: String?
    @Published var pendingPairingLink: PairingLink?

    private let localStore = LocalStore()
    private let inactiveRecordKey = "repnotch.inactivePartitionRecord.v1"
    private let client = CompanionClient()
    private var partition: PartitionStore?
    private var generation = 0
    private var scanTask: Task<Void, Never>?

    var hasCredential: Bool { credential != nil }
    var currentBinding: VerifiedBinding? { credential?.binding }
    var bodyMassOptIn: Bool { credential?.bodyMassOptIn ?? false }
    var accountOriginLabel: String { credential?.binding.origin ?? "" }
    var isConnected: Bool { credential != nil && connectionState == .connected }
    var canScan: Bool {
        credential != nil && partition?.status.isUsable == true
            && connectionState != .revoked && connectionState != .mismatch
            && connectionState != .storageBlocked
    }
    var storageBlocked: Bool {
        guard let partition else { return false }
        return !partition.status.isUsable
    }
    var storageStatusText: String {
        switch storageStatus {
        case .absent: return "No local data yet"
        case .loaded: return "Local storage ready"
        case .corrupt(let reason): return "Local storage is unreadable (\(reason)). Scanning and upload are blocked; export the raw file."
        case .unsupportedVersion(let version):
            return "Local storage version \(version) is newer than this app. Nothing was changed."
        case .failed(let reason): return "Local storage could not be opened (\(reason))."
        }
    }
    var hasInactiveLocalData: Bool {
        credential == nil && inactiveSummary != nil && partition != nil
    }
    var canExportLocalData: Bool { partition != nil }
    var clearableLocalItemCount: Int {
        queue.count + (pendingPreview?.events.count ?? 0)
    }
    var connectionStatusText: String {
        switch connectionState {
        case .disconnected: return "Not paired"
        case .verifying: return "Verifying this server instance and account…"
        case .connected: return "Connected · verified instance and account"
        case .revoked: return "This device was revoked or its token rotated. Local data is preserved; pair again from Repnotch settings."
        case .mismatch: return "This server no longer matches the paired instance/account. Local data stays quarantined."
        case .offline: return "Offline or host unreachable. Local queue is preserved; verify connection before syncing."
        case .storageBlocked: return "Local storage is blocked. Export or repair the local file before scanning."
        }
    }

    // MARK: Lifecycle

    func load() {
        credential = KeychainStore.readCredential()
        legacyInspection = localStore.inspectLegacy()
        quarantinedFiles = localStore.quarantinedFiles()
        if let credential {
            accountLabel = credential.accountLabel
            openPartition(for: credential)
            connectionState = storageBlocked ? .storageBlocked : .offline
        } else {
            restoreInactivePartition()
            connectionState = .disconnected
        }
    }

    private func restoreInactivePartition() {
        guard let data = UserDefaults.standard.data(forKey: inactiveRecordKey),
              let record = try? JSONDecoder().decode(InactivePartitionRecord.self, from: data)
        else {
            partition = nil
            queue = []
            pendingPreview = nil
            storageStatus = .absent
            inactiveSummary = nil
            return
        }
        let store = localStore.partition(for: PartitionKey(record.binding))
        partition = store
        storageStatus = store.status
        queue = store.status.isUsable ? store.state.events : []
        pendingPreview = store.status.isUsable ? store.state.pendingPreview : nil
        inactiveSummary = "\(record.binding.origin) · \(record.accountLabel) · device epoch \(record.binding.epoch)"
    }

    private func rememberInactivePartition(_ credential: StoredCredential) {
        let record = InactivePartitionRecord(
            binding: credential.binding,
            accountLabel: credential.accountLabel,
            deviceName: credential.deviceName
        )
        if let data = try? JSONEncoder().encode(record) {
            UserDefaults.standard.set(data, forKey: inactiveRecordKey)
        }
        inactiveSummary = "\(credential.binding.origin) · \(credential.accountLabel) · device epoch \(credential.binding.epoch)"
    }

    private func forgetInactivePartition() {
        UserDefaults.standard.removeObject(forKey: inactiveRecordKey)
        inactiveSummary = nil
    }

    private func openPartition(for credential: StoredCredential) {
        let store = localStore.partition(for: PartitionKey(credential.binding))
        partition = store
        storageStatus = store.status
        queue = store.status.isUsable ? store.state.events : []
        pendingPreview = store.status.isUsable ? store.state.pendingPreview : nil
        if !store.status.isUsable {
            connectionState = .storageBlocked
        }
    }

    func verifyConnectionIfNeeded() async {
        guard credential != nil, !busy else { return }
        if connectionState == .connected { return }
        await verifyConnection()
    }

    func verifyConnection() async {
        guard let credential, let partition, partition.status.isUsable else {
            if credential != nil { connectionState = .storageBlocked }
            return
        }
        guard !busy else { return }
        busy = true
        let gen = generation
        connectionState = .verifying
        errorMessage = nil
        defer { if gen == generation { busy = false } }
        do {
            let identity = try await client.verifyConnection(credential: credential)
            guard gen == generation, self.credential?.binding == credential.binding else { return }
            accountLabel = identity.accountLabel
            connectionState = .connected
            statusMessage = "Verified \(credential.binding.origin) · \(identity.accountLabel) · instance \(credential.binding.instanceId.prefix(12))…"
        } catch let error as CompanionError {
            guard gen == generation else { return }
            switch error {
            case .unauthorized:
                connectionState = .revoked
                errorMessage = error.localizedDescription
            case .bindingMismatch:
                connectionState = .mismatch
                errorMessage = error.localizedDescription
            case .offline:
                connectionState = .offline
                errorMessage = error.localizedDescription
            default:
                connectionState = .offline
                errorMessage = error.localizedDescription
            }
        } catch {
            guard gen == generation else { return }
            connectionState = .offline
            errorMessage = "Could not verify the connection."
        }
    }

    // MARK: Pairing

    func pair(
        link: PairingLink,
        deviceName: String,
        bodyMassOptIn: Bool
    ) async {
        await pair(
            hostInput: link.host.absoluteString,
            linkOrCodeInput: "",
            deviceName: deviceName,
            bodyMassOptIn: bodyMassOptIn,
            preconfirmedLink: link
        )
    }

    func pair(
        hostInput: String,
        linkOrCodeInput: String,
        deviceName: String,
        bodyMassOptIn: Bool,
        preconfirmedLink: PairingLink? = nil
    ) async {
        guard !busy else { return }
        busy = true
        errorMessage = nil
        statusMessage = nil
        defer { busy = false }
        let trimmedInput = linkOrCodeInput.trimmingCharacters(in: .whitespacesAndNewlines)
        var hostURL: URL
        var challenge: String?
        var code: String?
        if let parsed = preconfirmedLink ?? PairingLink.parse(trimmedInput) {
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
            let normalized = trimmedInput
                .uppercased()
                .replacingOccurrences(of: "-", with: "")
                .replacingOccurrences(of: " ", with: "")
            if normalized.range(of: "^[A-HJ-NP-Z2-9]{8}$", options: .regularExpression) != nil {
                code = normalized
            } else {
                errorMessage = "Enter the 8-character pairing code from Repnotch settings, or paste the full pairing link/QR content."
                return
            }
        }
        let existing = credential
        let sameOrigin = existing.map { HostPolicy.normalizedOrigin(hostURL) == $0.binding.origin } ?? false
        let sourceId = sameOrigin ? (existing?.sourceId ?? UUID()) : UUID()
        let cleanName = deviceName.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            let grant = try await client.exchangeV2(
                host: hostURL,
                challenge: challenge,
                code: code,
                sourceId: sourceId,
                deviceName: cleanName.isEmpty ? "iPhone companion" : String(cleanName.prefix(60)),
                bodyMassOptIn: bodyMassOptIn
            )
            let newCredential = StoredCredential(
                token: grant.token,
                binding: grant.binding,
                sourceId: sourceId,
                accountLabel: grant.accountLabel,
                deviceName: grant.device.name,
                tokenLast4: grant.device.tokenLast4,
                bodyMassOptIn: grant.device.bodyMassOptIn,
                pairedAt: Date()
            )
            guard KeychainStore.saveCredential(newCredential),
                  let readBack = KeychainStore.readCredential(),
                  readBack == newCredential
            else {
                errorMessage = "Could not store and verify the credential in Keychain."
                return
            }
            generation += 1
            scanTask?.cancel()
            forgetInactivePartition()
            credential = newCredential
            accountLabel = grant.accountLabel
            openPartition(for: newCredential)
            if partition?.status.isUsable == true {
                connectionState = .connected
                statusMessage = "Paired with \(hostURL.absoluteString) as \(grant.accountLabel). Scopes: health:import and health:receipt:read only. Local queue: \(queue.count) item(s)."
            } else {
                connectionState = .storageBlocked
                errorMessage = storageStatusText
            }
            healthAuthorizationRequested = false
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Pairing failed."
        }
    }

    // MARK: Health scanning (preview only)

    func requestHealthAccess() async {
        guard let credential else {
            errorMessage = "Pair a host first."
            return
        }
        guard !busy else { return }
        busy = true
        errorMessage = nil
        defer { busy = false }
        do {
            _ = try await HealthKitService.requestReadAccess(includeBodyMass: credential.bodyMassOptIn)
            healthAuthorizationRequested = true
            statusMessage = "Request complete. Apple Health does not reveal read permission; fetch a preview to see readable samples."
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not request Health access."
        }
    }

    func startPreview() async {
        guard credential != nil, let partition, partition.status.isUsable else {
            errorMessage = storageBlocked ? storageStatusText : "Pair a host first."
            return
        }
        guard !busy else { return }
        if partition.state.pendingPreview != nil {
            pendingPreview = partition.state.pendingPreview
            errorMessage = "Finish or discard the saved preview before starting another."
            return
        }
        let now = Date()
        let fixedStart = partition.state.incrementalStart ?? now.addingTimeInterval(-30 * 86_400)
        let mode = scanMode
        let windowStart = mode == .incremental ? fixedStart : now.addingTimeInterval(-Double(max(1, previewDays)) * 86_400)
        let windowEnd = now
        let preview = PendingPreview(
            id: UUID().uuidString,
            mode: mode.rawValue,
            windowStart: windowStart,
            windowEnd: windowEnd,
            includesBodyMass: bodyMassOptIn,
            events: [],
            workoutAnchor: mode == .incremental ? partition.state.workoutAnchor : nil,
            bodyMassAnchor: mode == .incremental ? partition.state.bodyMassAnchor : nil,
            complete: false,
            startedAt: now
        )
        do {
            // Persist the preview before touching HealthKit so an interruption
            // leaves a resumable/discardable record, never a silent skip.
            try partition.commit(
                incrementalStart: mode == .incremental ? fixedStart : nil,
                pendingPreview: preview
            )
            pendingPreview = preview
            storageStatus = partition.status
            try await runScan(previewID: preview.id, fixedStart: fixedStart)
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not read Health samples."
        }
    }

    private func persistPreviewPage(
        previewID: String,
        outcome: HealthScanOutcome,
        generation expectedGeneration: Int,
        binding expectedBinding: VerifiedBinding
    ) throws {
        guard expectedGeneration == generation,
              credential?.binding == expectedBinding,
              let partition,
              partition.status.isUsable,
              var current = partition.state.pendingPreview,
              current.id == previewID
        else { return }
        current.events = outcome.events
        if current.mode == HealthScanMode.incremental.rawValue {
            current.workoutAnchor = outcome.workoutAnchor
            current.bodyMassAnchor = outcome.bodyMassAnchor
        }
        current.complete = false
        try partition.commit(pendingPreview: current)
        pendingPreview = current
    }

    private func runScan(previewID: String, fixedStart: Date) async throws {
        guard let credential, let partition else { throw CompanionError.missingCredential }
        let gen = generation
        let binding = credential.binding
        let mode = scanMode
        let current = partition.state.pendingPreview
        let windowStart = current?.windowStart ?? fixedStart
        let windowEnd = current?.windowEnd ?? Date()
        let initialEvents = current?.events ?? []
        let callbacks = HealthScanCallbacks { [weak self] outcome in
            try await self?.persistPreviewPage(
                previewID: previewID,
                outcome: outcome,
                generation: gen,
                binding: binding
            )
        }
        busy = true
        errorMessage = nil
        statusMessage = "Scanning Health samples in bounded pages…"
        defer { if gen == generation { busy = false } }
        let outcome: HealthScanOutcome
        if mode == .incremental {
            outcome = try await HealthKitService.incrementalScan(
                accountBinding: credential.binding.accountBinding,
                sourceId: credential.sourceId,
                fixedStart: windowStart,
                workoutAnchor: current?.workoutAnchor ?? partition.state.workoutAnchor,
                bodyMassAnchor: current?.bodyMassAnchor ?? partition.state.bodyMassAnchor,
                includeBodyMass: credential.bodyMassOptIn,
                initialEvents: initialEvents,
                callbacks: callbacks
            )
        } else {
            outcome = try await HealthKitService.backfillScan(
                accountBinding: credential.binding.accountBinding,
                sourceId: credential.sourceId,
                windowStart: windowStart,
                windowEnd: windowEnd,
                includeBodyMass: credential.bodyMassOptIn,
                initialEvents: initialEvents,
                callbacks: callbacks
            )
        }
        guard gen == generation, self.credential?.binding == binding else { return }
        guard var preview = partition.state.pendingPreview, preview.id == previewID else { return }
        preview.events = outcome.events
        if preview.mode == HealthScanMode.incremental.rawValue {
            preview.workoutAnchor = outcome.workoutAnchor
            preview.bodyMassAnchor = outcome.bodyMassAnchor
        } else {
            // Backfill never moves incremental anchors.
            preview.workoutAnchor = nil
            preview.bodyMassAnchor = nil
        }
        preview.complete = true
        try partition.commit(pendingPreview: preview)
        pendingPreview = preview
        storageStatus = partition.status
        if preview.events.isEmpty {
            statusMessage = "No readable samples yet; check Health permissions or choose a wider range."
        } else {
            statusMessage = "Preview ready: \(outcome.walkCount) walking workout(s), \(outcome.bodyMassCount) body-mass sample(s), \(outcome.deletionCount) source deletion(s). Nothing is queued until you confirm."
        }
    }

    func resumePreview() async {
        guard let preview = pendingPreview, !preview.complete, !busy else { return }
        let fixedStart = partition?.state.incrementalStart ?? preview.windowStart
        do {
            try await runScan(previewID: preview.id, fixedStart: fixedStart)
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not resume the scan."
        }
    }

    func discardPreview() async {
        guard let partition, partition.status.isUsable, let preview = pendingPreview else { return }
        do {
            _ = preview
            try partition.commit(clearPreview: true)
            pendingPreview = nil
            statusMessage = "Preview discarded. Nothing was queued and no anchor moved."
            errorMessage = nil
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not discard the preview safely."
        }
    }

    func confirmImport() async {
        guard let credential, let partition, partition.status.isUsable,
              let preview = pendingPreview, preview.complete
        else {
            if let preview = pendingPreview, !preview.complete {
                errorMessage = "This preview is incomplete. Resume it or discard it first."
            }
            return
        }
        guard !busy else { return }
        let gen = generation
        do {
            let incremental = preview.mode == HealthScanMode.incremental.rawValue
            try partition.commit(
                events: preview.events,
                workoutAnchor: incremental ? preview.workoutAnchor : nil,
                bodyMassAnchor: incremental ? preview.bodyMassAnchor : nil,
                clearPreview: true
            )
            guard gen == generation, self.credential?.binding == credential.binding else { return }
            pendingPreview = nil
            queue = partition.state.events
            statusMessage = "Added \(preview.events.count) event(s) to the local queue. \(connectionState == .connected ? "Syncing…" : "Verify the connection, then sync.")"
            if connectionState == .connected {
                await syncQueueInternal(force: false)
            }
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not save the confirmed events on this device."
        }
    }

    // MARK: Queue sync

    private func isRetryable(_ error: CompanionError) -> Bool {
        switch error {
        case .offline: return true
        case .server(let status, _): return status == 429 || status >= 500 || status == 408
        default: return false
        }
    }

    private func backoffDelay(attempts: Int) -> TimeInterval {
        let base = min(600, pow(2.0, Double(max(0, attempts - 1))) * 5)
        return base + Double.random(in: 0...max(1, base * 0.2))
    }

    func syncQueue() async {
        if credential != nil, connectionState != .connected, connectionState != .verifying {
            await verifyConnection()
        }
        guard connectionState == .connected else {
            if errorMessage == nil {
                errorMessage = "Verify the connection before syncing. Queued items stay on this device."
            }
            return
        }
        await syncQueueInternal(force: true)
    }

    private func syncQueueInternal(force: Bool) async {
        guard let credential, let partition, partition.status.isUsable else {
            errorMessage = storageBlocked ? storageStatusText : (errorMessage ?? "Pair a host first.")
            return
        }
        guard !busy else { return }
        busy = true
        errorMessage = nil
        let gen = generation
        let binding = credential.binding
        defer { if gen == generation { busy = false } }
        guard connectionState == .connected else {
            errorMessage = "Connection is not verified. Queued items stay on this device."
            return
        }
        if partition.state.events.isEmpty {
            queue = []
            statusMessage = "Nothing queued."
            return
        }
        var delivered = 0
        var reviewCount = 0
        while true {
            guard gen == generation,
                  self.credential?.binding == binding,
                  let currentPartition = self.partition,
                  currentPartition === partition
            else { return }
            guard let queued = partition.state.events.first else { break }
            let now = Date()
            if !force, let next = queued.nextAttemptAt, next > now {
                statusMessage = "Waiting before the next retry. Local queue: \(partition.state.events.count) item(s)."
                break
            }
            let currentCredential = try? KeychainStore.readCredential()
            guard let activeCredential = currentCredential, activeCredential.binding == binding else {
                connectionState = .revoked
                errorMessage = CompanionError.missingCredential.localizedDescription
                break
            }
            do {
                let result = try await client.send(event: queued.event, credential: activeCredential)
                guard gen == generation, self.credential?.binding == binding, self.partition === partition else {
                    return
                }
                guard mayRemoveQueuedEvent(
                    response: result,
                    expected: queued.event,
                    credentialBinding: binding
                ) else {
                    var failed = queued
                    failed.attempts += 1
                    failed.lastError = "Server response did not match this exact operation, binding, fingerprint and durable review state. Item kept."
                    failed.nextAttemptAt = Date().addingTimeInterval(backoffDelay(attempts: failed.attempts))
                    try? partition.update(failed)
                    queue = partition.state.events
                    errorMessage = failed.lastError
                    break
                }
                try partition.remove(id: queued.id)
                lastReceipts.insert(result.receipt, at: 0)
                if lastReceipts.count > 25 { lastReceipts.removeLast(lastReceipts.count - 25) }
                delivered += 1
                if result.receipt.status.contains("review") { reviewCount += 1 }
                queue = partition.state.events
            } catch let error as CompanionError {
                guard gen == generation, self.credential?.binding == binding else { return }
                var failed = queued
                failed.attempts += 1
                failed.lastError = error.localizedDescription
                if isRetryable(error) {
                    failed.nextAttemptAt = Date().addingTimeInterval(backoffDelay(attempts: failed.attempts))
                }
                try? partition.update(failed)
                queue = partition.state.events
                errorMessage = error.localizedDescription
                if case .unauthorized = error {
                    connectionState = .revoked
                } else if case .offline = error {
                    connectionState = .offline
                }
                statusMessage = delivered > 0
                    ? "Synced \(delivered) item(s); remaining items stay queued on this device."
                    : nil
                return
            } catch {
                guard gen == generation, self.credential?.binding == binding else { return }
                var failed = queued
                failed.attempts += 1
                failed.lastError = "Could not send this item."
                failed.nextAttemptAt = Date().addingTimeInterval(backoffDelay(attempts: failed.attempts))
                try? partition.update(failed)
                queue = partition.state.events
                errorMessage = "Could not send this item. It stays queued on this device."
                return
            }
        }
        queue = partition.state.events
        if delivered > 0 {
            statusMessage = reviewCount > 0
                ? "Sent \(delivered) item(s); \(reviewCount) need review in Repnotch (overlap, missing distance, existing day, duplicate sample or source deletion)."
                : "Synced \(delivered) item(s) to \(binding.origin)."
        }
    }

    func clearLocalQueue() {
        guard let partition, partition.status.isUsable else { return }
        do {
            try partition.clearQueue()
            queue = []
            pendingPreview = nil
            statusMessage = "Local queue cleared. Records already received by your host stay in your history."
            errorMessage = nil
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not clear the local queue."
        }
    }

    /// Explicit separate clear for an inactive disconnected queue. Requires the
    /// UI's count/confirmation; a corrupt file is never overwritten and remains
    /// exportable for recovery.
    func clearInactivePartition() {
        guard credential == nil, let partition else { return }
        guard partition.status.isUsable else {
            errorMessage = "This inactive local file is unreadable or unsupported. Export the raw file for recovery first; it was not overwritten."
            return
        }
        do {
            try partition.clearAll()
            queue = []
            pendingPreview = nil
            storageStatus = .loaded
            forgetInactivePartition()
            statusMessage = "Inactive local queue, preview and Health anchors cleared. Other verified partitions are unchanged."
            errorMessage = nil
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not clear inactive local data."
        }
    }

    /// Export raw partition bytes for private diagnostics/recovery. Never
    /// deletes or replaces the original.
    func exportCurrentPartition() -> URL? {
        guard let partition else { return nil }
        do {
            return try partition.exportRaw(
                into: localStore.quarantineDirectory.appendingPathComponent("exports", isDirectory: true)
            )
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not export local data."
            return nil
        }
    }

    // MARK: Legacy quarantine

    func quarantineLegacyData() {
        do {
            _ = try localStore.quarantineLegacy()
            legacyInspection = localStore.inspectLegacy()
            quarantinedFiles = localStore.quarantinedFiles()
            statusMessage = "Legacy local data was quarantined. It was not attached to any new pairing and was not uploaded."
            errorMessage = nil
        } catch {
            errorMessage = (error as? LocalizedError)?.errorDescription ?? "Could not quarantine legacy data."
        }
    }

    func removeQuarantinedFile(_ url: URL) {
        do {
            try localStore.removeQuarantinedFile(url)
            quarantinedFiles = localStore.quarantinedFiles()
            statusMessage = "Quarantined legacy file removed."
        } catch {
            errorMessage = "Could not remove the quarantined file."
        }
    }

    // MARK: Disconnect

    func disconnect() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        generation += 1
        scanTask?.cancel()
        let oldCredential = credential
        let oldPartition = partition
        if let oldCredential {
            _ = try? await client.revokeSelf(credential: oldCredential)
        }
        KeychainStore.deleteCredential()
        if let oldCredential, oldPartition != nil {
            rememberInactivePartition(oldCredential)
        }
        // Deliberately retain the verified local partition (queue, preview and
        // anchors) as inactive. It is never attached to another pairing and can
        // only be cleared by a separate explicit count/confirmation action.
        credential = nil
        lastReceipts = []
        healthAuthorizationRequested = false
        accountLabel = ""
        connectionState = .disconnected
        errorMessage = nil
        if oldPartition != nil {
            statusMessage = "Disconnected and revoked this device's token. \(queue.count) queued item(s) remain inactive in their original verified partition. Export them, clear them explicitly, or pair the same account to resume."
        } else {
            statusMessage = "Disconnected and revoked this device's token. Records already imported stay in your Repnotch history."
        }
    }

    /// Best-effort verified reconnect + flush of already-confirmed queued
    /// events when the app becomes active. Never reads HealthKit or creates
    /// events in the background.
    func flushConfirmedQueueOnForeground() async {
        guard credential != nil, !busy else { return }
        if partition?.status.isUsable != true {
            connectionState = .storageBlocked
            return
        }
        if connectionState != .connected {
            await verifyConnection()
        }
        guard connectionState == .connected, !busy else { return }
        if partition?.state.events.isEmpty == false {
            await syncQueueInternal(force: false)
        }
    }
}
