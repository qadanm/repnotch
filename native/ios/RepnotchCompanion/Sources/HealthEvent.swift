// Transport contract for the optional native Health import companion.
// Kept deliberately small and pure; server validation mirrors this contract in
// lib/native/health-contract.mjs. No HealthKit, storage or networking here.
import CryptoKit
import Foundation

struct HealthEvent: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable {
        case walk
        case bodyMass = "body-mass"
        case deleteWalk = "delete-walk"
        case deleteBodyMass = "delete-body-mass"
    }

    struct Payload: Codable, Equatable, Sendable {
        let endAt: String?
        let distanceM: Double?
        let kg: Double?

        enum CodingKeys: String, CodingKey { case endAt, distanceM, kg }

        func encode(to encoder: Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            if let endAt {
                try container.encode(endAt, forKey: .endAt)
                if let distanceM {
                    try container.encode(distanceM, forKey: .distanceM)
                } else {
                    try container.encodeNil(forKey: .distanceM)
                }
            }
            if let kg {
                try container.encode(kg, forKey: .kg)
            }
        }
    }

    let version: Int
    let operationId: UUID
    let source: String
    let sourceId: UUID
    let kind: Kind
    let eventAt: String
    let payload: Payload

    static func utc(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        return formatter.string(from: date)
    }

    static func date(fromUTC value: String) -> Date? {
        guard value.hasSuffix("Z"), value.count == 24 else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        guard let date = formatter.date(from: value) else { return nil }
        return utc(date) == value ? date : nil
    }

    static func walking(
        operationId: UUID,
        sourceId: UUID,
        start: Date,
        end: Date,
        distanceM: Double?
    ) throws -> Self {
        guard end > start,
              distanceM.map({ $0.isFinite && $0 > 0 && $0 <= 1_000_000 }) ?? true
        else { throw ContractError.invalid }
        return HealthEvent(
            version: 1,
            operationId: operationId,
            source: "apple-health",
            sourceId: sourceId,
            kind: .walk,
            eventAt: utc(start),
            payload: Payload(endAt: utc(end), distanceM: distanceM, kg: nil)
        )
    }

    static func bodyMass(
        operationId: UUID,
        sourceId: UUID,
        at: Date,
        kg: Double
    ) throws -> Self {
        guard kg.isFinite, kg > 0, kg <= 1000 else { throw ContractError.invalid }
        return HealthEvent(
            version: 1,
            operationId: operationId,
            source: "apple-health",
            sourceId: sourceId,
            kind: .bodyMass,
            eventAt: utc(at),
            payload: Payload(endAt: nil, distanceM: nil, kg: kg)
        )
    }

    static func deleteWalk(operationId: UUID, sourceId: UUID, at: Date) -> Self {
        HealthEvent(
            version: 1,
            operationId: operationId,
            source: "apple-health",
            sourceId: sourceId,
            kind: .deleteWalk,
            eventAt: utc(at),
            payload: Payload(endAt: nil, distanceM: nil, kg: nil)
        )
    }

    static func deleteBodyMass(operationId: UUID, sourceId: UUID, at: Date) -> Self {
        HealthEvent(
            version: 1,
            operationId: operationId,
            source: "apple-health",
            sourceId: sourceId,
            kind: .deleteBodyMass,
            eventAt: utc(at),
            payload: Payload(endAt: nil, distanceM: nil, kg: nil)
        )
    }

    enum ContractError: Error, LocalizedError, Equatable {
        case invalid

        var errorDescription: String? { "This health sample cannot be represented safely." }
    }

    func validate() -> Bool {
        guard version == 1, source == "apple-health",
              let eventDate = HealthEvent.date(fromUTC: eventAt) else { return false }
        switch kind {
        case .walk:
            guard let endAt = payload.endAt, let endDate = HealthEvent.date(fromUTC: endAt),
                  endDate > eventDate, payload.kg == nil else { return false }
            if let distanceM = payload.distanceM {
                return distanceM.isFinite && distanceM > 0 && distanceM <= 1_000_000
            }
            return true
        case .bodyMass:
            guard let kg = payload.kg, kg.isFinite, kg > 0, kg <= 1000,
                  payload.endAt == nil, payload.distanceM == nil else { return false }
            return true
        case .deleteWalk, .deleteBodyMass:
            return payload.endAt == nil && payload.distanceM == nil && payload.kg == nil
        }
    }

    /// Deterministic UUIDv4-shaped operation ID derived from a stable namespace,
    /// the paired source and HealthKit's own UUID. Re-scanning the same sample
    /// produces the same operation ID, which is what makes sync idempotent.
    static func deterministicOperationId(kind: String, sourceId: UUID, value: String) -> UUID {
        let input = "\(kind)|\(sourceId.uuidString.lowercased())|\(value)"
        let digest = Array(SHA256.hash(data: Data(input.utf8)))
        var bytes = Array(digest.prefix(16))
        bytes[6] = (bytes[6] & 0x0f) | 0x40
        bytes[8] = (bytes[8] & 0x3f) | 0x80
        let hex = bytes.map { String(format: "%02x", $0) }.joined()
        let formatted = "\(hex.prefix(8))-\(hex.dropFirst(8).prefix(4))-\(hex.dropFirst(12).prefix(4))-\(hex.dropFirst(16).prefix(4))-\(hex.dropFirst(20).prefix(12))"
        return UUID(uuidString: formatted)!
    }
}
