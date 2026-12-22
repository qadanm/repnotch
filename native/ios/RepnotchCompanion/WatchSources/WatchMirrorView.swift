import SwiftUI

struct WatchMirrorView: View {
    @StateObject private var receiver = WatchMirrorReceiver()

    var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let nowMs = context.date.timeIntervalSince1970 * 1000
            let state = watchMirrorState(receiver.snapshot, nowMs: nowMs)
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    switch state.kind {
                    case .idle:
                        Text("Repnotch")
                            .font(.headline)
                        Text("Not mirroring")
                            .font(.title3.bold())
                        Text("On iPhone, start a workout in Repnotch and turn on Mirror this workout on Watch.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    case .stale:
                        Text("Snapshot expired")
                            .font(.title3.bold())
                        Text("Open Repnotch on your phone")
                            .font(.footnote.weight(.semibold))
                        if let snapshot = receiver.snapshot {
                            Text("Last updated \(updatedTime(snapshot.sentAt))")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    case .station:
                        if let snapshot = receiver.snapshot {
                            Text("SET \(min(snapshot.done + 1, snapshot.total)) OF \(snapshot.total)")
                                .font(.caption.monospaced().bold())
                                .foregroundStyle(.secondary)
                            Text(snapshot.station)
                                .font(.title2.bold())
                                .minimumScaleFactor(0.75)
                            Text("\(snapshot.done) of \(snapshot.total) sets")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            Text("Mirror only · log on iPhone")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                            Text("Last updated \(updatedTime(snapshot.sentAt))")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    case .rest:
                        if let snapshot = receiver.snapshot {
                            Text("REST")
                                .font(.caption.monospaced().bold())
                                .foregroundStyle(Color.orange)
                            Text(formatted(state.remainingMs ?? 0))
                                .font(.system(size: 42, weight: .bold, design: .rounded))
                                .monospacedDigit()
                            Text("Up next")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                            Text(snapshot.station)
                                .font(.title3.bold())
                            Text("Set \(min(snapshot.done + 1, snapshot.total)) of \(snapshot.total)")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            Text("Mirror only · log on iPhone")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                            Text("Last updated \(updatedTime(snapshot.sentAt))")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    case .review:
                        if let snapshot = receiver.snapshot {
                            Text("Review workout")
                                .font(.title3.bold())
                            Text("\(snapshot.done) of \(snapshot.total) sets recorded")
                                .font(.footnote)
                            Text("Open Repnotch on your phone to finish.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                            Text("Last updated \(updatedTime(snapshot.sentAt))")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }
                    if receiver.snapshot != nil || state.kind == .stale {
                        Button {
                            receiver.refresh()
                        } label: {
                            Label(receiver.refreshing ? "Checking…" : "Refresh", systemImage: "arrow.clockwise")
                        }
                        .font(.footnote)
                        .buttonStyle(.bordered)
                        .disabled(receiver.refreshing)
                        .accessibilityHint("Asks your reachable iPhone to fetch one fresh read-only update.")
                    }
                    if receiver.snapshot != nil {
                        Button("Stop mirroring") {
                            receiver.stopMirroring()
                        }
                        .font(.footnote)
                        .buttonStyle(.bordered)
                    }
                    if receiver.statusText != "Mirroring" && receiver.statusText != "Not mirroring" {
                        Text(receiver.statusText)
                            .font(.caption2)
                            .foregroundStyle(.secondary)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 4)
            }
        }
        .onAppear { receiver.activate() }
        .accessibilityElement(children: .contain)
    }

    private func updatedTime(_ ms: Double) -> String {
        let date = Date(timeIntervalSince1970: ms / 1000)
        return date.formatted(date: .omitted, time: .shortened)
    }

    private func formatted(_ ms: Double) -> String {
        let total = max(0, Int((ms / 1000).rounded()))
        return String(format: "%d:%02d", total / 60, total % 60)
    }
}
