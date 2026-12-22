import SwiftUI

extension View {
    func companionCard() -> some View {
        self
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(.secondarySystemGroupedBackground))
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

struct ConnectionView: View {
    @EnvironmentObject private var model: CompanionModel
    @State private var hostInput = ""
    @State private var pairingLinkInput = ""
    @State private var codeInput = ""
    @State private var deviceName = "My iPhone"
    @State private var bodyMassOptIn = false
    @State private var showScanner = false
    @State private var showDisconnectConfirm = false
    @State private var exportURL: URL?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let error = model.errorMessage, !error.isEmpty {
                        Text(error)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("connection-error")
                    }
                    if let message = model.statusMessage, !message.isEmpty {
                        Text(message)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("connection-status")
                    }
                    if model.hasCredential, let credential = model.credential {
                        connectedView(credential)
                    } else {
                        pairingForm
                    }
                    if model.legacyInspection != .absent {
                        legacySection
                    }
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Connection")
            .sheet(isPresented: $showScanner) {
                NavigationStack {
                    QRScannerView { code in
                        pairingLinkInput = code
                        showScanner = false
                    }
                    .ignoresSafeArea(edges: .bottom)
                    .navigationTitle("Scan pairing QR")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Cancel") { showScanner = false }
                        }
                    }
                }
            }
            .confirmationDialog(
                "Disconnect this companion?",
                isPresented: $showDisconnectConfirm,
                titleVisibility: .visible
            ) {
                Button("Disconnect, revoke & clear this queue", role: .destructive) {
                    Task { await model.disconnect() }
                }
                Button("Keep connected", role: .cancel) {}
            } message: {
                Text("This asks your host to revoke the token when online, deletes the Keychain credential and clears this device's queue, preview and Health anchors. Records already imported stay in Repnotch history. Other local partitions are preserved but not attached to another pairing automatically.")
            }
        }
    }

    private func connectedView(_ credential: StoredCredential) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Label(
                    model.connectionState == .connected ? "Verified connection" : "Connection needs verification",
                    systemImage: model.connectionState == .connected ? "checkmark.shield" : "exclamationmark.shield"
                )
                .font(.headline)
                Text(model.connectionStatusText)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Text(credential.binding.origin)
                    .font(.subheadline.monospaced())
                    .textSelection(.enabled)
                Text("Account: \(model.accountLabel)")
                    .font(.footnote)
                Text("Instance: \(credential.binding.instanceId.prefix(14))… · device epoch \(credential.binding.epoch)")
                    .font(.footnote.monospaced())
                    .foregroundStyle(.secondary)
                Text("Device: \(credential.deviceName) · token …\(credential.tokenLast4)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Text("Scopes: health:import · health:receipt:read only")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Text(credential.bodyMassOptIn ? "Optional body-mass import: enabled" : "Optional body-mass import: off")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .companionCard()

            if model.connectionState != .connected {
                Button {
                    Task { await model.verifyConnection() }
                } label: {
                    Label("Verify connection & instance", systemImage: "checkmark.shield")
                        .frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.busy)
                .accessibilityIdentifier("verify-connection-button")
            }

            VStack(alignment: .leading, spacing: 10) {
                Text("Local storage")
                    .font(.headline)
                Text(model.storageStatusText)
                    .font(.subheadline)
                    .foregroundStyle(model.storageBlocked ? Color.red : Color.secondary)
                Text("This partition is bound to \(credential.binding.origin), instance, account and device. A different account or restored server cannot resume it.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                if exportURL != nil {
                    Text("Prepared a private raw export.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Button("Prepare raw local export") {
                    exportURL = model.exportCurrentPartition()
                }
                .buttonStyle(.bordered)
                if let exportURL {
                    ShareLink(item: exportURL) {
                        Label("Share private export", systemImage: "square.and.arrow.up")
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                    .buttonStyle(.bordered)
                }
            }
            .companionCard()

            VStack(alignment: .leading, spacing: 10) {
                Text("Local queue")
                    .font(.headline)
                Text("\(model.queue.count) event(s) saved on this device, waiting for an exact receipt.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                if let pending = model.pendingPreview {
                    Text("Unconfirmed preview: \(pending.events.count) event(s)\(pending.complete ? "" : " (incomplete)"). Finish or discard it on the Health import tab.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
                if !model.queue.isEmpty {
                    Button("Sync queue now") {
                        Task { await model.syncQueue() }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(model.busy)
                }
                Button("Clear local queue", role: .destructive) {
                    model.clearLocalQueue()
                }
                .disabled(model.queue.isEmpty || model.busy)
                Text("Clearing removes only this partition's unsent local events and preview. The server token and imported records stay as they are.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .companionCard()

            Button("Disconnect, revoke & clear this queue", role: .destructive) {
                showDisconnectConfirm = true
            }
            .frame(maxWidth: .infinity, minHeight: 48)
            .buttonStyle(.bordered)
            .disabled(model.busy)
        }
    }

    private var pairingForm: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Pair your self-hosted Repnotch instance")
                .font(.title3.bold())
            Text("Open Repnotch on your computer, go to Settings → Apple Health companion, and generate a pairing code. Scan the QR code or enter the host and 8-character code. Pairing does not use browser cookies; after exchange the app verifies the returned server instance, account binding and device registration before trusting the token.")
                .font(.subheadline)
                .foregroundStyle(.secondary)

            VStack(alignment: .leading, spacing: 12) {
                Button {
                    showScanner = true
                } label: {
                    Label("Scan pairing QR", systemImage: "qrcode.viewfinder")
                        .frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.bordered)
                .disabled(model.busy)

                TextField("Pairing link or scanned QR content", text: $pairingLinkInput)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .textContentType(.URL)
                    .font(.footnote.monospaced())
                    .padding(12)
                    .background(Color(.tertiarySystemGroupedBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("pairing-link-field")

                TextField("Host URL (HTTPS), e.g. https://repnotch.example.ts.net", text: $hostInput)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .textContentType(.URL)
                    .padding(12)
                    .background(Color(.tertiarySystemGroupedBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("host-field")

                TextField("Or 8-character pairing code", text: $codeInput)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .font(.title3.monospaced())
                    .padding(12)
                    .background(Color(.tertiarySystemGroupedBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("code-field")

                TextField("Device name", text: $deviceName)
                    .padding(12)
                    .background(Color(.tertiarySystemGroupedBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("device-name-field")

                Toggle(isOn: $bodyMassOptIn) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Also allow optional body-mass import")
                        Text("Off by default. Read-only; requested separately on the phone only if enabled.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityIdentifier("body-mass-toggle")

                Button {
                    Task {
                        await model.pair(
                            hostInput: hostInput,
                            linkOrCodeInput: pairingLinkInput.trimmingCharacters(in: .whitespaces).isEmpty ? codeInput : pairingLinkInput,
                            deviceName: deviceName,
                            bodyMassOptIn: bodyMassOptIn
                        )
                    }
                } label: {
                    if model.busy {
                        ProgressView().frame(maxWidth: .infinity, minHeight: 48)
                    } else {
                        Text("Verify host & pair").frame(maxWidth: .infinity, minHeight: 48)
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(
                    model.busy
                        || (hostInput.trimmingCharacters(in: .whitespaces).isEmpty
                            && pairingLinkInput.trimmingCharacters(in: .whitespaces).isEmpty
                            && codeInput.trimmingCharacters(in: .whitespaces).isEmpty)
                )
                .accessibilityIdentifier("pair-button")
            }
            .companionCard()

            Text("Requested permissions: read-only walking workouts, plus body mass only when enabled above. No write access, heart rate, location or background Health access. Production hosts require verified HTTPS; plain HTTP is allowed only for localhost in development builds.")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    private var legacySection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Legacy local data found")
                .font(.headline)
            Text("An older unpartitioned queue exists on this device. It has no verified server/account binding, so it is never attached to a new pairing or uploaded automatically. Quarantine keeps it exportable and separate; you can then rescan Health samples after pairing.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Button("Quarantine legacy data (do not upload)") {
                model.quarantineLegacyData()
            }
            .buttonStyle(.bordered)
            .disabled(model.busy)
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
}
