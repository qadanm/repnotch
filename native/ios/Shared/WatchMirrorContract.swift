// Executable shared contract for the optional read-only Watch mirror. Mirrors
// lib/machines-watch-mirror.mjs: sparse snapshot validation, server-allocated
// generation/mirrorId lease ordering, persistent clear tombstones, expiry and
// absolute rest timers. It has no ability to mutate a workout and carries no
// token/weight/reps/health data.
import Foundation

let watchMirrorMaxTTLMs: Double = 120_000
let watchMirrorClockSkewMs: Double = 30_000

struct WatchMirrorSnapshot: Codable, Equatable, Sendable {
    let v: Int
    let generation: Int
    let mirrorId: String
    let sessionId: String
    let epoch: Int
    let seq: Int
    let sentAt: Double
    let expiresAt: Double
    let mode: String
    let done: Int
    let total: Int
    let station: String
    let restEndsAt: Double?

    var isValid: Bool {
        guard v == 1,
              generation >= 1,
              !mirrorId.isEmpty,
              mirrorId.count <= 120,
              !sessionId.isEmpty,
              epoch > 0,
              seq >= 1,
              sentAt.isFinite,
              expiresAt.isFinite,
              expiresAt > sentAt,
              expiresAt - sentAt <= watchMirrorMaxTTLMs,
              ["station", "rest", "review", "ended"].contains(mode),
              done >= 0,
              done <= 16,
              total >= 1,
              total <= 16,
              done <= total,
              station.count <= 120,
              restEndsAt == nil || restEndsAt!.isFinite
        else { return false }
        return true
    }
}

/// Server fence returned with every projection read. The phone forwards a
/// generation-fenced clear to the Watch when no active snapshot exists.
struct WatchMirrorFence: Codable, Equatable, Sendable {
    let generation: Int
    let mirrorId: String?
    let sessionId: String?
    let epoch: Int?
    let ownerGeneration: Int?
    let active: Bool
    let stoppedAt: Double?
    let expiresAt: Double?
    let reason: String?

    var isValid: Bool {
        guard generation >= 0 else { return false }
        if let mirrorId, mirrorId.count > 120 { return false }
        if let stoppedAt, !stoppedAt.isFinite { return false }
        if let expiresAt, !expiresAt.isFinite { return false }
        return true
    }
}

/// Full projection response decoded by the phone from the paired-device API.
struct WatchMirrorProjectionEnvelope: Codable, Equatable, Sendable {
    let snapshot: WatchMirrorSnapshot?
    let fence: WatchMirrorFence
    let serverNow: Double?
}

struct WatchMirrorMessage: Codable, Equatable, Sendable {
    /// "snapshot" or "clear".
    let kind: String
    let snapshot: WatchMirrorSnapshot?
    let generation: Int?
    let mirrorId: String?

    static func snapshot(_ value: WatchMirrorSnapshot) -> WatchMirrorMessage {
        WatchMirrorMessage(
            kind: "snapshot",
            snapshot: value,
            generation: value.generation,
            mirrorId: value.mirrorId
        )
    }

    static func clear(generation: Int, mirrorId: String) -> WatchMirrorMessage {
        WatchMirrorMessage(
            kind: "clear",
            snapshot: nil,
            generation: generation,
            mirrorId: mirrorId
        )
    }

    var isValid: Bool {
        if kind == "snapshot" {
            guard let snapshot else { return false }
            return snapshot.isValid && snapshot.generation == generation && snapshot.mirrorId == mirrorId
        }
        if kind == "clear" {
            guard let generation, generation >= 1,
                  let mirrorId, !mirrorId.isEmpty, mirrorId.count <= 120
            else { return false }
            return snapshot == nil
        }
        return false
    }
}

/// Persisted ordered receiver state (watch UserDefaults / phone tests).
struct WatchMirrorReceiverState: Codable, Equatable, Sendable {
    var generation: Int = 0
    var mirrorId: String? = nil
    var seq: Int = 0
    var clear: Bool = false
    var snapshot: WatchMirrorSnapshot? = nil
}

