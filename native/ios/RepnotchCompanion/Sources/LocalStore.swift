// Durable, partitioned, checksummed local store for the optional companion.
//
// Every verified server/account/device binding owns its own directory and one
// atomic manifest containing queued immutable operations, anchors and an
// optional unconfirmed preview. A corrupt, unsupported or unreadable manifest
// is never treated as empty and never overwritten; the raw file is preserved
// for private export. Legacy v1 state at the old global path has no verified
// binding and is quarantined explicitly, never attached to a new partition.
import CryptoKit
import Foundation

struct PartitionKey: Codable, Equatable, Hashable, Sendable {
    let origin: String
    let instanceId: String
    let accountBinding: String
    let deviceId: String

    init(_ binding: VerifiedBinding) {
        origin = binding.origin
        instanceId = binding.instanceId
        accountBinding = binding.accountBinding
        deviceId = binding.deviceId
    }

    var storageKey: String {
        HealthEvent.sha256Hex(
            "\(origin)|\(instanceId)|\(accountBinding)|\(deviceId)"
        )
    }
}

struct QueuedEvent: Codable, Identifiable, Equatable, Sendable {
    var id: String { "\(event.kind.rawValue)|\(event.operationId.uuidString.lowercased())" }
    let event: HealthEvent
    var attempts: Int
    var lastError: String?
    var nextAttemptAt: Date?
    let queuedAt: Date

    init(
        event: HealthEvent,
        attempts: Int = 0,
        lastError: String? = nil,
        nextAttemptAt: Date? = nil,
        queuedAt: Date = Date()
    ) {
        self.event = event
        self.attempts = attempts
        self.lastError = lastError
        self.nextAttemptAt = nextAttemptAt
        self.queuedAt = queuedAt
    }
}

/// A preview that was started but not yet confirmed. It is persisted with its
/// own page cursor/anchors so an interruption never silently skips samples and
/// a wider scan cannot overwrite an unconfirmed narrower preview.
struct PendingPreview: Codable, Equatable, Sendable {
    let id: String
    let mode: String
    let windowStart: Date
    let windowEnd: Date
    let includesBodyMass: Bool
    var events: [HealthEvent]
    var workoutAnchor: Data?
    var bodyMassAnchor: Data?
    var complete: Bool
    let startedAt: Date
}

struct LocalState: Codable, Equatable, Sendable {
    var events: [QueuedEvent] = []
    var incrementalStart: Date?
    var workoutAnchor: Data?
    var bodyMassAnchor: Data?
    var pendingPreview: PendingPreview?
}

enum PartitionLoadStatus: Equatable {
    case absent
    case loaded
    case corrupt(reason: String)
    case unsupportedVersion(Int)
    case failed(reason: String)

    var isUsable: Bool {
        switch self {
        case .absent, .loaded: return true
        default: return false
        }
    }
}

enum LocalStoreError: Error, LocalizedError, Equatable {
    case blocked(reason: String)
    case writeFailed(String)
    case exportFailed(String)

    var errorDescription: String? {
        switch self {
        case .blocked(let reason):
            return "Local storage is blocked: \(reason). Export or repair the file before scanning."
        case .writeFailed(let message):
            return "Could not save the local queue safely: \(message)"
        case .exportFailed(let message):
            return "Could not prepare the private export: \(message)"
        }
    }
}

private struct StoreEnvelope: Codable {
    let schemaVersion: Int
    let checksum: String
    let payload: LocalState
}

final class PartitionStore {
    static let supportVersion = 2
    let key: PartitionKey
    let fileURL: URL
    private(set) var status: PartitionLoadStatus
    private(set) var state: LocalState

    init(directoryURL: URL, key: PartitionKey) {
        self.key = key
        self.fileURL = directoryURL.appendingPathComponent("manifest.json")
        self.status = .absent
        self.state = LocalState()
        reload()
    }

