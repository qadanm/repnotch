// Read-only HealthKit boundary for the optional companion (protocol v2).
// - Requests only walking workouts and, when explicitly enabled, body mass.
// - Never requests write access, heart rate, location or unrelated metadata.
// - Uses finite anchored pages (never HKObjectQueryNoLimit). Incremental sync
//   uses a fixed-start predicate + stored anchors; a wider historical range is
//   a bounded backfill with a frozen [start, end] window and no reused anchor.
// - Pagination callbacks let the app persist a resumable preview + page anchor
//   atomically after every page, so an interrupted scan never silently skips
//   unconfirmed samples.
import Foundation
import HealthKit

enum HealthKitServiceError: LocalizedError {
    case unavailable
    case queryFailed(String)
    case tooManySamples

    var errorDescription: String? {
        switch self {
        case .unavailable: return "Apple Health is not available on this device."
        case .queryFailed(let message): return "Health query failed: \(message)"
        case .tooManySamples:
            return "That range contains too many samples for one preview. Choose a shorter range."
        }
    }
}

struct AnchoredPage {
    let samples: [HKSample]
    let deleted: [HKDeletedObject]
    let anchor: HKQueryAnchor?
}

struct HealthScanOutcome {
    var events: [HealthEvent]
    var workoutAnchor: Data?
    var bodyMassAnchor: Data?
    var walkCount: Int
    var missingDistanceCount: Int
    var bodyMassCount: Int
    var deletionCount: Int
    var totalReadableSamples: Int
}

struct HealthScanCallbacks {
    /// Called after each bounded page with the accumulated events and the
    /// latest per-type anchors. The app must persist this before returning.
    let onPage: @Sendable (HealthScanOutcome) async throws -> Void
}

enum HealthKitService {
    private static let store = HKHealthStore()
    static let queryVersion = 2
    static let pageLimit = 100
    static let maxPreviewEvents = 1000

    static var isAvailable: Bool {
        HKHealthStore.isHealthDataAvailable()
    }

