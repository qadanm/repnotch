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

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let message = model.statusMessage, !message.isEmpty {
                        Text(message)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("connection-status")
                    }
                    if let error = model.errorMessage, !error.isEmpty {
                        Text(error)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("connection-error")
                    }
                    if model.isConnected, let config = model.config {
                        connectedView(config)
                    } else {
                        pairingForm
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
                Button("Disconnect & revoke", role: .destructive) {
                    Task { await model.disconnect() }
                }
                Button("Keep connected", role: .cancel) {}
            } message: {
                Text("This clears the device token from Keychain and removes the local queue and Health anchors. Records already imported stay in your Repnotch history. Unsent queued events are discarded.")
            }
        }
    }

    private func connectedView(_ config: PairingConfig) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Label("Paired", systemImage: "checkmark.shield")
                    .font(.headline)
                    .foregroundStyle(.primary)
                Text(config.host)
                    .font(.subheadline.monospaced())
                    .foregroundStyle(.secondary)
                    .textSelection(.enabled)
                Text("Device: \(config.deviceName) · token …\(config.tokenLast4)")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Text("Scopes: health:import · health:receipt:read only")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Text(config.bodyMassOptIn ? "Optional body-mass import: enabled" : "Optional body-mass import: off")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .companionCard()

            VStack(alignment: .leading, spacing: 10) {
                Text("Local queue")
                    .font(.headline)
                Text("\(model.queue.count) event(s) saved on this device, waiting for a receipt.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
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
                Text("Clearing removes only unsent local events. The server token and any records already received stay as they are.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .companionCard()

            Button("Disconnect & revoke", role: .destructive) {
                showDisconnectConfirm = true
            }
            .frame(maxWidth: .infinity, minHeight: 48)
            .buttonStyle(.bordered)
            .disabled(model.busy)

            Text("Disconnecting asks your host to revoke this token when online, deletes the Keychain token, local queue, HealthKit anchors and preview, and never syncs this device's data to a different instance.")
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
    }

    private var pairingForm: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Pair your self-hosted Repnotch instance")
                .font(.title3.bold())
            Text("Open Repnotch on your computer, go to Settings → Apple Health companion, and generate a pairing code. Scan the QR code or enter the host and 8-character code below. Pairing does not use your browser cookies.")
                .font(.subheadline)
                .foregroundStyle(.secondary)

            VStack(alignment: .leading, spacing: 12) {
                Button {
                    showScanner = true
                } label: {
                    Label("Scan pairing QR", systemImage: "qrcode.viewfinder")
                        .frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.borderedProminent)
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

                TextField("Host URL, e.g. https://repnotch.example.ts.net", text: $hostInput)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .textContentType(.URL)
                    .padding(12)
                    .background(Color(.tertiarySystemGroupedBackground))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .accessibilityIdentifier("host-field")

                TextField("8-character pairing code", text: $codeInput)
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
                        Text("Off by default. Read-only; only requested if you enable this switch and allow access on the phone.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .accessibilityIdentifier("body-mass-toggle")
            }
            .companionCard()

            Text("Requested permissions: read-only walking workouts, plus body mass only when enabled above. No write access, heart rate, location or background Health access. Production hosts require verified HTTPS; plain HTTP is allowed only for localhost in development builds.")
                .font(.footnote)
                .foregroundStyle(.secondary)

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
            .disabled(model.busy || (hostInput.trimmingCharacters(in: .whitespaces).isEmpty && pairingLinkInput.trimmingCharacters(in: .whitespaces).isEmpty && codeInput.trimmingCharacters(in: .whitespaces).isEmpty))
            .accessibilityIdentifier("pair-button")
        }
    }
}