/// Applies one WatchConnectivity mirror message with generation-first ordering.
/// - a higher generation resets seq and tombstone;
/// - a matching clear is idempotent;
/// - a stale clear can never wipe a newer generation;
/// - a same-generation clear can never be revived by later data.
func applyWatchMirrorMessage(
    _ state: WatchMirrorReceiverState,
    message: WatchMirrorMessage?,
    nowMs: Double
) -> (accepted: Bool, state: WatchMirrorReceiverState) {
    guard let message, message.isValid else { return (false, state) }
    if message.kind == "snapshot" {
        guard let next = message.snapshot else { return (false, state) }
        if next.generation < state.generation { return (false, state) }
        guard next.expiresAt > nowMs, next.sentAt <= nowMs + watchMirrorClockSkewMs else {
            return (false, state)
        }
        if next.generation == state.generation {
            if let currentMirror = state.mirrorId, currentMirror != next.mirrorId {
                return (false, state)
            }
            if state.clear || next.seq <= state.seq { return (false, state) }
            var nextState = state
            nextState.mirrorId = next.mirrorId
            nextState.seq = next.seq
            nextState.snapshot = next
            return (true, nextState)
        }
        return (
            true,
            WatchMirrorReceiverState(
                generation: next.generation,
                mirrorId: next.mirrorId,
                seq: next.seq,
                clear: false,
                snapshot: next
            )
        )
    }
    if message.kind == "clear" {
        guard let generation = message.generation, let mirrorId = message.mirrorId else {
            return (false, state)
        }
        if generation < state.generation { return (false, state) }
        if generation == state.generation {
            if let currentMirror = state.mirrorId, currentMirror != mirrorId {
                return (false, state)
            }
            if state.clear { return (true, state) }
            return (
                true,
                WatchMirrorReceiverState(
                    generation: state.generation,
                    mirrorId: mirrorId,
                    seq: 0,
                    clear: true,
                    snapshot: nil
                )
            )
        }
        return (
            true,
            WatchMirrorReceiverState(
                generation: generation,
                mirrorId: mirrorId,
                seq: 0,
                clear: true,
                snapshot: nil
            )
        )
    }
    return (false, state)
}

struct WatchMirrorDisplayState: Equatable {
    enum Kind: String { case idle, stale, station, rest, review }
    let kind: Kind
    let remainingMs: Double?
}

func watchMirrorState(_ snapshot: WatchMirrorSnapshot?, nowMs: Double) -> WatchMirrorDisplayState {
    guard let snapshot, snapshot.mode != "ended" else {
        return WatchMirrorDisplayState(kind: .idle, remainingMs: nil)
    }
    if snapshot.expiresAt <= nowMs {
        return WatchMirrorDisplayState(kind: .stale, remainingMs: nil)
    }
    if snapshot.mode == "rest" {
        let deadline = snapshot.restEndsAt ?? nowMs
        return WatchMirrorDisplayState(
            kind: .rest,
            remainingMs: max(0, deadline - nowMs)
        )
    }
    if snapshot.mode == "review" {
        return WatchMirrorDisplayState(kind: .review, remainingMs: nil)
    }
    return WatchMirrorDisplayState(kind: .station, remainingMs: nil)
}

/// Compatibility helper for live snapshot comparisons: newer generation wins,
/// then strictly newer seq within the same generation. No tombstone is tracked
/// here; receivers use `applyWatchMirrorMessage` with persisted state.
func acceptWatchMirror(
    current: WatchMirrorSnapshot?,
    next: WatchMirrorSnapshot?,
    nowMs: Double,
    minimumGeneration: Int = 0
) -> WatchMirrorSnapshot? {
    guard let next, next.isValid,
          next.generation >= minimumGeneration,
          next.expiresAt > nowMs,
          next.sentAt <= nowMs + watchMirrorClockSkewMs
    else { return current }
    guard let current else { return next }
    if next.generation < current.generation { return current }
    if next.generation > current.generation { return next }
    if next.mirrorId != current.mirrorId { return current }
    if current.seq >= next.seq { return current }
    return next
}

func encodeWatchMirror(_ snapshot: WatchMirrorSnapshot) -> Data? {
    try? JSONEncoder().encode(snapshot)
}

func decodeWatchMirror(_ data: Data) -> WatchMirrorSnapshot? {
    guard let snapshot = try? JSONDecoder().decode(WatchMirrorSnapshot.self, from: data),
          snapshot.isValid
    else { return nil }
    return snapshot
}

func encodeWatchMirrorMessage(_ message: WatchMirrorMessage) -> Data? {
    guard message.isValid else { return nil }
    return try? JSONEncoder().encode(message)
}

func decodeWatchMirrorMessage(_ data: Data) -> WatchMirrorMessage? {
    guard let message = try? JSONDecoder().decode(WatchMirrorMessage.self, from: data),
          message.isValid
    else { return nil }
    return message
}

func encodeWatchMirrorReceiverState(_ state: WatchMirrorReceiverState) -> Data? {
    try? JSONEncoder().encode(state)
}

func decodeWatchMirrorReceiverState(_ data: Data) -> WatchMirrorReceiverState? {
    guard let state = try? JSONDecoder().decode(WatchMirrorReceiverState.self, from: data),
          state.generation >= 0, state.seq >= 0
    else { return nil }
    if let snapshot = state.snapshot, !snapshot.isValid { return nil }
    return state
}
