import Foundation
import SwiftUI

@MainActor
final class ACStore: ObservableObject {
    @Published var acState = ACState(
        model: "GS-18XZNA3V/I",
        power: false,
        targetTemp: 24,
        indoorTemp: nil,
        mode: .cool,
        fanSpeed: .auto,
        swingVertical: 0,
        displayLight: true,
        quiet: false,
        turbo: false,
        eco: false,
        health: false,
        updatedAt: "",
        lastSyncedVia: "local_state"
    )
    @Published var device: DeviceSummary?
    @Published var timers: [ScheduledTimer] = []
    @Published var isLoading = false
    @Published var errorMessage: String?
    @Published var now = Date()

    private let api = BackendAPIClient()
    private let lanClient = GreeLANClient()
    private var tickerTask: Task<Void, Never>?

    var activeTimer: ScheduledTimer? {
        timers.first(where: { $0.isActive })
    }

    init() {
        startTicker()
    }

    func startTicker() {
        tickerTask?.cancel()
        tickerTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                self?.now = Date()
            }
        }
    }

    func refresh() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let snapshot = try await api.fetchStatus()
            acState = snapshot.acState
            device = snapshot.device
            timers = snapshot.timers
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func setPower(_ on: Bool) async {
        await sendPatch(["power": on], opt: ["Pow"], values: [on ? 1 : 0])
    }

    func setTemperature(_ temp: Int) async {
        let clamped = min(30, max(16, temp))
        await sendPatch(["targetTemp": clamped], opt: ["SetTem", "TemUn"], values: [clamped, 0])
    }

    func setMode(_ mode: ACMode) async {
        await sendPatch(["mode": mode.rawValue], opt: ["Mod"], values: [mode.rawValue])
    }

    func setFanSpeed(_ speed: FanSpeed) async {
        await sendPatch(["fanSpeed": speed.rawValue], opt: ["WdSpd"], values: [speed.rawValue])
    }

    func scheduleTurnOnTimer(durationSeconds: Int, label: String? = nil) async {
        do {
            let res = try await api.createTimer(
                durationSeconds: durationSeconds,
                label: label,
                turnOnAc: true
            )
            acState = res.acState
            timers = res.timers
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func editTimer(_ timer: ScheduledTimer, durationSeconds: Int) async {
        do {
            _ = try await api.updateTimer(id: timer.id, durationSeconds: durationSeconds)
            await refresh()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    func cancelTimer(_ timer: ScheduledTimer) async {
        do {
            try await api.cancelTimer(id: timer.id)
            await refresh()
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func sendPatch(_ patch: [String: Any], opt: [String], values: [Int]) async {
        // Attempt direct home Wi-Fi UDP dispatch if Keychain LAN details exist (lowest latency)
        let ip = KeychainHelper.read(for: .lanIP)
        let mac = KeychainHelper.read(for: .lanMAC)
        let key = KeychainHelper.read(for: .lanAESKey)
        if !ip.isEmpty, !mac.isEmpty, key.count == 16 {
            let useV2 = device?.cipherVersion == "v2"
            try? await lanClient.sendCommand(
                ip: ip,
                mac: mac,
                deviceKey: key,
                opt: opt,
                values: values,
                useCipherV2: useV2
            )
        }

        // Always sync state + auto-OFF cancellation with remote backend
        do {
            let res = try await api.controlAC(patch: patch)
            acState = res.acState
            timers = res.timers
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