    /// Requests read-only access to walking workouts and (only when opted in)
    /// body mass. Returns whether the authorization UI completed; HealthKit
    /// deliberately does not reveal whether read access was granted.
    static func requestReadAccess(includeBodyMass: Bool) async throws -> Bool {
        guard isAvailable else { throw HealthKitServiceError.unavailable }
        var types: Set<HKObjectType> = [HKObjectType.workoutType()]
        if includeBodyMass, let mass = HKObjectType.quantityType(forIdentifier: .bodyMass) {
            types.insert(mass)
        }
        return try await withCheckedThrowingContinuation { continuation in
            store.requestAuthorization(toShare: [], read: types) { success, error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume(returning: success)
                }
            }
        }
    }

    static func decodeAnchor(_ data: Data?) -> HKQueryAnchor? {
        guard let data else { return nil }
        return try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
    }

    static func encodeAnchor(_ anchor: HKQueryAnchor?) -> Data? {
        guard let anchor else { return nil }
        return try? NSKeyedArchiver.archivedData(
            withRootObject: anchor,
            requiringSecureCoding: true
        )
    }

    /// One finite anchored page. `limit` is always a positive number.
    private static func queryPage(
        type: HKSampleType,
        predicate: NSPredicate,
        anchor: HKQueryAnchor?,
        limit: Int
    ) async throws -> AnchoredPage {
        try await withCheckedThrowingContinuation { continuation in
            var resumed = false
            let query = HKAnchoredObjectQuery(
                type: type,
                predicate: predicate,
                anchor: anchor,
                limit: limit
            ) { _, samples, deleted, newAnchor, error in
                guard !resumed else { return }
                resumed = true
                if let error {
                    continuation.resume(
                        throwing: HealthKitServiceError.queryFailed(error.localizedDescription)
                    )
                } else {
                    continuation.resume(
                        returning: AnchoredPage(
                            samples: samples ?? [],
                            deleted: deleted ?? [],
                            anchor: newAnchor
                        )
                    )
                }
            }
            store.execute(query)
        }
    }

    private static func eventsFromWorkoutPage(
        _ page: AnchoredPage,
        accountBinding: String,
        sourceId: UUID,
        now: Date
    ) -> [HealthEvent] {
        var events: [HealthEvent] = []
        for sample in page.samples {
            guard let workout = sample as? HKWorkout,
                  workout.workoutActivityType == .walking
            else { continue }
            let distance = workout.totalDistance?.doubleValue(for: .meter())
            if let event = try? HealthEvent.walkingV2(
                accountBinding: accountBinding,
                sourceId: sourceId,
                healthKitUUID: workout.uuid,
                start: workout.startDate,
                end: workout.endDate,
                distanceM: distance
            ) {
                events.append(event)
            }
        }
        for deleted in page.deleted {
            events.append(
                HealthEvent.deleteWalkV2(
                    accountBinding: accountBinding,
                    sourceId: sourceId,
                    healthKitUUID: deleted.uuid,
                    observedAt: now
                )
            )
        }
        return events
    }

    private static func eventsFromBodyMassPage(
        _ page: AnchoredPage,
        accountBinding: String,
        sourceId: UUID,
        now: Date
    ) -> [HealthEvent] {
        var events: [HealthEvent] = []
        for sample in page.samples {
            guard let quantity = sample as? HKQuantitySample else { continue }
            let kg = quantity.quantity.doubleValue(for: .gramUnit(with: .kilo))
            if let event = try? HealthEvent.bodyMassV2(
                accountBinding: accountBinding,
                sourceId: sourceId,
                healthKitUUID: quantity.uuid,
                at: quantity.startDate,
                kg: kg
            ) {
                events.append(event)
            }
        }
        for deleted in page.deleted {
            events.append(
                HealthEvent.deleteBodyMassV2(
                    accountBinding: accountBinding,
                    sourceId: sourceId,
                    healthKitUUID: deleted.uuid,
                    observedAt: now
                )
            )
        }
        return events
    }

    private static func summarize(_ events: [HealthEvent]) -> HealthScanOutcome {
        HealthScanOutcome(
            events: events,
            workoutAnchor: nil,
            bodyMassAnchor: nil,
            walkCount: events.filter { $0.kind == .walk }.count,
            missingDistanceCount: events.filter { $0.kind == .walk && $0.payload.distanceM == nil }
                .count,
            bodyMassCount: events.filter { $0.kind == .bodyMass }.count,
            deletionCount: events.filter {
                $0.kind == .deleteWalk || $0.kind == .deleteBodyMass
            }.count,
            totalReadableSamples: events.filter {
                $0.kind == .walk || $0.kind == .bodyMass
            }.count
        )
    }

    private static func dedupAppend(_ base: [HealthEvent], _ addition: [HealthEvent]) -> [HealthEvent] {
        var known = Set(base.map { "\($0.kind.rawValue)|\($0.operationId.uuidString.lowercased())" })
        var result = base
        for event in addition {
            let key = "\(event.kind.rawValue)|\(event.operationId.uuidString.lowercased())"
            if !known.contains(key) {
                known.insert(key)
                result.append(event)
            }
        }
        return result
    }

    /// Incremental sync with a fixed-start predicate and existing anchors.
    /// Each query is paged with a finite limit; the callback receives the
    /// latest preview snapshot after every page.
    static func incrementalScan(
        accountBinding: String,
        sourceId: UUID,
        fixedStart: Date,
        workoutAnchor: Data?,
        bodyMassAnchor: Data?,
        includeBodyMass: Bool,
        initialEvents: [HealthEvent] = [],
        now: Date = Date(),
        callbacks: HealthScanCallbacks
    ) async throws -> HealthScanOutcome {
        guard isAvailable else { throw HealthKitServiceError.unavailable }
        let datePredicate = HKQuery.predicateForSamples(
            withStart: fixedStart,
            end: nil,
            options: .strictStartDate
        )
        let workoutPredicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
            HKQuery.predicateForWorkouts(with: .walking),
            datePredicate,
        ])
        var events = initialEvents
        var currentWorkoutAnchor = decodeAnchor(workoutAnchor)

        while true {
            let page = try await queryPage(
                type: HKObjectType.workoutType(),
                predicate: workoutPredicate,
                anchor: currentWorkoutAnchor,
                limit: pageLimit
            )
            let pageEvents = eventsFromWorkoutPage(
                page,
                accountBinding: accountBinding,
                sourceId: sourceId,
                now: now
            )
            events = dedupAppend(events, pageEvents)
            if events.count > maxPreviewEvents { throw HealthKitServiceError.tooManySamples }
            currentWorkoutAnchor = page.anchor
            var outcome = summarize(events)
            outcome.workoutAnchor = encodeAnchor(currentWorkoutAnchor)
            try await callbacks.onPage(outcome)
            let advanced = page.samples.count >= pageLimit || page.deleted.count >= pageLimit
            if !advanced || page.anchor == nil { break }
        }

        var currentBodyMassAnchor = decodeAnchor(bodyMassAnchor)
        var massAnchorData = bodyMassAnchor
        if includeBodyMass, let massType = HKObjectType.quantityType(forIdentifier: .bodyMass) {
            while true {
                let page = try await queryPage(
                    type: massType,
                    predicate: datePredicate,
                    anchor: currentBodyMassAnchor,
                    limit: pageLimit
                )
                let pageEvents = eventsFromBodyMassPage(
                    page,
                    accountBinding: accountBinding,
                    sourceId: sourceId,
                    now: now
                )
                events = dedupAppend(events, pageEvents)
                if events.count > maxPreviewEvents { throw HealthKitServiceError.tooManySamples }
                currentBodyMassAnchor = page.anchor
                massAnchorData = encodeAnchor(currentBodyMassAnchor)
                var outcome = summarize(events)
                outcome.workoutAnchor = encodeAnchor(currentWorkoutAnchor)
                outcome.bodyMassAnchor = massAnchorData
                try await callbacks.onPage(outcome)
                let advanced = page.samples.count >= pageLimit || page.deleted.count >= pageLimit
                if !advanced || page.anchor == nil { break }
            }
        }
        var final = summarize(events)
        final.workoutAnchor = encodeAnchor(currentWorkoutAnchor)
        final.bodyMassAnchor = includeBodyMass ? massAnchorData : bodyMassAnchor
        return final
    }

    /// Frozen-window historical backfill with no reused anchor. Pages with a
    /// finite limit inside a fixed predicate; all samples are deduped by stable
    /// operation/sample identity. Confirmation never advances incremental
    /// anchors; overlapping incremental results are server-deduped.
    static func backfillScan(
        accountBinding: String,
        sourceId: UUID,
        windowStart: Date,
        windowEnd: Date,
        includeBodyMass: Bool,
        initialEvents: [HealthEvent] = [],
        now: Date = Date(),
        callbacks: HealthScanCallbacks
    ) async throws -> HealthScanOutcome {
        guard isAvailable else { throw HealthKitServiceError.unavailable }
        guard windowEnd > windowStart else { throw HealthKitServiceError.queryFailed("Invalid range") }
        let rangePredicate = HKQuery.predicateForSamples(
            withStart: windowStart,
            end: windowEnd,
            options: .strictStartDate
        )
        let workoutPredicate = NSCompoundPredicate(andPredicateWithSubpredicates: [
            HKQuery.predicateForWorkouts(with: .walking),
            rangePredicate,
        ])
        var events = initialEvents
        var workoutPageAnchor: HKQueryAnchor?
        while true {
            let page = try await queryPage(
                type: HKObjectType.workoutType(),
                predicate: workoutPredicate,
                anchor: workoutPageAnchor,
                limit: pageLimit
            )
            events = dedupAppend(
                events,
                eventsFromWorkoutPage(
                    page,
                    accountBinding: accountBinding,
                    sourceId: sourceId,
                    now: now
                )
            )
            if events.count > maxPreviewEvents { throw HealthKitServiceError.tooManySamples }
            workoutPageAnchor = page.anchor
            let outcome = summarize(events)
            try await callbacks.onPage(outcome)
            let advanced = page.samples.count >= pageLimit || page.deleted.count >= pageLimit
            if !advanced || page.anchor == nil { break }
        }
        if includeBodyMass, let massType = HKObjectType.quantityType(forIdentifier: .bodyMass) {
            var massPageAnchor: HKQueryAnchor?
            while true {
                let page = try await queryPage(
                    type: massType,
                    predicate: rangePredicate,
                    anchor: massPageAnchor,
                    limit: pageLimit
                )
                events = dedupAppend(
                    events,
                    eventsFromBodyMassPage(
                        page,
                        accountBinding: accountBinding,
                        sourceId: sourceId,
                        now: now
                    )
                )
                if events.count > maxPreviewEvents { throw HealthKitServiceError.tooManySamples }
                massPageAnchor = page.anchor
                let outcome = summarize(events)
                try await callbacks.onPage(outcome)
                let advanced = page.samples.count >= pageLimit || page.deleted.count >= pageLimit
                if !advanced || page.anchor == nil { break }
            }
        }
        return summarize(events)
    }
}
