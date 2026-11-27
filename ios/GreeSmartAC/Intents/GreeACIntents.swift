import AppIntents
import Foundation

private enum SiriLANRouter {
    static var hasBackendURL: Bool {
        !KeychainHelper.read(for: .backendURL).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    static func sendLAN(opt: [String], values: [Int]) async throws {
        let ip = KeychainHelper.read(for: .lanIP)
        let mac = KeychainHelper.read(for: .lanMAC)
        let key = KeychainHelper.read(for: .lanAESKey)
        let useV2 = KeychainHelper.read(for: .lanCipherVersion) != "v1"
        try await GreeLANClient().sendCommand(
            ip: ip,
            mac: mac,
            deviceKey: key,
            opt: opt,
            values: values,
            useCipherV2: useV2
        )
    }

    static func queryLAN() async throws -> [String: Int] {
        let ip = KeychainHelper.read(for: .lanIP)
        let mac = KeychainHelper.read(for: .lanMAC)
        let key = KeychainHelper.read(for: .lanAESKey)
        let useV2 = KeychainHelper.read(for: .lanCipherVersion) != "v1"
        return try await GreeLANClient().queryStatus(
            ip: ip,
            mac: mac,
            deviceKey: key,
            useCipherV2: useV2
        )
    }
}

struct TurnOnACIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn On AC"
    static let description = IntentDescription("Turns on your GREE GS-18XZNA3V/I air conditioner.")
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand("turn on AC")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {
                // Fall back to direct Wi-Fi LAN UDP if backend PC is offline
            }
        }
        try await SiriLANRouter.sendLAN(opt: ["Pow", "Mod", "WdSpd", "Lig"], values: [1, 1, 0, 1])
        return .result(dialog: "GREE AC is now on over Wi-Fi (Cool mode, Auto fan, LED on).")
    }
}

struct TurnOffACIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn Off AC"
    static let description = IntentDescription("Turns off your GREE AC and cancels any pending shutdown timer.")
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand("turn off AC")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {
                // Fall back to direct Wi-Fi LAN UDP if backend PC is offline
            }
        }
        try await SiriLANRouter.sendLAN(opt: ["Pow"], values: [0])
        return .result(dialog: "GREE AC is now off.")
    }
}

struct SetACTemperatureIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Temperature"
    static let description = IntentDescription("Sets the target cooling temperature on your GREE AC (16°C to 30°C).")
    static let openAppWhenRun = false

    @Parameter(title: "Temperature (°C)", inclusiveRange: (16, 30))
    var temperature: Int

    static var parameterSummary: some ParameterSummary {
        Summary("Set AC temperature to \(\.$temperature)°C")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let clamped = min(30, max(16, temperature))
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand("set AC temperature to \(clamped) degrees")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {
                // Fall back to direct Wi-Fi LAN UDP
            }
        }
        try await SiriLANRouter.sendLAN(opt: ["SetTem", "TemUn", "TemRec"], values: [clamped, 0, 0])
        return .result(dialog: "Set GREE AC target temperature to \(clamped)°C.")
    }
}

