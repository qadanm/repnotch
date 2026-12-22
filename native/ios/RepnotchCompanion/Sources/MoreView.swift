import SwiftUI

struct MoreView: View {
    @EnvironmentObject private var model: CompanionModel
    @EnvironmentObject private var watchBridge: WatchMirrorBridge
    @State private var exportURL: URL?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Optional native companion")
                            .font(.headline)
                        Text("Repnotch Companion is an independent, experimental iOS helper for importing walking workouts and optional body mass from Apple Health into your self-hosted Repnotch log over protocol v2. The web app works fully without it, and the existing Apple Health export file import remains available.")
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
                        if let credential = model.credential {
                            Text("Host: \(credential.binding.origin)")
                                .font(.footnote.monospaced())
                                .textSelection(.enabled)
                            Text("Account: \(model.accountLabel) · instance \(credential.binding.instanceId.prefix(14))…")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            Text("Device: \(credential.deviceName) · epoch \(credential.binding.epoch) · token …\(credential.tokenLast4)")
                                .font(.footnote)
                            Text("Scopes: health:import, health:receipt:read")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            Text(model.connectionStatusText)
                                .font(.footnote)
                                .foregroundStyle(model.connectionState == .connected ? Color.secondary : Color.red)
                        } else {
                            Text("Not paired. Use the Connection tab to pair over verified HTTPS (or localhost in development).")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        Text("Queued events on this device: \(model.queue.count)")
                            .font(.footnote)
                        Text(model.storageStatusText)
                            .font(.footnote)
                            .foregroundStyle(model.storageBlocked ? Color.red : Color.secondary)
                        if exportURL != nil {
                            Text("Private raw export is ready to share from Connection.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        if let summary = model.inactiveSummary, model.credential == nil {
                            Text("Inactive local queue: \(model.queue.count) event(s) · \(summary)")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            Text("Inactive data stays bound to its original verified origin/account and is never uploaded to another pairing. Clear it explicitly from Connection; prepare a private export first if recovery may matter.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Button("Prepare raw local export") {
                            exportURL = model.exportCurrentPartition()
                        }
                        .buttonStyle(.bordered)
                        .disabled(!model.canExportLocalData)
                        if let exportURL {
                            ShareLink(item: exportURL) {
                                Label("Share private export", systemImage: "square.and.arrow.up")
                                    .frame(maxWidth: .infinity, minHeight: 44)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    .companionCard()

                    if model.legacyInspection != .absent || !model.quarantinedFiles.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Legacy data quarantine")
                                .font(.headline)
                            Text("Older v1 data has no verified binding and is never auto-attached. Quarantine it, share/export privately, then rescan after pairing.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            if model.legacyInspection != .absent {
                                Button("Quarantine legacy data (do not upload)") {
                                    model.quarantineLegacyData()
                                }
                                .buttonStyle(.bordered)
                            }
                            ForEach(model.quarantinedFiles, id: \.self) { url in
                                HStack {
                                    ShareLink(item: url) {
                                        Label(url.lastPathComponent, systemImage: "square.and.arrow.up")
                                            .lineLimit(1)
                                    }
                                    Spacer()
                                    Button("Remove", role: .destructive) {
                                        model.removeQuarantinedFile(url)
                                    }
                                }
                                .font(.footnote)
                            }
                        }
                        .companionCard()
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Watch mirror bridge")
                            .font(.headline)
                        Text(watchBridge.statusText)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Text(watchBridge.watchPaired
                             ? (watchBridge.watchAppInstalled ? "Watch paired and app installed" : "Watch paired, app not installed")
                             : "No paired Watch detected")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        if let snapshot = watchBridge.activeSnapshot {
                            let nowMs = Date().timeIntervalSince1970 * 1000
                            let expired = snapshot.expiresAt <= nowMs
                            Text(expired
                                 ? "Expired projection: \(snapshot.station) · \(snapshot.done)/\(snapshot.total) — open Repnotch on your phone"
                                 : "Active projection: \(snapshot.station) · \(snapshot.done)/\(snapshot.total)")
                                .font(.footnote.monospacedDigit())
                            Text("Lease generation \(snapshot.generation) · seq \(snapshot.seq) · last updated \(Date(timeIntervalSince1970: snapshot.sentAt / 1000).formatted(date: .omitted, time: .shortened))")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        } else if let fence = watchBridge.lastKnownFence, fence.generation >= 1 {
                            Text("Lease generation \(fence.generation) · \(fence.reason ?? (fence.active ? "active" : "inactive"))")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        if watchBridge.activeSnapshot != nil || (watchBridge.lastKnownFence?.active ?? false) {
                            Button("Stop mirroring", role: .destructive) {
                                Task { await watchBridge.stopMirroring() }
                            }
                            .buttonStyle(.bordered)
                        }
                        Text("Read-only mirror of the active web opt-in session. The Watch never holds the bearer token and has no logging button. Foreground polling only; no background or always-live guarantee. A stopped or expired lease requires an explicit new start on the phone; the Watch keeps a generation-fenced clear tombstone across restarts.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    .companionCard()

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Privacy and data")
                            .font(.headline)
                        Text("• The credential (token plus origin, server instance, account binding, device ID and epoch) is stored in Keychain (when unlocked, this device only) and never logged or included in Repnotch backups.\n• Each verified binding has its own checksummed, file-protected manifest excluded from device backups. A corrupt or unsupported file is never treated as empty and blocks scanning/upload until exported or repaired.\n• Only events you explicitly preview and confirm leave the phone, with no redirects or cookies.\n• Disconnect revokes the token on the host when online and keeps this device's queue, preview and Health anchors inactive in their original verified partition. Nothing is cleared or uploaded automatically; use the separate Clear action (with item count and confirmation) or prepare a raw export first. Records already imported stay in your Repnotch history.\n• Imported review items are resolved by the signed-in owner in Repnotch → Settings → Imports to review; nothing merges or deletes automatically.")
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
