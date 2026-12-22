import SwiftUI

struct MoreView: View {
    @EnvironmentObject private var model: CompanionModel

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Optional native companion")
                            .font(.headline)
                        Text("Repnotch Companion is an independent, experimental iOS helper for importing walking workouts and optional body mass from Apple Health into your self-hosted Repnotch log. The web app works fully without it, and the existing Apple Health export file import remains available.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        Text("No analytics, ads, tracking, paid service or App Store build. No HealthKit write access. No background Health reads. No watchOS writer is included in this experimental source.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    .companionCard()

                    VStack(alignment: .leading, spacing: 8) {
                        Text("This device")
                            .font(.headline)
                        if let config = model.config {
                            Text("Host: \(config.host)")
                                .font(.footnote.monospaced())
                                .textSelection(.enabled)
                            Text("Source ID: \(config.sourceId.uuidString.lowercased())")
                                .font(.footnote.monospaced())
                                .textSelection(.enabled)
                            Text("Device: \(config.deviceName) · token …\(config.tokenLast4)")
                                .font(.footnote)
                            Text("Scopes: \(model.hasToken ? "health:import, health:receipt:read" : "token missing")")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        } else {
                            Text("Not paired. Use the Connection tab to pair over verified HTTPS (or localhost in development).")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        Text("Queued events on this device: \(model.queue.count)")
                            .font(.footnote)
                    }
                    .companionCard()

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Privacy and data")
                            .font(.headline)
                        Text("• The device token is stored in Keychain (when unlocked, this device only) and is never logged or included in Repnotch backups.\n• The local queue and HealthKit anchors live in one app-private, file-protected JSON file excluded from device backups.\n• Only events you explicitly preview and confirm leave the phone, and only to the host you paired over HTTPS with no redirects or cookies.\n• Disconnect revokes the token on the host when online and clears the local queue, anchors and preview. Server records stay in your history.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Text("Review-required receipts (overlapping walk, missing distance, existing body-mass day, or a deletion reported by Apple Health) never merge, overwrite or delete records automatically.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                    .companionCard()
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("More")
        }
    }
}
