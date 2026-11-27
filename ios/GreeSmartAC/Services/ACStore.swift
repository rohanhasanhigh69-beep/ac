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

        let backendURL = KeychainHelper.read(for: .backendURL).trimmingCharacters(in: .whitespacesAndNewlines)
        if !backendURL.isEmpty {
            do {
                let snapshot = try await api.fetchStatus()
                acState = snapshot.acState
                device = snapshot.device
                timers = snapshot.timers
                errorMessage = nil
                return
            } catch {
                // Fall through to direct home Wi-Fi LAN query if configured
                if await refreshFromDirectLAN() {
                    return
                }
                errorMessage = error.localizedDescription
                return
            }
        }

        if await refreshFromDirectLAN() {
            return
        }
        errorMessage = "Configure Home Wi-Fi LAN (IP/MAC/Key) or Backend URL in Settings."
    }

    private func refreshFromDirectLAN() async -> Bool {
        let ip = KeychainHelper.read(for: .lanIP)
        let mac = KeychainHelper.read(for: .lanMAC)
        let key = KeychainHelper.read(for: .lanAESKey)
        guard !ip.isEmpty, !mac.isEmpty, key.count == 16 else {
            return false
        }
        let useV2 = KeychainHelper.read(for: .lanCipherVersion) != "v1"
        do {
            let map = try await lanClient.queryStatus(ip: ip, mac: mac, deviceKey: key, useCipherV2: useV2)
            if let pow = map["Pow"] { acState.power = pow == 1 }
            if let mod = map["Mod"], let m = ACMode(rawValue: mod) { acState.mode = m }
            if let tem = map["SetTem"] { acState.targetTemp = min(30, max(16, tem)) }
            if let spd = map["WdSpd"], let f = FanSpeed(rawValue: spd) { acState.fanSpeed = f }
            if let lig = map["Lig"] { acState.displayLight = lig == 1 }
            if let rawSen = map["TemSen"] {
                acState.indoorTemp = rawSen >= 40 ? rawSen - 40 : rawSen
            }
            acState.lastSyncedVia = "lan_udp"
            errorMessage = nil
            return true
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
    }

    func setPower(_ on: Bool) async {
        await sendPatch(["power": on], opt: ["Pow"], values: [on ? 1 : 0])
    }

    func setTemperature(_ temp: Int) async {
        let clamped = min(30, max(16, temp))
        await sendPatch(["targetTemp": clamped], opt: ["SetTem", "TemUn", "TemRec"], values: [clamped, 0, 0])
    }

    func setMode(_ mode: ACMode) async {
        await sendPatch(["mode": mode.rawValue], opt: ["Mod"], values: [mode.rawValue])
    }

    func setFanSpeed(_ speed: FanSpeed) async {
        await sendPatch(["fanSpeed": speed.rawValue], opt: ["WdSpd"], values: [speed.rawValue])
    }

    func setDisplayLight(_ on: Bool) async {
        await sendPatch(["displayLight": on], opt: ["Lig"], values: [on ? 1 : 0])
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
        // Attempt direct home Wi-Fi UDP dispatch if Keychain LAN details exist (works even when PC is OFF)
        let ip = KeychainHelper.read(for: .lanIP)
        let mac = KeychainHelper.read(for: .lanMAC)
        let key = KeychainHelper.read(for: .lanAESKey)
        var lanDelivered = false
        var lanError: Error?

        if !ip.isEmpty, !mac.isEmpty, key.count == 16 {
            let savedCipher = KeychainHelper.read(for: .lanCipherVersion)
            let useV2 = savedCipher.isEmpty ? (device?.cipherVersion != "v1") : (savedCipher != "v1")
            do {
                try await lanClient.sendCommand(
                    ip: ip,
                    mac: mac,
                    deviceKey: key,
                    opt: opt,
                    values: values,
                    useCipherV2: useV2
                )
                lanDelivered = true
            } catch {
                lanError = error
            }
        }

        let backendURL = KeychainHelper.read(for: .backendURL).trimmingCharacters(in: .whitespacesAndNewlines)
        if !backendURL.isEmpty {
            do {
                let res = try await api.controlAC(patch: patch)
                acState = res.acState
                timers = res.timers
                errorMessage = nil
                return
            } catch {
                if !lanDelivered {
                    errorMessage = lanError?.localizedDescription ?? error.localizedDescription
                    return
                }
            }
        }

        if lanDelivered {
            if let pow = patch["power"] as? Bool { acState.power = pow }
            if let temp = patch["targetTemp"] as? Int { acState.targetTemp = temp }
            if let mod = patch["mode"] as? Int, let m = ACMode(rawValue: mod) { acState.mode = m }
            if let spd = patch["fanSpeed"] as? Int, let f = FanSpeed(rawValue: spd) { acState.fanSpeed = f }
            if let lig = patch["displayLight"] as? Bool { acState.displayLight = lig }
            acState.lastSyncedVia = "lan_udp"
            errorMessage = nil
        } else {
            errorMessage = lanError?.localizedDescription ?? "Configure Home Wi-Fi LAN or Backend URL in Settings."
        }
    }
}
