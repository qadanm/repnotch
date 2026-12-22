import SwiftUI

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