struct TurnOnACForDurationIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn On AC for Duration"
    static let description = IntentDescription(
        "Immediately turns on your GREE AC (Cool mode, Auto fan, LED on) and schedules an automatic backend shutdown after the specified minutes or hours."
    )
    static let openAppWhenRun = false

    @Parameter(title: "Duration", inclusiveRange: (1, 1440))
    var durationValue: Int

    @Parameter(title: "Unit", default: .minutes)
    var unit: DurationUnit

    @Parameter(title: "Temperature (°C)", inclusiveRange: (16, 30))
    var temperature: Int?

    static var parameterSummary: some ParameterSummary {
        When(\.$temperature, .hasAnyValue) {
            Summary("Turn on AC for \(\.$durationValue) \(\.$unit) at \(\.$temperature)°C")
        } otherwise: {
            Summary("Turn on AC for \(\.$durationValue) \(\.$unit)")
        }
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let seconds = unit == .hours ? durationValue * 3600 : durationValue * 60
        let unitLabel = unit == .hours
            ? (durationValue == 1 ? "hour" : "hours")
            : (durationValue == 1 ? "minute" : "minutes")

        if SiriLANRouter.hasBackendURL {
            do {
                let response = try await BackendAPIClient().createTimer(
                    durationSeconds: seconds,
                    label: "Siri Auto-OFF (\(durationValue) \(unitLabel))",
                    turnOnAc: true,
                    targetTemp: temperature,
                    mode: .cool,
                    fanSpeed: .auto,
                    displayLight: true,
                    source: "siri"
                )

                let offTimeString: String
                if let offDate = response.timer.scheduledOffDate {
                    offTimeString = offDate.formatted(date: .omitted, time: .shortened)
                } else {
                    offTimeString = response.timer.scheduledOffAt
                }

                return .result(
                    dialog: "GREE AC is on at \(response.acState.targetTemp)°C (Cool mode, Auto fan) and scheduled to turn off automatically in \(durationValue) \(unitLabel) at \(offTimeString)."
                )
            } catch {
                // Fall back to turning AC on over direct Wi-Fi LAN if backend is offline
            }
        }

        var opt = ["Pow", "Mod", "WdSpd", "Lig"]
        var values = [1, 1, 0, 1]
        if let temp = temperature {
            let clamped = min(30, max(16, temp))
            opt.append(contentsOf: ["SetTem", "TemUn", "TemRec"])
            values.append(contentsOf: [clamped, 0, 0])
        }
        try await SiriLANRouter.sendLAN(opt: opt, values: values)
        return .result(
            dialog: "GREE AC is on over Wi-Fi (Cool mode, Auto fan). Note: your backend PC is offline, so the \(durationValue) \(unitLabel) auto-OFF timer could not be scheduled."
        )
    }
}

struct SetACModeIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Operating Mode"
    static let description = IntentDescription("Switches your GREE AC operating mode (Auto, Cool, Dry, Fan, or Heat).")
    static let openAppWhenRun = false

    @Parameter(title: "Mode")
    var mode: ACMode

    @Parameter(title: "Fan Speed", default: .auto)
    var fanSpeed: FanSpeed

    static var parameterSummary: some ParameterSummary {
        Summary("Set AC mode to \(\.$mode) with \(\.$fanSpeed) fan")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                _ = try await BackendAPIClient().controlAC(patch: [
                    "mode": mode.rawValue,
                    "fanSpeed": fanSpeed.rawValue,
                ])
                return .result(dialog: "Set GREE AC to \(mode.label) mode with \(fanSpeed.label) fan speed.")
            } catch {
                // Fall back to direct Wi-Fi LAN UDP
            }
        }
        try await SiriLANRouter.sendLAN(opt: ["Mod", "WdSpd"], values: [mode.rawValue, fanSpeed.rawValue])
        return .result(dialog: "Set GREE AC to \(mode.label) mode with \(fanSpeed.label) fan speed.")
    }
}

struct SetACFanSpeedIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Fan Speed"
    static let description = IntentDescription("Sets the fan speed on your GREE AC.")
    static let openAppWhenRun = false

    @Parameter(title: "Fan Speed")
    var fanSpeed: FanSpeed

    static var parameterSummary: some ParameterSummary {
        Summary("Set AC fan speed to \(\.$fanSpeed)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand("set AC fan to \(fanSpeed.label)")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {
                // Fall back to direct Wi-Fi LAN UDP
            }
        }
        try await SiriLANRouter.sendLAN(opt: ["WdSpd"], values: [fanSpeed.rawValue])
        return .result(dialog: "Set GREE AC fan speed to \(fanSpeed.label).")
    }
}

struct SetACDisplayLightIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Display Light"
    static let description = IntentDescription("Turns the front LED display light on your GREE AC on or off.")
    static let openAppWhenRun = false

    @Parameter(title: "Display Light")
    var state: DisplayLightState

    static var parameterSummary: some ParameterSummary {
        Summary("Turn \(\.$state) AC display light")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                let command = state == .on ? "turn on the LED" : "turn off the LED"
                let res = try await BackendAPIClient().executeSiriCommand(command)
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {
                // Fall back to direct Wi-Fi LAN UDP
            }
        }
        try await SiriLANRouter.sendLAN(opt: ["Lig"], values: [state == .on ? 1 : 0])
        return .result(dialog: "Turned \(state == .on ? "on" : "off") the GREE AC display LED.")
    }
}

