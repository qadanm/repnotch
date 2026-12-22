import SwiftUI

@main
struct RepnotchCompanionApp: App {
    @StateObject private var model = CompanionModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .task { model.load() }
                .onChange(of: scenePhase) { _, phase in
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