    private static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .millisecondsSince1970
        encoder.outputFormatting = [.sortedKeys]
        return encoder
    }

    private static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .millisecondsSince1970
        return decoder
    }

    private func checksum(of payload: LocalState) throws -> String {
        let data = try Self.encoder().encode(payload)
        return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// Distinguishes absent from unreadable/corrupt/unsupported; never coerces
    /// a failed read into an empty state.
    func reload() {
        guard FileManager.default.fileExists(atPath: fileURL.path) else {
            status = .absent
            state = LocalState()
            return
        }
        let data: Data
        do {
            data = try Data(contentsOf: fileURL)
        } catch {
            status = .failed(reason: error.localizedDescription)
            state = LocalState()
            return
        }
        if data.isEmpty {
            status = .corrupt(reason: "The manifest file is empty.")
            state = LocalState()
            return
        }
        do {
            let envelope = try Self.decoder().decode(StoreEnvelope.self, from: data)
            guard envelope.schemaVersion == Self.supportVersion else {
                status = .unsupportedVersion(envelope.schemaVersion)
                state = LocalState()
                return
            }
            let expected = try checksum(of: envelope.payload)
            guard expected == envelope.checksum else {
                status = .corrupt(reason: "Checksum mismatch.")
                state = LocalState()
                return
            }
            state = envelope.payload
            status = .loaded
        } catch {
            status = .corrupt(reason: "Manifest could not be decoded.")
            state = LocalState()
        }
    }

    private func persist(_ next: LocalState) throws {
        guard status.isUsable else {
            throw LocalStoreError.blocked(reason: "existing local data is unreadable or unsupported")
        }
        let digest = try checksum(of: next)
        let envelope = StoreEnvelope(
            schemaVersion: Self.supportVersion,
            checksum: digest,
            payload: next
        )
        do {
            try FileManager.default.createDirectory(
                at: fileURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
            let data = try Self.encoder().encode(envelope)
            try data.write(
                to: fileURL,
                options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]
            )
            state = next
            status = .loaded
        } catch {
            throw LocalStoreError.writeFailed(error.localizedDescription)
        }
    }

    /// Adds events + advances anchors + clears/replaces preview in ONE atomic
    /// checksummed write. Duplicate operation IDs already present are ignored.
    func commit(
        events: [HealthEvent] = [],
        workoutAnchor: Data? = nil,
        bodyMassAnchor: Data? = nil,
        incrementalStart: Date? = nil,
        pendingPreview: PendingPreview? = nil,
        clearPreview: Bool = false
    ) throws {
        var next = state
        var known = Set(next.events.map { $0.id })
        for event in events {
            let queued = QueuedEvent(event: event)
            if known.contains(queued.id) { continue }
            known.insert(queued.id)
            next.events.append(queued)
        }
        if let workoutAnchor { next.workoutAnchor = workoutAnchor }
        if let bodyMassAnchor { next.bodyMassAnchor = bodyMassAnchor }
        if let incrementalStart, next.incrementalStart == nil {
            next.incrementalStart = incrementalStart
        }
        if clearPreview { next.pendingPreview = nil }
        if let pendingPreview { next.pendingPreview = pendingPreview }
        try persist(next)
    }

    func update(_ queued: QueuedEvent) throws {
        var next = state
        guard let index = next.events.firstIndex(where: { $0.id == queued.id }) else { return }
        next.events[index] = queued
        try persist(next)
    }

    func remove(id: String) throws {
        var next = state
        next.events.removeAll { $0.id == id }
        try persist(next)
    }

    func clearQueue() throws {
        var next = state
        next.events = []
        next.pendingPreview = nil
        try persist(next)
    }

    func clearAll() throws {
        try persist(LocalState())
    }

    // MARK: Private export of raw/corrupt bytes

    /// Copies the raw manifest (or pending bytes) to a private export file
    /// outside the store. Never deletes or replaces the original.
    func exportRaw(into directory: URL) throws -> URL {
        guard FileManager.default.fileExists(atPath: fileURL.path) else {
            throw LocalStoreError.exportFailed("No local store file exists for this partition.")
        }
        do {
            let data = try Data(contentsOf: fileURL)
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let target = directory.appendingPathComponent(
                "repnotch-companion-export-\(key.storageKey.prefix(10))-\(Int(Date().timeIntervalSince1970)).json"
            )
            try data.write(to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            return target
        } catch {
            throw LocalStoreError.exportFailed(error.localizedDescription)
        }
    }
}

enum LegacyInspection: Equatable {
    case absent
    case empty
    case hasData(bytes: Int, decodable: Bool)
    case unreadable(reason: String)
}

final class LocalStore {
    let baseDirectory: URL
    let partitionsDirectory: URL
    let quarantineDirectory: URL
    let legacyFileURL: URL

    init(baseDirectory: URL? = nil) {
        let base = baseDirectory ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("RepnotchCompanion", isDirectory: true)
        self.baseDirectory = base
        self.partitionsDirectory = base.appendingPathComponent("partitions", isDirectory: true)
        self.quarantineDirectory = base.appendingPathComponent("quarantine", isDirectory: true)
        self.legacyFileURL = base.appendingPathComponent("state.json")
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: partitionsDirectory, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var mutableBase = base
        try? mutableBase.setResourceValues(values)
    }

    func partition(for key: PartitionKey) -> PartitionStore {
        let directory = partitionsDirectory.appendingPathComponent(key.storageKey, isDirectory: true)
        return PartitionStore(directoryURL: directory, key: key)
    }

    /// Inspects the legacy v1 global queue at the old path. Non-empty data has
    /// no verified v2 binding and is never auto-attached; it is quarantined on
    /// explicit action and kept exportable/removable by the owner.
    func inspectLegacy() -> LegacyInspection {
        guard FileManager.default.fileExists(atPath: legacyFileURL.path) else { return .absent }
        let data: Data
        do {
            data = try Data(contentsOf: legacyFileURL)
        } catch {
            return .unreadable(reason: error.localizedDescription)
        }
        if data.isEmpty { return .empty }
        let object = try? JSONSerialization.jsonObject(with: data)
        let decodable = object != nil
        return .hasData(bytes: data.count, decodable: decodable)
    }

    /// Moves raw legacy bytes into quarantine after a successful copy. The
    /// original is removed only after the quarantine copy is written.
    @discardableResult
    func quarantineLegacy() throws -> URL? {
        guard FileManager.default.fileExists(atPath: legacyFileURL.path) else { return nil }
        do {
            let data = try Data(contentsOf: legacyFileURL)
            try FileManager.default.createDirectory(at: quarantineDirectory, withIntermediateDirectories: true)
            let target = quarantineDirectory.appendingPathComponent(
                "legacy-state-\(Int(Date().timeIntervalSince1970)).json"
            )
            try data.write(to: target, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            try FileManager.default.removeItem(at: legacyFileURL)
            return target
        } catch {
            throw LocalStoreError.exportFailed(error.localizedDescription)
        }
    }

    func quarantinedFiles() -> [URL] {
        (try? FileManager.default.contentsOfDirectory(
            at: quarantineDirectory,
            includingPropertiesForKeys: nil
        )) ?? []
    }

    func removeQuarantinedFile(_ url: URL) throws {
        try FileManager.default.removeItem(at: url)
    }
}
