// Executable shared contract for the optional read-only Watch mirror. Mirrors
// lib/machines-watch-mirror.mjs: sparse snapshot validation, monotonic
// session/epoch/seq acceptance, expiry and absolute rest timers. It has no
// ability to mutate a workout and carries no token/weight/reps/health data.
import Foundation

struct WatchMirrorSnapshot: Codable, Equatable, Sendable {
    let v: Int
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
              !sessionId.isEmpty,
              epoch > 0,
              seq >= 0,
              sentAt.isFinite,
              expiresAt.isFinite,
              expiresAt > sentAt,
              expiresAt - sentAt <= 120_000,
              ["station", "rest", "review", "ended"].contains(mode),
              done >= 0,
              total >= 1,
              total <= 16,
              done <= total,
              station.count <= 120,
              restEndsAt == nil || restEndsAt!.isFinite
        else { return false }
        return true
    }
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

/// Accepting a snapshot requires the opted session+epoch, an unexpired
/// snapshot, sane clock skew and a strictly newer sequence within the session.
func acceptWatchMirror(
    current: WatchMirrorSnapshot?,
    next: WatchMirrorSnapshot?,
    sessionId: String,
    epoch: Int,
    nowMs: Double
) -> WatchMirrorSnapshot? {
    guard let next, next.isValid,
          next.sessionId == sessionId,
          next.epoch == epoch,
          next.expiresAt > nowMs,
          next.sentAt <= nowMs + 30_000
    else { return current }
    if let current,
       current.sessionId == next.sessionId,
       current.epoch == next.epoch,
       current.seq >= next.seq {
        return current
    }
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
