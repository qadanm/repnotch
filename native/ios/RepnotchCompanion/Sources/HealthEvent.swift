// Transport contract for the optional native Health import companion.
// Supports protocol v1 (legacy fixture compatibility) and v2 (stable sample
// identity, deterministic operation IDs, deletion target). Pure; no HealthKit,
// storage or networking here.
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

        init(endAt: String? = nil, distanceM: Double? = nil, kg: Double? = nil) {
            self.endAt = endAt
            self.distanceM = distanceM
            self.kg = kg
        }

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: CodingKeys.self)
            endAt = try container.decodeIfPresent(String.self, forKey: .endAt)
            distanceM = try container.decodeIfPresent(Double.self, forKey: .distanceM)
            kg = try container.decodeIfPresent(Double.self, forKey: .kg)
        }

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
    let sampleKey: String?
    let payload: Payload

    enum ContractError: Error, LocalizedError, Equatable {
        case invalid

        var errorDescription: String? { "This health sample cannot be represented safely." }
    }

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

    // MARK: v1 factories (legacy fixture / wire compatibility)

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
            sampleKey: nil,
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
            sampleKey: nil,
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
            sampleKey: nil,
            payload: Payload()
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
            sampleKey: nil,
            payload: Payload()
        )
    }

    // MARK: v2 factories

    static func walkingV2(
        accountBinding: String,
        sourceId: UUID,
        healthKitUUID: UUID,
        start: Date,
        end: Date,
        distanceM: Double?
    ) throws -> Self {
        guard end > start,
              distanceM.map({ $0.isFinite && $0 > 0 && $0 <= 1_000_000 }) ?? true
        else { throw ContractError.invalid }
        let sampleKey = deterministicSampleKey(
            accountBinding: accountBinding,
            kind: Kind.walk.rawValue,
            value: healthKitUUID.uuidString
        )
        let operationId = deterministicOperationId(
            accountBinding: accountBinding,
            kind: Kind.walk.rawValue,
            value: healthKitUUID.uuidString
        )
        return HealthEvent(
            version: 2,
            operationId: operationId,
            source: "apple-health",
            sourceId: sourceId,
            kind: .walk,
            eventAt: utc(start),
            sampleKey: sampleKey,
            payload: Payload(endAt: utc(end), distanceM: distanceM, kg: nil)
        )
    }

    static func bodyMassV2(
        accountBinding: String,
        sourceId: UUID,
        healthKitUUID: UUID,
        at: Date,
        kg: Double
    ) throws -> Self {
        guard kg.isFinite, kg > 0, kg <= 1000 else { throw ContractError.invalid }
        return HealthEvent(
            version: 2,
            operationId: deterministicOperationId(
                accountBinding: accountBinding,
                kind: Kind.bodyMass.rawValue,
                value: healthKitUUID.uuidString
            ),
            source: "apple-health",
            sourceId: sourceId,
            kind: .bodyMass,
            eventAt: utc(at),
            sampleKey: deterministicSampleKey(
                accountBinding: accountBinding,
                kind: Kind.bodyMass.rawValue,
                value: healthKitUUID.uuidString
            ),
            payload: Payload(endAt: nil, distanceM: nil, kg: kg)
        )
    }

    /// Source deletion target is the same stable sampleKey as the original
    /// sample. `observedAt` is operational metadata; the server's canonical v2
    /// fingerprint deliberately excludes it so a regenerated retry matches.
    static func deleteWalkV2(
        accountBinding: String,
        sourceId: UUID,
        healthKitUUID: UUID,
        observedAt: Date
    ) -> Self {
        HealthEvent(
            version: 2,
            operationId: deterministicOperationId(
                accountBinding: accountBinding,
                kind: Kind.deleteWalk.rawValue,
                value: healthKitUUID.uuidString
            ),
            source: "apple-health",
            sourceId: sourceId,
            kind: .deleteWalk,
            eventAt: utc(observedAt),
            sampleKey: deterministicSampleKey(
                accountBinding: accountBinding,
                kind: Kind.walk.rawValue,
                value: healthKitUUID.uuidString
            ),
            payload: Payload()
        )
    }

    static func deleteBodyMassV2(
        accountBinding: String,
        sourceId: UUID,
        healthKitUUID: UUID,
        observedAt: Date
    ) -> Self {
        HealthEvent(
            version: 2,
            operationId: deterministicOperationId(
                accountBinding: accountBinding,
                kind: Kind.deleteBodyMass.rawValue,
                value: healthKitUUID.uuidString
            ),
            source: "apple-health",
            sourceId: sourceId,
            kind: .deleteBodyMass,
            eventAt: utc(observedAt),
            sampleKey: deterministicSampleKey(
                accountBinding: accountBinding,
                kind: Kind.bodyMass.rawValue,
                value: healthKitUUID.uuidString
            ),
            payload: Payload()
        )
    }

    var protocolVersion: Int { version }

    func validate() -> Bool {
        guard version == 1 || version == 2,
              source == "apple-health",
              let eventDate = HealthEvent.date(fromUTC: eventAt)
        else { return false }
        if version == 2 {
            guard let sampleKey, HealthEvent.isValidSampleKey(sampleKey) else { return false }
        } else if sampleKey != nil {
            return false
        }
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

    /// Canonical SHA-256 fingerprint for a protocol v2 event, matching the
    /// server's canonicalHealthEventV2 (deletion identity excludes observation
    /// wall-clock metadata).
    func canonicalFingerprint() -> String {
        guard version == 2, let sampleKey else { return "" }
        func quoted(_ value: String) -> String { "\"\(value)\"" }
        func number(_ value: Double) -> String {
            if value.isFinite, value.rounded() == value, abs(value) < 1e15 {
                return String(Int(value))
            }
            return String(value)
        }
        var fields: [String] = [
            "2",
            quoted(operationId.uuidString.lowercased()),
            quoted(source),
            quoted(sourceId.uuidString.lowercased()),
            quoted(kind.rawValue),
            quoted(sampleKey.lowercased()),
        ]
        switch kind {
        case .walk:
            let distance = payload.distanceM.map { number($0) } ?? "null"
            fields.append("[\(quoted(eventAt)),\(quoted(payload.endAt ?? "")),\(distance)]")
        case .bodyMass:
            fields.append("[\(quoted(eventAt)),\(number(payload.kg ?? 0))]")
        case .deleteWalk, .deleteBodyMass:
            fields.append("[]")
        }
        return HealthEvent.sha256Hex("[" + fields.joined(separator: ",") + "]")
    }

    static func isValidSampleKey(_ value: String) -> Bool {
        guard value.count == 64 else { return false }
        return value.allSatisfy { character in
            character.isNumber || ("a"..."f").contains(String(character))
        }
    }

    static func sha256Hex(_ input: String) -> String {
        SHA256.hash(data: Data(input.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    static func deterministicSampleKey(
        accountBinding: String,
        kind: String,
        value: String
    ) -> String {
        sha256Hex(
            "repnotch-sample-v2|\(accountBinding.lowercased())|\(kind)|\(value.lowercased())"
        )
    }

    static func deterministicOperationId(
        accountBinding: String,
        kind: String,
        value: String
    ) -> UUID {
        let input =
            "repnotch-op-v2|\(accountBinding.lowercased())|\(kind)|\(value.lowercased())"
        return uuidFromDigest(Array(SHA256.hash(data: Data(input.utf8))))
    }

    /// Legacy v1 helper retained for old fixture tests.
    static func deterministicOperationId(kind: String, sourceId: UUID, value: String) -> UUID {
        let input = "\(kind)|\(sourceId.uuidString.lowercased())|\(value)"
        return uuidFromDigest(Array(SHA256.hash(data: Data(input.utf8))))
    }

    private static func uuidFromDigest(_ digest: [UInt8]) -> UUID {
        var bytes = Array(digest.prefix(16))
        bytes[6] = (bytes[6] & 0x0f) | 0x40
        bytes[8] = (bytes[8] & 0x3f) | 0x80
        let hex = bytes.map { String(format: "%02x", $0) }.joined()
        let formatted =
            "\(hex.prefix(8))-\(hex.dropFirst(8).prefix(4))-\(hex.dropFirst(12).prefix(4))-\(hex.dropFirst(16).prefix(4))-\(hex.dropFirst(20).prefix(12))"
        return UUID(uuidString: formatted)!
    }
}
