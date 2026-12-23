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
                .onChange(of: model.credential?.binding) { _, _ in
                    // Pairing/disconnect changes authority: fence in-flight
                    // mirror polls and clear the Watch's current generation.
                    watchBridge.resetForCredentialChange()
                }
                .onOpenURL { url in
                    // A pairing link scanned outside the in-app scanner (for
                    // example with the system Camera) never exchanges a code or
                    // requests Health permission automatically. It only opens a
                    // candidate-host confirmation sheet; the host is normalized
                    // and HTTPS-enforced there, and loopback HTTP stays DEBUG-only.
                    guard let link = PairingLink.parse(url.absoluteString) else { return }
                    model.pendingPairingLink = link
                }
        }
    }
}

struct RootView: View {
    @EnvironmentObject private var model: CompanionModel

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
        .sheet(item: $model.pendingPairingLink) { link in
            PairingLinkConfirmationView(link: link)
                .environmentObject(model)
        }
    }
}

/// Deep links and externally scanned QR content land here first. Nothing is
/// exchanged, uploaded or requested from HealthKit until the owner confirms the
/// candidate host and account intent; device naming defaults to a generic label.
struct PairingLinkConfirmationView: View {
    let link: PairingLink
    @EnvironmentObject private var model: CompanionModel
    @Environment(\.dismiss) private var dismiss
    @State private var deviceName = "iPhone companion"
    @State private var bodyMassOptIn = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Label("Confirm pairing host", systemImage: "link.badge.plus")
                            .font(.headline)
                        Text(link.host.absoluteString)
                            .font(.subheadline.monospaced())
                            .textSelection(.enabled)
                            .accessibilityIdentifier("deep-link-candidate-host")
                        Text("This link contains a one-time pairing challenge. Only continue if this is your own self-hosted Repnotch host. After exchange the app verifies the returned server instance, account binding and device registration before trusting the credential. Health access is requested separately on the Health import tab.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    .companionCard()

                    if model.hasCredential {
                        Text("Pairing this link will replace the active credential in this app. Existing inactive local partitions stay preserved and are never attached to another host or account automatically.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .companionCard()
                    }

                    VStack(alignment: .leading, spacing: 12) {
                        Text("Device label")
                            .font(.headline)
                        TextField("iPhone companion", text: $deviceName)
                            .padding(12)
                            .background(Color(.tertiarySystemGroupedBackground))
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                            .accessibilityIdentifier("deep-link-device-name")
                        Text("Defaults to a generic label instead of your personal device name.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        Toggle(isOn: $bodyMassOptIn) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Also allow optional body-mass import")
                                Text("Off by default. Read-only; requested separately after pairing.")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Button {
                            Task {
                                await model.pair(
                                    link: link,
                                    deviceName: deviceName,
                                    bodyMassOptIn: bodyMassOptIn
                                )
                                if model.credential != nil {
                                    dismiss()
                                }
                            }
                        } label: {
                            if model.busy {
                                ProgressView().frame(maxWidth: .infinity, minHeight: 48)
                            } else {
                                Text("Verify host & pair").frame(maxWidth: .infinity, minHeight: 48)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(model.busy)
                        .accessibilityIdentifier("deep-link-confirm-pair")
                    }
                    .companionCard()
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Pairing request")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        model.pendingPairingLink = nil
                        dismiss()
                    }
                    .disabled(model.busy)
                }
            }
        }
    }
}
