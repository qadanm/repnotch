// Durable, file-protected local queue and anchor state. One JSON file holds the
// confirmed outbox and the HealthKit anchors so committing a scan (new/deleted
// events + advanced anchors) is a single atomic write. Events stay queued
// across launches/disconnects until a receipt is acknowledged or the user
// explicitly clears/disconnects; the operation UUID/body never changes on
// retry.
import Foundation

struct QueuedEvent: Codable, Identifiable, Equatable, Sendable {
    var id: String { "\(event.kind.rawValue)|\(event.operationId.uuidString.lowercased())" }
    let event: HealthEvent
    var attempts: Int
    var lastError: String?
    let queuedAt: Date

    init(event: HealthEvent, attempts: Int = 0, lastError: String? = nil, queuedAt: Date = Date()) {
        self.event = event
        self.attempts = attempts
        self.lastError = lastError
        self.queuedAt = queuedAt
    }
}

struct LocalState: Codable, Equatable {
    var events: [QueuedEvent] = []
    var workoutAnchor: Data?
    var bodyMassAnchor: Data?
}

final class LocalStore {
    let directoryURL: URL
    let fileURL: URL
    private(set) var state = LocalState()

    init(directoryURL: URL? = nil) {
        let base = directoryURL ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("RepnotchCompanion", isDirectory: true)
        self.directoryURL = base
        self.fileURL = base.appendingPathComponent("state.json")
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var mutableBase = base
        try? mutableBase.setResourceValues(values)
        load()
    }

    func load() {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        guard let data = try? Data(contentsOf: fileURL),
              let decoded = try? decoder.decode(LocalState.self, from: data)
        else {
            state = LocalState()
            return
        }
        state = decoded
    }

    private func persist(_ next: LocalState) throws {
        try FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        let data = try encoder.encode(next)
        try data.write(to: fileURL, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        state = next
    }

    /// Adds events to the durable queue and advances anchors in one atomic
    /// write. Duplicate operation IDs already in the queue are ignored.
    func commitScan(events: [HealthEvent], workoutAnchor: Data?, bodyMassAnchor: Data?) throws {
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
        try persist(next)
    }

    func clearAll() throws {
        try persist(LocalState())
    }
}
