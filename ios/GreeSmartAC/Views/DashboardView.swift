import AppIntents
import SwiftUI

struct DashboardView: View {
    @ObservedObject var store: ACStore
    @State private var showSettings = false
    @State private var showTimerSheet = false
    @State private var editingTimer: ScheduledTimer?

    private var connectionLabel: String {
        if store.acState.lastSyncedVia == "lan_udp" {
            return "Home Wi-Fi LAN"
        }
        switch store.device?.connectionStatus {
        case "lan_connected": return "Home Wi-Fi LAN"
        case "cloud_connected": return "GREE Cloud"
        default: return "Remote Bridge Ready"
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    connectionHeaderCard
                    thermostatControlCard
                    modeAndFanSection
                    activeTimerCard
                    SiriTipView(intent: TurnOnACForDurationIntent())
                }
                .padding()
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("GREE AC")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showSettings = true
                    } label: {
                        Image(systemName: "gearshape")
                    }
                    .accessibilityLabel("Connection Settings")
                }
            }
            .refreshable {
                await store.refresh()
            }
            .task {
                await store.refresh()
            }
            .sheet(isPresented: $showSettings) {
                SettingsView(store: store)
            }
            .sheet(isPresented: $showTimerSheet) {
                TimerEditorSheet(existingTimer: editingTimer) { durationSeconds in
                    if let existing = editingTimer {
                        await store.editTimer(existing, durationSeconds: durationSeconds)
                    } else {
                        await store.scheduleTurnOnTimer(durationSeconds: durationSeconds)
                    }
                }
            }
        }
    }

    private var connectionHeaderCard: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(store.device?.name ?? "Bedroom GREE Inverter")
                    .font(.headline)
                Text("Model \(store.acState.model) · \(connectionLabel)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Button {
                Task { await store.setPower(!store.acState.power) }
            } label: {
                Label(store.acState.power ? "ON" : "OFF", systemImage: "power")
                    .font(.subheadline.weight(.semibold))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(store.acState.power ? Color.blue : Color(.tertiarySystemFill))
                    .foregroundStyle(store.acState.power ? Color.white : Color.primary)
                    .clipShape(RoundedRectangle(cornerRadius: 10))
            }
        }
        .padding()
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    private var thermostatControlCard: some View {
        VStack(spacing: 18) {
            ZStack {
                Circle()
                    .stroke(Color.secondary.opacity(0.15), lineWidth: 14)
                    .frame(width: 210, height: 210)

                Circle()
                    .trim(
                        from: 0,
                        to: CGFloat(store.acState.targetTemp - 16) / 14.0
                    )
                    .stroke(
                        store.acState.power ? Color.blue : Color.secondary,
                        style: StrokeStyle(lineWidth: 14, lineCap: .round)
                    )
                    .rotationEffect(.degrees(-90))
                    .frame(width: 210, height: 210)
                    .animation(.easeOut(duration: 0.2), value: store.acState.targetTemp)

                VStack(spacing: 4) {
                    Text(store.acState.power ? store.acState.mode.label.uppercased() : "STANDBY")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text("\(store.acState.targetTemp)°C")
                        .font(.system(size: 48, weight: .bold, design: .rounded).monospacedDigit())
                    if let indoor = store.acState.indoorTemp {
                        Text("Indoor \(indoor)°C")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }

            HStack(spacing: 28) {
                Button {
                    Task { await store.setTemperature(store.acState.targetTemp - 1) }
                } label: {
                    Image(systemName: "minus")
                        .font(.title3.weight(.semibold))
                        .frame(width: 52, height: 44)
                        .background(Color(.tertiarySystemFill))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                }
                .disabled(store.acState.targetTemp <= 16)

                Button {
                    Task { await store.setTemperature(store.acState.targetTemp + 1) }
                } label: {
                    Image(systemName: "plus")
                        .font(.title3.weight(.semibold))
                        .frame(width: 52, height: 44)
                        .background(Color(.tertiarySystemFill))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                }
                .disabled(store.acState.targetTemp >= 30)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    private var modeAndFanSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Operating Mode")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                HStack(spacing: 8) {
                    ForEach(ACMode.allCases) { mode in
                        Button {
                            Task { await store.setMode(mode) }
                        } label: {
                            VStack(spacing: 4) {
                                Image(systemName: mode.symbolName)
                                Text(mode.label)
                                    .font(.caption2)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 10)
                            .background(store.acState.mode == mode ? Color.blue.opacity(0.14) : Color(.tertiarySystemFill))
                            .foregroundStyle(store.acState.mode == mode ? Color.blue : Color.primary)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                        }
                    }
                }
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("Fan Speed")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.secondary)
                Picker("Fan Speed", selection: Binding(
                    get: { store.acState.fanSpeed },
                    set: { speed in Task { await store.setFanSpeed(speed) } }
                )) {
                    ForEach(FanSpeed.allCases) { speed in
                        Text(speed.label).tag(speed)
                    }
                }
                .pickerStyle(.segmented)
            }

            HStack {
                Label("Front Display LED", systemImage: store.acState.displayLight ? "lightbulb.fill" : "lightbulb")
                    .font(.subheadline.weight(.medium))
                Spacer()
                Toggle("", isOn: Binding(
                    get: { store.acState.displayLight },
                    set: { val in Task { await store.setDisplayLight(val) } }
                ))
                .labelsHidden()
            }
        }
        .padding()
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    private var activeTimerCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Automatic Shutdown Timer")
                    .font(.headline)
                Spacer()
                Button {
                    editingTimer = nil
                    showTimerSheet = true
                } label: {
                    Label("New Timer", systemImage: "plus")
                        .font(.subheadline.weight(.medium))
                }
            }

            if let timer = store.activeTimer, let offDate = timer.scheduledOffDate {
                let remaining = max(0, Int(offDate.timeIntervalSince(store.now)))
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(formatHMS(remaining))
                            .font(.system(size: 30, weight: .bold, design: .monospaced).monospacedDigit())
                        Text("Turns OFF at \(offDate.formatted(date: .omitted, time: .shortened))")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    HStack(spacing: 8) {
                        Button("Edit") {
                            editingTimer = timer
                            showTimerSheet = true
                        }
                        .buttonStyle(.bordered)

                        Button("Cancel", role: .destructive) {
                            Task { await store.cancelTimer(timer) }
                        }
                        .buttonStyle(.bordered)
                    }
                }
            } else {
                Text("No active shutdown timer. Tap New Timer or ask Siri to turn on AC for any duration.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }

            if let err = store.errorMessage {
                Text(err)
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
        .padding()
        .background(Color(.secondarySystemGroupedBackground))
        .clipShape(RoundedRectangle(cornerRadius: 16))
    }

    private func formatHMS(_ totalSeconds: Int) -> String {
        let h = totalSeconds / 3600
        let m = (totalSeconds % 3600) / 60
        let s = totalSeconds % 60
        return String(format: "%02d:%02d:%02d", h, m, s)
    }
}
