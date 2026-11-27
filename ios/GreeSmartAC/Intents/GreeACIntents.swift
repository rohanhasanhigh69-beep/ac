import AppIntents
import Foundation

struct TurnOnACIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn On AC"
    static let description = IntentDescription("Turns on your GREE GS-18XZNA3V/I air conditioner.")
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = BackendAPIClient()
        let res = try await client.executeSiriCommand("turn on AC")
        return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
    }
}

struct TurnOffACIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn Off AC"
    static let description = IntentDescription("Turns off your GREE AC and cancels any pending shutdown timer.")
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = BackendAPIClient()
        let res = try await client.executeSiriCommand("turn off AC")
        return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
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
        let client = BackendAPIClient()
        let res = try await client.executeSiriCommand("set AC temperature to \(temperature) degrees")
        return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
    }
}

struct TurnOnACForDurationIntent: AppIntent {
    static let title: LocalizedStringResource = "Turn On AC for Duration"
    static let description = IntentDescription(
        "Immediately turns on your GREE AC and schedules an automatic backend shutdown after the specified minutes or hours."
    )
    static let openAppWhenRun = false

    @Parameter(title: "Duration", inclusiveRange: (1, 1440))
    var durationValue: Int

    @Parameter(title: "Unit", default: .minutes)
    var unit: DurationUnit

    static var parameterSummary: some ParameterSummary {
        Summary("Turn on AC for \(\.$durationValue) \(\.$unit)")
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let seconds = unit == .hours ? durationValue * 3600 : durationValue * 60
        let unitLabel = unit == .hours
            ? (durationValue == 1 ? "hour" : "hours")
            : (durationValue == 1 ? "minute" : "minutes")

        let client = BackendAPIClient()
        let response = try await client.createTimer(
            durationSeconds: seconds,
            label: "Siri Auto-OFF (\(durationValue) \(unitLabel))",
            turnOnAc: true
        )

        let offTimeString: String
        if let offDate = response.timer.scheduledOffDate {
            offTimeString = offDate.formatted(date: .omitted, time: .shortened)
        } else {
            offTimeString = response.timer.scheduledOffAt
        }

        return .result(
            dialog: "GREE AC is on and scheduled to turn off automatically in \(durationValue) \(unitLabel) at \(offTimeString)."
        )
    }
}

struct SetACModeIntent: AppIntent {
    static let title: LocalizedStringResource = "Set AC Operating Mode"
    static let openAppWhenRun = false

    @Parameter(title: "Mode")
    var mode: ACMode

    @Parameter(title: "Fan Speed", default: .auto)
    var fanSpeed: FanSpeed

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = BackendAPIClient()
        _ = try await client.controlAC(patch: [
            "mode": mode.rawValue,
            "fanSpeed": fanSpeed.rawValue,
        ])
        return .result(dialog: "Set GREE AC to \(mode.label) mode with \(fanSpeed.label) fan speed.")
    }
}

struct CancelACTimerIntent: AppIntent {
    static let title: LocalizedStringResource = "Cancel AC Shutdown Timer"
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = BackendAPIClient()
        let res = try await client.executeSiriCommand("cancel AC timer")
        return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
    }
}

struct GetACStatusIntent: AppIntent {
    static let title: LocalizedStringResource = "Get AC Status"
    static let openAppWhenRun = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let client = BackendAPIClient()
        let res = try await client.executeSiriCommand("status")
        return .result(dialog: IntentDialog(stringLiteral: res.spokenResponse))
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
                "Start air conditioner in \(.applicationName)"
            ],
            shortTitle: "Turn On AC",
            systemImageName: "power"
        )
        AppShortcut(
            intent: TurnOffACIntent(),
            phrases: [
                "Turn off AC in \(.applicationName)",
                "Turn off my AC with \(.applicationName)",
                "Shut down air conditioner in \(.applicationName)"
            ],
            shortTitle: "Turn Off AC",
            systemImageName: "poweroff"
        )
        AppShortcut(
            intent: SetACTemperatureIntent(),
            phrases: [
                "Set AC temperature in \(.applicationName)",
                "Change AC temperature with \(.applicationName)"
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
                "What is the AC temperature in \(.applicationName)"
            ],
            shortTitle: "AC Status",
            systemImageName: "snowflake"
        )
    }
}