struct ApplyACPresetIntent: AppIntent {
    static let title: LocalizedStringResource = "Apply AC Comfort Preset"
    static let description = IntentDescription("Activates a one-tap comfort preset (Sleep Mode, Quick Cool, Eco Chill, Turbo, or Quiet).")
    static let openAppWhenRun = false

    @Parameter(title: "Preset")
    var preset: ACPreset

    static var parameterSummary: some ParameterSummary {
        Summary("Activate \(\.$preset)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let patch: [String: Any]
        let opt: [String]
        let values: [Int]
        let phrase: String

        switch preset {
        case .sleepMode:
            patch = ["power": true, "mode": ACMode.cool.rawValue, "targetTemp": 25, "fanSpeed": FanSpeed.low.rawValue, "quiet": true, "turbo": false, "eco": false, "displayLight": false]
            opt = ["Pow", "Mod", "SetTem", "TemUn", "TemRec", "WdSpd", "Quiet", "Tur", "SvSt", "Lig"]
            values = [1, 1, 25, 0, 0, 1, 1, 0, 0, 0]
            phrase = "sleep mode"
        case .quickCool:
            patch = ["power": true, "mode": ACMode.cool.rawValue, "targetTemp": 18, "fanSpeed": FanSpeed.high.rawValue, "turbo": true, "quiet": false, "eco": false, "displayLight": true]
            opt = ["Pow", "Mod", "SetTem", "TemUn", "TemRec", "WdSpd", "Tur", "Quiet", "SvSt", "Lig"]
            values = [1, 1, 18, 0, 0, 5, 1, 0, 0, 1]
            phrase = "quick cool"
        case .ecoChill:
            patch = ["power": true, "mode": ACMode.cool.rawValue, "targetTemp": 26, "fanSpeed": FanSpeed.auto.rawValue, "eco": true, "turbo": false, "quiet": false, "displayLight": true]
            opt = ["Pow", "Mod", "SetTem", "TemUn", "TemRec", "WdSpd", "SvSt", "Tur", "Quiet", "Lig"]
            values = [1, 1, 26, 0, 0, 0, 1, 0, 0, 1]
            phrase = "eco chill"
        case .turboOn:
            patch = ["power": true, "turbo": true]
            opt = ["Pow", "Tur"]
            values = [1, 1]
            phrase = "turn on turbo mode"
        case .quietOn:
            patch = ["power": true, "quiet": true]
            opt = ["Pow", "Quiet"]
            values = [1, 1]
            phrase = "turn on quiet mode"
        }

        if SiriLANRouter.hasBackendURL {
            do {
                _ = try await BackendAPIClient().controlAC(patch: patch)
                return .result(dialog: "Activated \(preset.label) on your GREE AC.")
            } catch {
                // Fall back to direct Wi-Fi LAN UDP
                _ = phrase
            }
        }
        try await SiriLANRouter.sendLAN(opt: opt, values: values)
        return .result(dialog: "Activated \(preset.label) on your GREE AC over Wi-Fi.")
    }
}

struct SetACTurboIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Turbo Mode"
    static let description = IntentDescription("Turns fast Turbo cooling on or off.")
    static let openAppWhenRun = false

    @Parameter(title: "Turbo")
    var state: DisplayLightState

    static var parameterSummary: some ParameterSummary {
        Summary("Turn \(\.$state) AC Turbo mode")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let enabled = state == .on
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand(enabled ? "turn on turbo mode" : "turn off turbo mode")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {}
        }
        try await SiriLANRouter.sendLAN(opt: ["Tur"], values: [enabled ? 1 : 0])
        return .result(dialog: "Turned \(enabled ? "on" : "off") GREE AC Turbo mode.")
    }
}

