import SwiftUI

struct HealthImportView: View {
    @EnvironmentObject private var model: CompanionModel
    private let ranges = [7, 30, 90, 365]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if !model.hasCredential {
                        Text("Connect a self-hosted Repnotch instance in the Connection tab first.")
                            .font(.headline)
                            .companionCard()
                    }

                    if let credential = model.credential {
                        VStack(alignment: .leading, spacing: 6) {
                            Label(model.connectionState == .connected ? "Connection verified" : "Connection needs attention", systemImage: model.connectionState == .connected ? "checkmark.shield" : "exclamationmark.shield")
                                .font(.headline)
                            Text("\(model.queue.count) event(s) pending on this device · \(credential.binding.origin)")
                                .font(.subheadline)
                            if let last = model.lastReceipts.first {
                                Text("Last confirmed receipt: \(last.kind) · \(last.status) · \(last.createdAt)")
                                    .font(.footnote.monospacedDigit())
                                    .foregroundStyle(.secondary)
                            } else {
                                Text("No confirmed sync in this app session yet. Fetch a preview, confirm it, then sync the queue.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .companionCard()
                    }

                    if let error = model.errorMessage, !error.isEmpty {
                        Text(error)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("import-error")
                    }
                    if let message = model.statusMessage, !message.isEmpty {
                        Text(message)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("import-status")
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text("Read-only Apple Health import")
                            .font(.headline)
                        Text("Walking workouts and, only if you enabled it while pairing, body mass. Nothing is written to Apple Health. Apple Health does not reveal whether read access was granted: if there are no samples, check Health permissions or choose a wider range.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        if !HealthKitService.isAvailable {
                            Text("Apple Health data is not available in this environment (for example, some simulators). Pairing, durable review management and the queue UI still work.")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                        Text(model.bodyMassOptIn
                             ? "Optional body mass: enabled for this paired credential (read-only)."
                             : "Optional body mass: off for this paired credential.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        if model.storageBlocked {
                            Text(model.storageStatusText)
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.red)
                        }
                        Button {
                            Task { await model.requestHealthAccess() }
                        } label: {
                            Text("Allow read access").frame(maxWidth: .infinity, minHeight: 48)
                        }
                        .buttonStyle(.bordered)
                        .disabled(model.busy || !model.canScan || !HealthKitService.isAvailable)

                        Picker("Sync approach", selection: $model.scanMode) {
                            Text("New since last sync").tag(HealthScanMode.incremental)
                            Text("Historical range").tag(HealthScanMode.backfill)
                        }
                        .pickerStyle(.segmented)
                        .disabled(model.busy || model.pendingPreview != nil)
                        .accessibilityIdentifier("scan-mode-picker")

                        if model.scanMode == .backfill {
                            Picker("Range", selection: $model.previewDays) {
                                ForEach(ranges, id: \.self) { days in
                                    Text(days == 365 ? "Last 365 days" : "Last \(days) days").tag(days)
                                }
                            }
                            .pickerStyle(.menu)
                            .disabled(model.busy || model.pendingPreview != nil)
                            .accessibilityIdentifier("range-picker")
                            Text("Historical backfill uses a frozen window and never rewrites incremental sync anchors. Same samples are deduplicated on the server.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }

                        Button {
                            Task { await model.startPreview() }
                        } label: {
                            if model.busy {
                                ProgressView().frame(maxWidth: .infinity, minHeight: 48)
                            } else {
                                Text("Fetch preview").frame(maxWidth: .infinity, minHeight: 48)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(
                            model.busy || !model.canScan || !HealthKitService.isAvailable
                                || model.pendingPreview != nil
                        )
                        .accessibilityIdentifier("fetch-preview-button")
                    }
                    .companionCard()

                    if let preview = model.pendingPreview {
                        previewCard(preview)
                    }

                    if !model.queue.isEmpty {
                        queueCard
                    }

                    if !model.lastReceipts.isEmpty {
                        receiptsCard
                    }
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Health import")
            .task {
                // If the app was killed mid-scan, the partial preview is loaded
                // from disk and shown here for explicit resume/discard.
                model.load()
            }
        }
    }

    private func events(_ preview: PendingPreview) -> [HealthEvent] { preview.events }

    private func previewCard(_ preview: PendingPreview) -> some View {
        let items = events(preview)
        let walks = items.filter { $0.kind == .walk }
        let missing = walks.filter { $0.payload.distanceM == nil }.count
        let mass = items.filter { $0.kind == .bodyMass }.count
        let deletions = items.filter { $0.kind == .deleteWalk || $0.kind == .deleteBodyMass }.count
        return VStack(alignment: .leading, spacing: 10) {
            Text(preview.complete ? "Preview — nothing confirmed yet" : "Incomplete preview saved on this device")
                .font(.headline)
            Text("\(preview.mode == HealthScanMode.incremental.rawValue ? "Incremental since last sync" : "Historical backfill") · \(walks.count) walking workout(s) · \(missing) missing distance · \(mass) body-mass sample(s) · \(deletions) source deletion(s)")
                .font(.subheadline)
                .fontWeight(.semibold)
            if items.isEmpty {
                Text("No readable samples yet; check Health permissions or choose a wider range.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            } else {
                Text("Overlapping walks, missing distance, an existing body-mass day, duplicate samples or source deletions are sent for durable review and never merged or deleted automatically.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                ForEach(Array(items.prefix(8).enumerated()), id: \.offset) { _, event in
                    Text(eventSummary(event))
                        .font(.footnote.monospacedDigit())
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(10)
                        .background(Color(.tertiarySystemGroupedBackground))
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                }
                if items.count > 8 {
                    Text("…and \(items.count - 8) more in this preview.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            if preview.complete {
                Button {
                    Task { await model.confirmImport() }
                } label: {
                    Text("Confirm & add to queue").frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.busy)
                .accessibilityIdentifier("confirm-import-button")
            } else {
                Text("Fetching was interrupted. Resume the scan with its saved anchors, or discard it. The incremental cursor has not advanced.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button {
                    Task { await model.resumePreview() }
                } label: {
                    Text("Resume saved preview").frame(maxWidth: .infinity, minHeight: 48)
                }
                .buttonStyle(.borderedProminent)
                .disabled(model.busy || !HealthKitService.isAvailable)
            }
            Button("Discard preview") {
                Task { await model.discardPreview() }
            }
            .frame(maxWidth: .infinity, minHeight: 44)
            .disabled(model.busy)
        }
        .companionCard()
    }

    private var queueCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Local queue (\(model.queue.count))")
                .font(.headline)
            ForEach(model.queue) { item in
                VStack(alignment: .leading, spacing: 3) {
                    Text(eventSummary(item.event))
                        .font(.footnote.monospacedDigit())
                    if let lastError = item.lastError, !lastError.isEmpty {
                        Text("Attempt \(item.attempts) · \(lastError)")
                            .font(.caption)
                            .foregroundStyle(.red)
                    } else {
                        Text("Queued on this device · waiting for exact receipt")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(10)
                .background(Color(.tertiarySystemGroupedBackground))
                .clipShape(RoundedRectangle(cornerRadius: 8))
            }
            Button {
                Task { await model.syncQueue() }
            } label: {
                Text("Sync queue").frame(maxWidth: .infinity, minHeight: 48)
            }
            .buttonStyle(.borderedProminent)
            .disabled(model.busy)
            Text("Each retry reuses the same immutable operation ID and body. An item leaves the queue only after an exact receipt for this binding, operation, kind and fingerprint; review results must be durably stored.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .companionCard()
    }

    private var receiptsCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Recent receipts")
                .font(.headline)
            ForEach(Array(model.lastReceipts.prefix(8).enumerated()), id: \.offset) { _, receipt in
                Text("\(receipt.kind) · \(receipt.status)\(receipt.reason.map { " (\($0))" } ?? "")")
                    .font(.footnote.monospaced())
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            Text("review-required and source-deleted-review items appear under Settings → Imports to review in Repnotch. Nothing is merged or deleted automatically.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .companionCard()
    }

    private func eventSummary(_ event: HealthEvent) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        let when = HealthEvent.date(fromUTC: event.eventAt).map(formatter.string(from:)) ?? event.eventAt
        switch event.kind {
        case .walk:
            let distance: String
            if let meters = event.payload.distanceM {
                distance = String(format: "%.2f mi", meters / 1609.344)
            } else {
                distance = "Distance unavailable"
            }
            let duration: String
            if let end = event.payload.endAt.flatMap(HealthEvent.date(fromUTC:)),
               let start = HealthEvent.date(fromUTC: event.eventAt) {
                duration = "\(max(1, Int(end.timeIntervalSince(start) / 60))) min"
            } else {
                duration = "duration unknown"
            }
            return "Walk · \(when) · \(duration) · \(distance)"
        case .bodyMass:
            return "Body mass · \(when) · \(String(format: "%.1f kg", event.payload.kg ?? 0))"
        case .deleteWalk:
            return "Deleted walking workout in Apple Health · review only"
        case .deleteBodyMass:
            return "Deleted body-mass sample in Apple Health · review only"
        }
    }
}
