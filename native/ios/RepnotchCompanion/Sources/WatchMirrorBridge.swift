// Foreground-only phone-side bridge: polls the sparse server projection for
// the active web opt-in session and forwards it to the paired Watch through
// WCSession.updateApplicationContext (latest state) plus a reachable message
// when possible. The Watch never receives the bearer token and cannot send
// workout mutations. If context delivery is delayed or the phone is locked,
// the Watch's expiresAt makes it show a stale/open-on-iPhone state.
import Foundation
import WatchConnectivity
import Combine

@MainActor
final class WatchMirrorBridge: NSObject, ObservableObject {
    @Published var watchPaired = false
    @Published var watchAppInstalled = false
    @Published var watchReachable = false
    @Published var activeSnapshot: WatchMirrorSnapshot?
    @Published var lastForwardedAt: Date?
    @Published var statusText = "Watch bridge inactive"
    @Published var errorText: String?

    private var session: WCSession?
    private var timer: Timer?
    private var polling = false
    private var credentialProvider: (() -> StoredCredential?)?
    private var canPollProvider: (() -> Bool)?
    private let client = CompanionClient()

    func configure(
        credentialProvider: @escaping () -> StoredCredential?,
        canPoll: @escaping () -> Bool
    ) {
        self.credentialProvider = credentialProvider
        self.canPollProvider = canPoll
    }

    func activate() {
        guard WCSession.isSupported() else {
            statusText = "WatchConnectivity is not supported on this device"
            return
        }
        if session == nil {
            let defaultSession = WCSession.default
            defaultSession.delegate = self
            defaultSession.activate()
            session = defaultSession
        }
        refreshReachability()
    }

    func setForeground(_ foreground: Bool) {
        if foreground {
            startPolling()
        } else {
            timer?.invalidate()
            timer = nil
        }
    }

    private func startPolling() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 10, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.pollOnce() }
        }
        Task { @MainActor in await pollOnce() }
    }

    private func refreshReachability() {
        guard let session else { return }
        watchPaired = session.isPaired
        watchAppInstalled = session.isWatchAppInstalled
        watchReachable = session.isReachable
    }

    /// Accept only a valid snapshot for this binding’s server session/epoch.
    /// A new session is accepted only when no session is active (the web
    /// opt-in starts fresh); an older/foreign session never overwrites one.
    private func acceptFromServer(_ snapshot: WatchMirrorSnapshot) -> WatchMirrorSnapshot? {
        let nowMs = Date().timeIntervalSince1970 * 1000
        guard snapshot.isValid, snapshot.expiresAt > nowMs else { return nil }
        if let current = activeSnapshot, current.sessionId == snapshot.sessionId {
            return acceptWatchMirror(
                current: current,
                next: snapshot,
                sessionId: current.sessionId,
                epoch: current.epoch,
                nowMs: nowMs
            )
        }
        // A fresh server projection starts with seq >= 1 and no current active
        // mirror (previous session cleared/expired). A delayed stale session
        // cannot replace an already-active one.
        if activeSnapshot == nil || snapshot.mode == "ended" {
            return snapshot
        }
        return nil
    }

    private func forwardToWatch(_ snapshot: WatchMirrorSnapshot?) {
        guard let session, session.activationState == .activated else {
            statusText = "Watch session not activated"
            return
        }
        refreshReachability()
        guard session.isPaired, session.isWatchAppInstalled else {
            statusText = "No paired Watch app installed"
            return
        }
        let context: [String: Any]
        if let snapshot, let data = encodeWatchMirror(snapshot) {
            context = ["mirror": data]
        } else {
            context = ["cleared": true]
        }
        do {
            try session.updateApplicationContext(context)
            if session.isReachable {
                session.sendMessage(context, replyHandler: nil, errorHandler: { _ in })
            }
            lastForwardedAt = Date()
            statusText = snapshot == nil ? "Watch mirror cleared" : "Forwarded \(snapshot!.station) · \(snapshot!.done)/\(snapshot!.total) to Watch"
            errorText = nil
        } catch {
            errorText = "Could not update Watch context: \(error.localizedDescription)"
        }
    }

    func pollOnce() async {
        guard !polling,
              let credential = credentialProvider?(),
              canPollProvider?() == true
        else { return }
        polling = true
        defer { polling = false }
        do {
            let projection = try await client.watchProjection(credential: credential)
            let nowMs = Date().timeIntervalSince1970 * 1000
            guard let snapshot = projection, snapshot.isValid else {
                if activeSnapshot != nil {
                    activeSnapshot = nil
                    forwardToWatch(nil)
                } else {
                    statusText = "No mirroring session active"
                }
                return
            }
            if let accepted = acceptFromServer(snapshot) {
                if accepted != activeSnapshot {
                    activeSnapshot = accepted
                    forwardToWatch(accepted)
                } else if snapshot.expiresAt > nowMs,
                          let forwarded = lastForwardedAt,
                          Date().timeIntervalSince(forwarded) > 8 {
                    // Keep the latest context on the Watch even if seq is
                    // unchanged but the server renewed its TTL.
                    forwardToWatch(accepted)
                }
            } else if activeSnapshot != nil,
                      let current = activeSnapshot,
                      current.expiresAt <= nowMs {
                // Leave the snapshot in place so the Watch shows stale; do not
                // invent a new session or clear automatically.
                statusText = "Mirror snapshot expired"
            }
        } catch {
            statusText = "Watch projection unavailable"
        }
    }

    /// Explicit phone-side stop (also triggered by Watch "Stop mirroring"):
    /// clears the server projection for this device and resets Watch context.
    func stopMirroring() async {
        activeSnapshot = nil
        forwardToWatch(nil)
        if let credential = credentialProvider?() {
            _ = try? await client.clearWatchProjection(credential: credential)
        }
        statusText = "Mirroring stopped"
    }
}

#if os(iOS)
extension WatchMirrorBridge: WCSessionDelegate {
    nonisolated func session(
        _ session: WCSession,
        activationDidCompleteWith activationState: WCSessionActivationState,
        error: Error?
    ) {
        Task { @MainActor in
            self.refreshReachability()
            self.statusText = activationState == .activated ? "Watch bridge active" : "Watch bridge activation failed"
        }
    }

    nonisolated func sessionDidBecomeInactive(_ session: WCSession) {}

    nonisolated func sessionDidDeactivate(_ session: WCSession) {
        session.activate()
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in self.refreshReachability() }
    }

    nonisolated func session(
        _ session: WCSession,
        didReceiveMessage message: [String: Any],
        replyHandler: @escaping ([String: Any]) -> Void
    ) {
        if let command = message["command"] as? String, command == "stopMirroring" {
            Task { @MainActor in
                await self.stopMirroring()
                replyHandler(["ok": true])
            }
        } else {
            replyHandler(["ok": false])
        }
    }
}
#endif