struct SetACQuietIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Quiet Mode"
    static let description = IntentDescription("Turns low-noise Quiet sleep mode on or off.")
    static let openAppWhenRun = false

    @Parameter(title: "Quiet Mode")
    var state: DisplayLightState

    static var parameterSummary: some ParameterSummary {
        Summary("Turn \(\.$state) AC Quiet mode")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let enabled = state == .on
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand(enabled ? "turn on quiet mode" : "turn off quiet mode")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {}
        }
        try await SiriLANRouter.sendLAN(opt: ["Quiet"], values: [enabled ? 1 : 0])
        return .result(dialog: "Turned \(enabled ? "on" : "off") GREE AC Quiet mode.")
    }
}

struct SetACEcoIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Eco Saver"
    static let description = IntentDescription("Turns Eco energy-saving mode on or off.")
    static let openAppWhenRun = false

    @Parameter(title: "Eco Mode")
    var state: DisplayLightState

    static var parameterSummary: some ParameterSummary {
        Summary("Turn \(\.$state) AC Eco mode")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let enabled = state == .on
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand(enabled ? "turn on eco mode" : "turn off eco mode")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {}
        }
        try await SiriLANRouter.sendLAN(opt: ["SvSt"], values: [enabled ? 1 : 0])
        return .result(dialog: "Turned \(enabled ? "on" : "off") GREE AC Eco mode.")
    }
}

struct SetACHealthIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Health Ionizer"
    static let description = IntentDescription("Turns the Health air ionizer mode on or off.")
    static let openAppWhenRun = false

    @Parameter(title: "Health Mode")
    var state: DisplayLightState

    static var parameterSummary: some ParameterSummary {
        Summary("Turn \(\.$state) AC Health mode")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let enabled = state == .on
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand(enabled ? "turn on health mode" : "turn off health mode")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {}
        }
        try await SiriLANRouter.sendLAN(opt: ["Health"], values: [enabled ? 1 : 0])
        return .result(dialog: "Turned \(enabled ? "on" : "off") GREE AC Health mode.")
    }
}

struct SetACSwingIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Vertical Swing"
    static let description = IntentDescription("Adjusts the vertical airflow swing louver on your GREE AC.")
    static let openAppWhenRun = false

    @Parameter(title: "Swing")
    var swing: SwingVerticalMode

    static var parameterSummary: some ParameterSummary {
        Summary("Set AC vertical swing to \(\.$swing)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                _ = try await BackendAPIClient().controlAC(patch: ["swingVertical": swing.rawValue])
                return .result(dialog: "Set GREE AC vertical swing to \(swing.label).")
            } catch {}
        }
        try await SiriLANRouter.sendLAN(opt: ["SwUpDn"], values: [swing.rawValue])
        return .result(dialog: "Set GREE AC vertical swing to \(swing.label).")
    }
}

struct AdjustACTemperatureIntent: AppIntent {
    static let title: LocalizedStringResource = "Adjust AC Temperature Step"
    static let description = IntentDescription("Makes your GREE AC cooler or warmer by 1 to 5°C.")
    static let openAppWhenRun = false

    @Parameter(title: "Direction")
    var direction: TemperatureStepDirection

    @Parameter(title: "Degrees (°C)", default: 1, inclusiveRange: (1, 5))
    var degrees: Int

    static var parameterSummary: some ParameterSummary {
        Summary("Make AC \(\.$direction) by \(\.$degrees)°C")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let delta = direction == .cooler ? -degrees : degrees
        if SiriLANRouter.hasBackendURL {
            do {
                let command = direction == .cooler
                    ? "make it cooler by \(degrees) degrees"
                    : "make it warmer by \(degrees) degrees"
                let res = try await BackendAPIClient().executeSiriCommand(command)
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {}
        }
        let statusMap = try await SiriLANRouter.queryLAN()
        let current = statusMap["SetTem"] ?? 24
        let nextTemp = min(30, max(16, current + delta))
        try await SiriLANRouter.sendLAN(opt: ["SetTem", "TemUn", "TemRec"], values: [nextTemp, 0, 0])
        return .result(dialog: "Adjusted GREE AC target temperature to \(nextTemp)°C.")
    }
}

struct CancelACTimerIntent: AppIntent {
    static let title: LocalizedStringResource = "Cancel AC Shutdown Timer"
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let res = try await BackendAPIClient().executeSiriCommand("cancel AC timer")
        return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
    }
}

