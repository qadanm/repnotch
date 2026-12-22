// watchOS-side receiver: accepts only valid, unexpired, strictly newer
// snapshots for the opted session/epoch. No bearer token, no logging action.
import Foundation
import WatchConnectivity
import SwiftUI

@MainActor
final class WatchMirrorReceiver: NSObject, ObservableObject {
    @Published var snapshot: WatchMirrorSnapshot?
    @Published var stopped = false
    @Published var statusText = "Not mirroring"

    private var session: WCSession?

    func activate() {
        guard WCSession.isSupported() else {
            statusText = "WatchConnectivity unavailable"
            return
        }
        if session == nil {
            let defaultSession = WCSession.default
            defaultSession.delegate = self
            defaultSession.activate()
            session = defaultSession
        }
    }

    private func receive(_ payload: Any?) {
        guard let data = payload as? Data, let next = decodeWatchMirror(data) else {
            return
        }
        let nowMs = Date().timeIntervalSince1970 * 1000
        if let current = snapshot {
            let accepted = acceptWatchMirror(
                current: current,
                next: next,
                sessionId: current.sessionId,
                epoch: current.epoch,
                nowMs: nowMs
            )
            guard accepted != current || (accepted == next && next != current) else { return }
            snapshot = accepted
        } else {
            // New explicit web opt-in starts a fresh session; require unexpired
            // valid snapshot with a positive sequence.
            guard next.seq >= 0, next.expiresAt > nowMs, next.sentAt <= nowMs + 30_000 else { return }
            snapshot = next
        }
        stopped = false
        statusText = next.mode == "ended" ? "Session ended" : "Mirroring"
    }

    private func clear() {
        snapshot = nil
        stopped = true
        statusText = "Not mirroring"
    }

    func stopMirroring() {
        clear()
        guard let session, session.isReachable else { return }
        session.sendMessage(["command": "stopMirroring"], replyHandler: nil, errorHandler: nil)
    }
}

#if os(watchOS)
extension WatchMirrorReceiver: WCSessionDelegate {
    nonisolated func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        Task { @MainActor in
            if activationState == .activated, !session.receivedApplicationContext.isEmpty {
                self.receive(session.receivedApplicationContext["mirror"])
            }
        }
    }

    nonisolated func session(
        _ session: WCSession,
        didReceiveApplicationContext applicationContext: [String: Any]
    ) {
        Task { @MainActor in
            if applicationContext["cleared"] != nil {
                self.clear()
            } else {
                self.receive(applicationContext["mirror"])
            }
        }
    }

    nonisolated func session(
        _ session: WCSession,
        didReceiveMessage message: [String: Any]
    ) {
        Task { @MainActor in
            if message["cleared"] != nil {
                self.clear()
            } else {
                self.receive(message["mirror"])
            }
        }
    }
}
#endif
