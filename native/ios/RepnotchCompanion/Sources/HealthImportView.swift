import SwiftUI

struct HealthImportView: View {
    @EnvironmentObject private var model: CompanionModel
    private let ranges = [7, 30, 90, 365]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if !model.isConnected {
                        Text("Connect a self-hosted Repnotch instance in the Connection tab first.")
                            .font(.headline)
                            .companionCard()
                    }

                    if let message = model.statusMessage, !message.isEmpty {
                        Text(message)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("import-status")
                    }
                    if let error = model.errorMessage, !error.isEmpty {
                        Text(error)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityIdentifier("import-error")
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text("Read-only Apple Health import")
                            .font(.headline)
                        Text("Walking workouts and, only if you enabled it while pairing, body mass. Nothing is written to Apple Health. Apple Health does not reveal whether read access was granted: if there are no samples, check Health permissions or widen the range.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                        if !HealthKitService.isAvailable {
                            Text("Apple Health data is not available in this environment (for example, some simulators). The pairing and queue UI still work.")
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                        Text(model.config?.bodyMassOptIn == true
                             ? "Optional body mass: enabled for this device (read-only)."
                             : "Optional body mass: off for this device.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        Button {
                            Task { await model.requestHealthAccess() }
                        } label: {
                            Text("Allow read access").frame(maxWidth: .infinity, minHeight: 48)
                        }
                        .buttonStyle(.bordered)
                        .disabled(model.busy || !model.isConnected || !HealthKitService.isAvailable)

                        Picker("Date range", selection: $model.previewDays) {
                            ForEach(ranges, id: \.self) { days in
                                Text(days == 365 ? "Last 365 days" : "Last \(days) days").tag(days)
                            }
                        }
                        .pickerStyle(.menu)
                        .accessibilityIdentifier("range-picker")

                        Button {
                            Task { await model.fetchPreview() }
                        } label: {
                            if model.busy {
                                ProgressView().frame(maxWidth: .infinity, minHeight: 48)
                            } else {
                                Text("Fetch preview").frame(maxWidth: .infinity, minHeight: 48)
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(model.busy || !model.isConnected || !HealthKitService.isAvailable)
                        .accessibilityIdentifier("fetch-preview-button")
                    }
                    .companionCard()

                    if let preview = model.preview {
                        VStack(alignment: .leading, spacing: 10) {
                            Text("Preview — nothing imported yet")
                                .font(.headline)
                            Text("\(preview.walkCount) walking workout(s) · \(preview.missingDistanceCount) missing distance · \(preview.bodyMassCount) body-mass sample(s) · \(preview.deletionCount) source deletion(s)")
                                .font(.subheadline)
                                .fontWeight(.semibold)
                            if preview.events.isEmpty {
                                Text("No readable samples yet; check Health permissions or choose a wider range.")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            } else {
                                Text("Overlapping walks, missing distance, an existing body-mass day or a source deletion are sent for review and never merged or deleted automatically.")
                                    .font(.footnote)
                                    .foregroundStyle(.secondary)
                                ForEach(Array(preview.events.enumerated()), id: \.offset) { _, event in
                                    Text(eventSummary(event))
                                        .font(.footnote.monospacedDigit())
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .padding(10)
                                        .background(Color(.tertiarySystemGroupedBackground))
                                        .clipShape(RoundedRectangle(cornerRadius: 8))
                                }
                            }
                            Button {
                                Task { await model.confirmImport() }
                            } label: {
                                Text("Confirm & add to queue").frame(maxWidth: .infinity, minHeight: 48)
                            }
                            .buttonStyle(.borderedProminent)
                            .disabled(model.busy || preview.events.isEmpty)
                            .accessibilityIdentifier("confirm-import-button")
                            Button("Discard preview") { model.discardPreview() }
                                .frame(maxWidth: .infinity, minHeight: 44)
                                .disabled(model.busy)
                        }
                        .companionCard()
                    }

                    if !model.queue.isEmpty {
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
                                        Text("Queued on this device · waiting for receipt")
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
                            Text("Each retry reuses the same operation ID and body, so the host returns the original receipt instead of a duplicate.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .companionCard()
                    }

                    if !model.lastReceipts.isEmpty {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Recent receipts")
                                .font(.headline)
                            ForEach(Array(model.lastReceipts.prefix(6).enumerated()), id: \.offset) { _, receipt in
                                Text("\(receipt.kind) · \(receipt.status)\(receipt.reason.map { " (\($0))" } ?? "")")
                                    .font(.footnote.monospaced())
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                            Text("review-required and source-deleted-review items are kept in your log review and are never silently merged or deleted.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .companionCard()
                    }
                }
                .padding(16)
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Health import")
        }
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