struct GetACStatusIntent: AppIntent {
    static let title: LocalizedStringResource = "Get AC Status"
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        if SiriLANRouter.hasBackendURL {
            do {
                let res = try await BackendAPIClient().executeSiriCommand("status")
                return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
            } catch {
                // Fall back to direct Wi-Fi LAN query
            }
        }
        let map = try await SiriLANRouter.queryLAN()
        let isOn = map["Pow"] == 1
        let temp = map["SetTem"] ?? 24
        let mode = ACMode(rawValue: map["Mod"] ?? 1)?.label ?? "Cool"
        return .result(dialog: "GREE AC is currently \(isOn ? "ON" : "OFF") at \(temp)°C in \(mode) mode.")
    }
}

struct GreeACShortcutsProvider: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor { .blue }

    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: TurnOnACIntent(),
            phrases: [
                "Turn on AC in \(.applicationName)",
                "Turn on my AC with \(.applicationName)",
                "Start air conditioner in \(.applicationName)",
                "Cool the room in \(.applicationName)"
            ],
            shortTitle: "Turn On AC",
            systemImageName: "power"
        )
        AppShortcut(
            intent: TurnOffACIntent(),
            phrases: [
                "Turn off AC in \(.applicationName)",
                "Turn off my AC with \(.applicationName)",
                "Shut down air conditioner in \(.applicationName)",
                "Stop AC in \(.applicationName)"
            ],
            shortTitle: "Turn Off AC",
            systemImageName: "poweroff"
        )
        AppShortcut(
            intent: SetACTemperatureIntent(),
            phrases: [
                "Set AC temperature in \(.applicationName)",
                "Change AC temperature with \(.applicationName)",
                "Set room temperature in \(.applicationName)"
            ],
            shortTitle: "Set Temperature",
            systemImageName: "thermometer.medium"
        )
        AppShortcut(
            intent: TurnOnACForDurationIntent(),
            phrases: [
                "Turn on AC for duration in \(.applicationName)",
                "Run AC with timer in \(.applicationName)",
                "Schedule AC shutdown in \(.applicationName)"
            ],
            shortTitle: "AC Auto-OFF Timer",
            systemImageName: "timer"
        )
        AppShortcut(
            intent: ApplyACPresetIntent(),
            phrases: [
                "Activate AC preset in \(.applicationName)",
                "Sleep mode AC in \(.applicationName)",
                "Quick cool AC in \(.applicationName)",
                "Eco chill AC in \(.applicationName)"
            ],
            shortTitle: "AC Presets",
            systemImageName: "sparkles"
        )
        AppShortcut(
            intent: SetACModeIntent(),
            phrases: [
                "Set AC mode in \(.applicationName)",
                "Switch AC mode with \(.applicationName)"
            ],
            shortTitle: "Set AC Mode",
            systemImageName: "snowflake"
        )
        AppShortcut(
            intent: SetACFanSpeedIntent(),
            phrases: [
                "Set AC fan speed in \(.applicationName)",
                "Change AC fan speed with \(.applicationName)"
            ],
            shortTitle: "Set Fan Speed",
            systemImageName: "wind"
        )
        AppShortcut(
            intent: SetACDisplayLightIntent(),
            phrases: [
                "Toggle AC display light in \(.applicationName)",
                "Turn off AC LED in \(.applicationName)",
                "Turn on AC LED in \(.applicationName)"
            ],
            shortTitle: "AC Display LED",
            systemImageName: "lightbulb"
        )
        AppShortcut(
            intent: CancelACTimerIntent(),
            phrases: [
                "Cancel AC timer in \(.applicationName)",
                "Clear AC shutdown schedule in \(.applicationName)"
            ],
            shortTitle: "Cancel Timer",
            systemImageName: "timer.circle"
        )
        AppShortcut(
            intent: GetACStatusIntent(),
            phrases: [
                "Check AC status in \(.applicationName)",
                "Is the AC on in \(.applicationName)",
                "What is the AC temperature in \(.applicationName)"
            ],
            shortTitle: "AC Status",
            systemImageName: "info.circle"
        )
    }
}
