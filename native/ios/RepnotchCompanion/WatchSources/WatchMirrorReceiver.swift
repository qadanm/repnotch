// watchOS-side receiver: accepts only valid, generation-fenced, strictly
// newer snapshots/clears and persists the ordered receiver state (including
// clear tombstones) across app restarts. No bearer token, no logging action.
import Foundation
import WatchConnectivity
import SwiftUI

@MainActor
final class WatchMirrorReceiver: NSObject, ObservableObject {
    @Published var snapshot: WatchMirrorSnapshot?
    @Published var stopped = false
    @Published var statusText = "Not mirroring"
    @Published var refreshing = false

    private var state = WatchMirrorReceiverState()
    private var session: WCSession?
    private let stateKey = "repnotch.watchMirror.receiverState.v1"

    override init() {
        super.init()
        if let data = UserDefaults.standard.data(forKey: stateKey),
           let restored = decodeWatchMirrorReceiverState(data) {
            state = restored
            snapshot = restored.snapshot
            stopped = restored.clear
            statusText = restored.clear ? "Not mirroring" : (restored.snapshot == nil ? "Not mirroring" : "Mirroring")
        }
    }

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

    private func persist() {
        if let data = encodeWatchMirrorReceiverState(state) {
            UserDefaults.standard.set(data, forKey: stateKey)
        }
    }

    private func receive(_ payload: Any?) {
        guard let data = payload as? Data,
              let message = decodeWatchMirrorMessage(data)
        else { return }
        let nowMs = Date().timeIntervalSince1970 * 1000
        let result = applyWatchMirrorMessage(state, message: message, nowMs: nowMs)
        guard result.accepted else { return }
        state = result.state
        snapshot = state.snapshot
        stopped = state.clear
        persist()
        if message.kind == "clear" {
            statusText = "Not mirroring"
        } else if state.snapshot?.mode == "ended" {
            statusText = "Session ended"
        } else {
            statusText = "Mirroring"
        }
    }

    /// Bounded user-initiated refresh: asks the phone to fetch one fresh
    /// authorized projection. Never retries automatically; success is shown
    /// only after the phone reply confirms a fresh envelope was retrieved.
    func refresh() {
        guard !refreshing else { return }
        guard let session, session.isReachable else {
            statusText = "Open Repnotch on your phone to refresh."
            return
        }
        refreshing = true
        statusText = "Checking with iPhone…"
        session.sendMessage(
            ["command": "refresh"],
            replyHandler: { [weak self] reply in
                Task { @MainActor in
                    guard let self else { return }
                    self.refreshing = false
                    let ok = (reply["ok"] as? Bool) == true
                    if ok {
                        if self.state.snapshot == nil || self.state.clear {
                            self.statusText = self.state.clear ? "Not mirroring" : "Not mirroring"
                        } else {
                            self.statusText = "Checked with iPhone"
                        }
                    } else {
                        self.statusText = "Could not refresh. Open Repnotch on your phone."
                    }
                }
            },
            errorHandler: { [weak self] _ in
                Task { @MainActor in
                    guard let self else { return }
                    self.refreshing = false
                    self.statusText = "Open Repnotch on your phone to refresh."
                }
            }
        )
    }

    /// Explicit local stop: persists a clear tombstone for the current
    /// generation so a delayed server message of the same lease cannot revive
    /// it, then asks the reachable phone to stop the server lease. The phone
    /// never exposes a logging control on the Watch.
    func stopMirroring() {
        if let current = state.snapshot ?? snapshot {
            let result = applyWatchMirrorMessage(
                state,
                message: .clear(generation: current.generation, mirrorId: current.mirrorId),
                nowMs: Date().timeIntervalSince1970 * 1000
            )
            if result.accepted {
                state = result.state
                snapshot = state.snapshot
                stopped = state.clear
                persist()
            }
        }
        statusText = "Stopped on Watch"
        guard let session, session.isReachable else {
            statusText = "Stopped on Watch. Open iPhone to stop mirroring."
            return
        }
        session.sendMessage(
            ["command": "stopMirroring"],
            replyHandler: nil,
            errorHandler: { [weak self] _ in
                Task { @MainActor in
                    self?.statusText = "Stopped on Watch. Open iPhone to stop mirroring."
                }
            }
        )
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
            self.receive(applicationContext["mirror"])
        }
    }

    nonisolated func session(
        _ session: WCSession,
        didReceiveMessage message: [String: Any]
    ) {
        Task { @MainActor in
            self.receive(message["mirror"])
        }
    }
}
#endif
