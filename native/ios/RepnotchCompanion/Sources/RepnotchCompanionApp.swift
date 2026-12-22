import SwiftUI
import UIKit

@main
struct RepnotchCompanionApp: App {
    @StateObject private var model = CompanionModel()
    @StateObject private var watchBridge = WatchMirrorBridge()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .environmentObject(watchBridge)
                .task {
                    model.load()
                    watchBridge.configure(
                        credentialProvider: { model.credential },
                        canPoll: { model.connectionState == .connected }
                    )
                    watchBridge.activate()
                    #if DEBUG
                    // Debug-build automation hook used by the repository's
                    // live simulator verification/capture. It feeds the same
                    // repnotch://pair link through the normal pairing path.
                    if let link = ProcessInfo.processInfo.environment["REPNOTCH_DEBUG_PAIR_LINK"],
                       !link.isEmpty,
                       model.credential == nil {
                        await model.pair(
                            hostInput: "",
                            linkOrCodeInput: link,
                            deviceName: "Simulator synthetic",
                            bodyMassOptIn: false
                        )
                    }
                    #endif
                    await model.verifyConnectionIfNeeded()
                    watchBridge.setForeground(scenePhase == .active)
                }
                .onChange(of: scenePhase) { _, phase in
                    watchBridge.setForeground(phase == .active)
                    if phase == .active {
                        // Only already-confirmed events are flushed; HealthKit is
                        // never read in the background.
                        Task { await model.flushConfirmedQueueOnForeground() }
                    }
                }
                .onOpenURL { url in
                    // A pairing link scanned outside the in-app scanner (for
                    // example with the system Camera) opens this companion and
                    // exchanges the same one-time challenge. The host is still
                    // normalized/verified and loopback HTTP stays DEBUG-only.
                    guard let link = PairingLink.parse(url.absoluteString) else { return }
                    Task {
                        await model.pair(
                            hostInput: link.host.absoluteString,
                            linkOrCodeInput: url.absoluteString,
                            deviceName: UIDevice.current.name,
                            bodyMassOptIn: false
                        )
                    }
                }
        }
    }
}

struct RootView: View {
    var body: some View {
        TabView {
            ConnectionView()
                .tabItem { Label("Connection", systemImage: "link") }
            HealthImportView()
                .tabItem { Label("Health import", systemImage: "heart.text.square") }
            MoreView()
                .tabItem { Label("More", systemImage: "ellipsis.circle") }
        }
        .tint(Color(red: 0.08, green: 0.09, blue: 0.086))
    }
}
