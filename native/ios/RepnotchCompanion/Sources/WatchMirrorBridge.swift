// Foreground-only phone-side bridge: polls the sparse server projection for
// the active web opt-in session and forwards generation-fenced snapshots or
// clears to the paired Watch through WCSession.updateApplicationContext (latest
// state) plus a reachable message when possible. The Watch never receives the
// bearer token and cannot send workout mutations. If context delivery is
// delayed, the phone is locked or the web heartbeat stops, the Watch's
// expiresAt makes it show “Open Repnotch on your phone” with the last update
// time. A fresh lease requires an explicit new server-allocated generation.
import Foundation
import WatchConnectivity
import Combine

@MainActor
final class WatchMirrorBridge: NSObject, ObservableObject {
    @Published var watchPaired = false
    @Published var watchAppInstalled = false
    @Published var watchReachable = false
    @Published var activeSnapshot: WatchMirrorSnapshot?
    @Published var lastKnownFence: WatchMirrorFence?
    @Published var lastForwardedAt: Date?
    @Published var statusText = "Not mirroring"
    @Published var errorText: String?

    private var session: WCSession?
    private var timer: Timer?
    private var polling = false
    private var credentialProvider: (() -> StoredCredential?)?
    private var canPollProvider: (() -> Bool)?
    private let client = CompanionClient()
    private var bridgeEpoch = 0
    private var observedGeneration = 0
    private var lastForwardedSignature: String?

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

