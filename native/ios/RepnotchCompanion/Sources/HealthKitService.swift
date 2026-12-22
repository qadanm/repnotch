// Read-only HealthKit boundary for the optional companion.
// - Requests only walking workouts and, when explicitly enabled, body mass.
// - Never requests write access, heart rate, location or unrelated metadata.
// - Uses HKAnchoredObjectQuery bounded by a user-selected date window and keeps
//   the returned anchor only with the confirmed queue commit.
// - HealthKit does not reveal read authorization as granted/denied, so zero
//   samples are reported as "No readable samples yet; check Health permissions".
import Foundation
import HealthKit

enum HealthKitServiceError: LocalizedError {
    case unavailable
    case queryFailed(String)

    var errorDescription: String? {
        switch self {
        case .unavailable: return "Apple Health is not available on this device."
        case .queryFailed(let message): return "Health query failed: \(message)"
        }
    }
}

struct HealthScanPreview: Equatable {
    var events: [HealthEvent]
    var workoutAnchor: Data?
    var bodyMassAnchor: Data?
    var walkCount: Int
    var missingDistanceCount: Int
    var bodyMassCount: Int
    var deletionCount: Int
    var totalReadableSamples: Int
}

private struct AnchoredQueryResult {
    let samples: [HKSample]
    let deleted: [HKDeletedObject]
    let anchor: HKQueryAnchor?
}

enum HealthKitService {
    private static let store = HKHealthStore()

    static var isAvailable: Bool {
        HKHealthStore.isHealthDataAvailable()
    }

    /// Requests read-only access to walking workouts and (only when opted in)
    /// body mass. Returns whether the authorization UI completed; it never
    /// claims to know the user's read choice.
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

    private static func anchor(from data: Data?) -> HKQueryAnchor? {
        guard let data else { return nil }
        return try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: data)
    }

    private static func archived(_ anchor: HKQueryAnchor?) -> Data? {
        guard let anchor else { return nil }
        return try? NSKeyedArchiver.archivedData(withRootObject: anchor, requiringSecureCoding: true)
    }

    private static func anchored(
        type: HKSampleType,
        predicate: NSPredicate,
        anchor: HKQueryAnchor?
    ) async throws -> AnchoredQueryResult {
        try await withCheckedThrowingContinuation { continuation in
            var resumed = false
            let query = HKAnchoredObjectQuery(
                type: type,
                predicate: predicate,
                anchor: anchor,
                limit: HKObjectQueryNoLimit
            ) { _, samples, deleted, newAnchor, error in
                guard !resumed else { return }
                resumed = true
                if let error {
                    continuation.resume(throwing: HealthKitServiceError.queryFailed(error.localizedDescription))
                } else {
                    continuation.resume(
                        returning: AnchoredQueryResult(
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

    /// Scans the recent window using anchored queries. Nothing is sent or
    /// persisted here; the caller shows a preview and commits only on confirm.
    static func scan(
        days: Int,
        previousWorkoutAnchor: Data?,
        previousBodyMassAnchor: Data?,
        includeBodyMass: Bool,
        sourceId: UUID,
        now: Date = Date()
    ) async throws -> HealthScanPreview {
        guard isAvailable else { throw HealthKitServiceError.unavailable }
        let windowStart = now.addingTimeInterval(-Double(max(1, days)) * 86_400)
        func windowPredicate(_ extra: NSPredicate) -> NSPredicate {
            let dates = HKQuery.predicateForSamples(withStart: windowStart, end: now, options: .strictStartDate)
            return NSCompoundPredicate(andPredicateWithSubpredicates: [extra, dates])
        }

        let workoutType = HKObjectType.workoutType()
        let workoutResult = try await anchored(
            type: workoutType,
            predicate: windowPredicate(HKQuery.predicateForWorkouts(with: .walking)),
            anchor: anchor(from: previousWorkoutAnchor)
        )

        var events: [HealthEvent] = []
        var walkCount = 0
        var missingDistanceCount = 0
        var deletionCount = 0
        var readableSamples = 0

        for sample in workoutResult.samples {
            guard let workout = sample as? HKWorkout, workout.workoutActivityType == .walking else { continue }
            readableSamples += 1
            let distance = workout.totalDistance?.doubleValue(for: .meter())
            let operationId = HealthEvent.deterministicOperationId(
                kind: "walk",
                sourceId: sourceId,
                value: workout.uuid.uuidString
            )
            if let event = try? HealthEvent.walking(
                operationId: operationId,
                sourceId: sourceId,
                start: workout.startDate,
                end: workout.endDate,
                distanceM: distance
            ) {
                events.append(event)
                walkCount += 1
                if distance == nil { missingDistanceCount += 1 }
            }
        }
        for deleted in workoutResult.deleted {
            deletionCount += 1
            events.append(
                HealthEvent.deleteWalk(
                    operationId: HealthEvent.deterministicOperationId(
                        kind: "delete-walk",
                        sourceId: sourceId,
                        value: deleted.uuid.uuidString
                    ),
                    sourceId: sourceId,
                    at: now
                )
            )
        }

        var bodyMassAnchorData: Data?
        var bodyMassCount = 0
        if includeBodyMass, let massType = HKObjectType.quantityType(forIdentifier: .bodyMass) {
            let massResult = try await anchored(
                type: massType,
                predicate: HKQuery.predicateForSamples(withStart: windowStart, end: now, options: .strictStartDate),
                anchor: anchor(from: previousBodyMassAnchor)
            )
            for sample in massResult.samples {
                guard let quantity = sample as? HKQuantitySample else { continue }
                readableSamples += 1
                let kg = quantity.quantity.doubleValue(for: .gramUnit(with: .kilo))
                let operationId = HealthEvent.deterministicOperationId(
                    kind: "body-mass",
                    sourceId: sourceId,
                    value: quantity.uuid.uuidString
                )
                if let event = try? HealthEvent.bodyMass(
                    operationId: operationId,
                    sourceId: sourceId,
                    at: quantity.startDate,
                    kg: kg
                ) {
                    events.append(event)
                    bodyMassCount += 1
                }
            }
            for deleted in massResult.deleted {
                deletionCount += 1
                events.append(
                    HealthEvent.deleteBodyMass(
                        operationId: HealthEvent.deterministicOperationId(
                            kind: "delete-body-mass",
                            sourceId: sourceId,
                            value: deleted.uuid.uuidString
                        ),
                        sourceId: sourceId,
                        at: now
                    )
                )
            }
            bodyMassAnchorData = archived(massResult.anchor)
        }

        return HealthScanPreview(
            events: events,
            workoutAnchor: archived(workoutResult.anchor),
            bodyMassAnchor: bodyMassAnchorData,
            walkCount: walkCount,
            missingDistanceCount: missingDistanceCount,
            bodyMassCount: bodyMassCount,
            deletionCount: deletionCount,
            totalReadableSamples: readableSamples
        )
    }
}
