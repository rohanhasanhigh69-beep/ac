import SwiftUI

struct TimerEditorSheet: View {
    @Environment(\.dismiss) private var dismiss
    let existingTimer: ScheduledTimer?
    let onSave: (Int) async -> Void

    @State private var hours: Int = 5
    @State private var minutes: Int = 0
    @State private var isSaving = false

    private let presets: [(String, Int)] = [
        ("55m", 55 * 60),
        ("2h", 2 * 3600),
        ("5h", 5 * 3600),
        ("6h", 6 * 3600),
    ]

    init(existingTimer: ScheduledTimer? = nil, onSave: @escaping (Int) async -> Void) {
        self.existingTimer = existingTimer
        self.onSave = onSave
        if let existing = existingTimer {
            _hours = State(initialValue: existing.durationSeconds / 3600)
            _minutes = State(initialValue: (existing.durationSeconds % 3600) / 60)
        }
    }

    private var totalSeconds: Int {
        max(60, hours * 3600 + minutes * 60)
    }

    private var estimatedOffDate: Date {
        Date().addingTimeInterval(TimeInterval(totalSeconds))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Quick Presets") {
                    HStack(spacing: 10) {
                        ForEach(presets, id: \.0) { label, sec in
                            Button(label) {
                                hours = sec / 3600
                                minutes = (sec % 3600) / 60
                            }
                            .buttonStyle(.bordered)
                            .tint(totalSeconds == sec ? .blue : .secondary)
                        }
                    }
                }

                Section("Custom Duration") {
                    Stepper("Hours: \(hours)", value: $hours, in: 0...24)
                    Stepper("Minutes: \(minutes)", value: $minutes, in: 0...59)
                }

                Section("Scheduled Shutdown") {
                    HStack {
                        Text("AC Turns OFF At")
                        Spacer()
                        Text(estimatedOffDate.formatted(date: .omitted, time: .shortened))
                            .font(.headline.monospacedDigit())
                            .foregroundStyle(.blue)
                    }
                }
            }
            .navigationTitle(existingTimer == nil ? "Schedule Auto-OFF" : "Edit Shutdown Timer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isSaving ? "Saving…" : "Save") {
                        isSaving = true
                        Task {
                            await onSave(totalSeconds)
                            isSaving = false
                            dismiss()
                        }
                    }
                    .disabled(isSaving)
                }
            }
        }
    }
}