    /// Called by the app when pairing/disconnect changes the credential. Fences
    /// in-flight poll responses and sends a best-effort clear for the old
    /// generation using the last known snapshot/fence.
    func resetForCredentialChange() {
        bridgeEpoch += 1
        let priorSnapshot = activeSnapshot
        let priorFence = lastKnownFence
        activeSnapshot = nil
        lastKnownFence = nil
        errorText = nil
        statusText = "Not mirroring"
        observedGeneration = 0
        lastForwardedSignature = nil
        lastForwardedAt = nil
        if let prior = priorSnapshot {
            forward(message: .clear(generation: prior.generation, mirrorId: prior.mirrorId))
        } else if let fence = priorFence,
                  fence.generation >= 1,
                  let mirrorId = fence.mirrorId {
            forward(message: .clear(generation: fence.generation, mirrorId: mirrorId))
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

    private func forward(message: WatchMirrorMessage) {
        guard message.isValid, let data = encodeWatchMirrorMessage(message) else { return }
        let signature: String
        switch message.kind {
        case "snapshot":
            signature = "snapshot:\(message.generation ?? 0):\(message.mirrorId ?? ""):\(message.snapshot?.seq ?? 0)"
        default:
            signature = "clear:\(message.generation ?? 0):\(message.mirrorId ?? "")"
        }
        if signature == lastForwardedSignature { return }
        guard let session, session.activationState == .activated else {
            statusText = "Watch session not activated"
            return
        }
        refreshReachability()
        guard session.isPaired, session.isWatchAppInstalled else {
            statusText = "No paired Watch app installed"
            return
        }
        let context: [String: Any] = ["mirror": data]
        do {
            try session.updateApplicationContext(context)
            if session.isReachable {
                session.sendMessage(context, replyHandler: nil, errorHandler: { _ in })
            }
            lastForwardedSignature = signature
            lastForwardedAt = Date()
            errorText = nil
            if let snapshot = message.snapshot {
                statusText = "Watch updated · \(snapshot.station) · \(snapshot.done)/\(snapshot.total)"
            } else {
                statusText = "Watch mirror cleared"
            }
        } catch {
            errorText = "Could not update Watch context: \(error.localizedDescription)"
        }
    }

    /// Fetch one authorized projection. Returns true only after a fresh
    /// projection envelope was retrieved and passed the local generation/
    /// credential gates. Used by foreground polling and explicit Watch Refresh.
    @discardableResult
    func pollOnce(force: Bool = false) async -> Bool {
        guard !polling,
              let credential = credentialProvider?(),
              canPollProvider?() == true
        else { return false }
        let epoch = bridgeEpoch
        let binding = credential.binding
        polling = true
        defer { polling = false }
        do {
            let projection = try await client.watchProjection(credential: credential)
            // Generation/credential gate after the awaited network response.
            guard epoch == bridgeEpoch,
                  let current = credentialProvider?(),
                  current.binding == binding,
                  canPollProvider?() == true
            else { return false }
            let fence = projection.fence
            guard fence.isValid else { return false }
            // Ignore a delayed response from an older generation.
            if fence.generation < observedGeneration { return false }
            if fence.generation > observedGeneration { observedGeneration = fence.generation }
            lastKnownFence = fence
            if let snapshot = projection.snapshot,
               snapshot.isValid,
               fence.active,
               snapshot.generation == fence.generation {
                activeSnapshot = snapshot
                forward(message: .snapshot(snapshot))
                return true
            }
            // No active snapshot: forward a generation-fenced clear when a
            // lease generation exists. This preserves the Watch tombstone and
            // ensures a delayed old snapshot cannot revive a stopped lease.
            activeSnapshot = nil
            if fence.generation >= 1, let mirrorId = fence.mirrorId {
                forward(message: .clear(generation: fence.generation, mirrorId: mirrorId))
                if fence.reason == "expired" {
                    statusText = "Mirror expired · open Repnotch on your phone to resume"
                } else if fence.reason == "stopped" {
                    statusText = "Mirroring stopped"
                } else if fence.reason == "fenced" {
                    statusText = "Mirror lease was replaced or revoked"
                }
            } else if statusText != "Mirroring stopped" && !force {
                statusText = "Not mirroring"
            }
            return true
        } catch {
            guard epoch == bridgeEpoch else { return false }
            statusText = "Watch projection unavailable"
            errorText = "Open Repnotch on your phone and check the paired connection."
            return false
        }
    }

    /// Explicit phone-side stop (also triggered by Watch Stop mirroring):
    /// asks the host to persist the current lease tombstone, then forwards a
    /// generation-fenced clear to the Watch. If offline, still clears the
    /// Watch locally with the last known generation; the server TTL bounds the
    /// stale lease and a later server snapshot of that generation is rejected
    /// by the Watch tombstone.
    func stopMirroring() async {
        bridgeEpoch += 1
        let epoch = bridgeEpoch
        let priorSnapshot = activeSnapshot
        let priorFence = lastKnownFence
        activeSnapshot = nil
        statusText = "Stopping mirroring…"
        errorText = nil
        var clearedGeneration: Int?
        if let credential = credentialProvider?() {
            do {
                let envelope = try await client.clearWatchProjection(credential: credential)
                guard epoch == bridgeEpoch else { return }
                lastKnownFence = envelope.fence
                observedGeneration = max(observedGeneration, envelope.fence.generation)
                if envelope.fence.generation >= 1, let mirrorId = envelope.fence.mirrorId {
                    lastForwardedSignature = nil
                    forward(message: .clear(generation: envelope.fence.generation, mirrorId: mirrorId))
                    clearedGeneration = envelope.fence.generation
                }
            } catch {
                guard epoch == bridgeEpoch else { return }
                errorText = "Could not reach the host to revoke the mirror lease; it will expire automatically."
            }
        }
        if clearedGeneration == nil {
            if let snapshot = priorSnapshot {
                lastForwardedSignature = nil
                forward(message: .clear(generation: snapshot.generation, mirrorId: snapshot.mirrorId))
                clearedGeneration = snapshot.generation
            } else if let fence = priorFence, fence.generation >= 1, let mirrorId = fence.mirrorId {
                lastForwardedSignature = nil
                forward(message: .clear(generation: fence.generation, mirrorId: mirrorId))
                clearedGeneration = fence.generation
            }
        }
        if clearedGeneration != nil {
            statusText = "Mirroring stopped"
        } else {
            statusText = "Not mirroring"
        }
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
        } else if let command = message["command"] as? String, command == "refresh" {
            // Bounded user-initiated refresh: only report success after a fresh
            // authorized projection was actually retrieved.
            Task { @MainActor in
                let ok = await self.pollOnce(force: true)
                replyHandler(["ok": ok])
            }
        } else {
            replyHandler(["ok": false])
        }
    }
}
#endif
