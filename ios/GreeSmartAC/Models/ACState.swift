import AppIntents
import Foundation

enum ACMode: Int, Codable, CaseIterable, Identifiable, AppEnum, Sendable {
    case auto = 0
    case cool = 1
    case dry = 2
    case fan = 3
    case heat = 4

    var id: Int { rawValue }

    var label: String {
        switch self {
        case .auto: return "Auto"
        case .cool: return "Cool"
        case .dry: return "Dry"
        case .fan: return "Fan"
        case .heat: return "Heat"
        }
    }

    var symbolName: String {
        switch self {
        case .auto: return "sparkles"
        case .cool: return "snowflake"
        case .dry: return "drop.degreesign"
        case .fan: return "wind"
        case .heat: return "sun.max"
        }
    }

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Operating Mode"
    }

    static var caseDisplayRepresentations: [ACMode: DisplayRepresentation] {
        [
            .auto: "Auto",
            .cool: "Cool",
            .dry: "Dry",
            .fan: "Fan",
            .heat: "Heat",
        ]
    }
}

enum FanSpeed: Int, Codable, CaseIterable, Identifiable, AppEnum, Sendable {
    case auto = 0
    case low = 1
    case mediumLow = 2
    case medium = 3
    case mediumHigh = 4
    case high = 5

    var id: Int { rawValue }

    var label: String {
        switch self {
        case .auto: return "Auto"
        case .low: return "Low"
        case .mediumLow: return "Med-Low"
        case .medium: return "Medium"
        case .mediumHigh: return "Med-High"
        case .high: return "High"
        }
    }

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Fan Speed"
    }

    static var caseDisplayRepresentations: [FanSpeed: DisplayRepresentation] {
        [
            .auto: "Auto",
            .low: "Low",
            .mediumLow: "Medium-Low",
            .medium: "Medium",
            .mediumHigh: "Medium-High",
            .high: "High",
        ]
    }
}

enum DurationUnit: String, Codable, CaseIterable, AppEnum, Sendable {
    case minutes
    case hours

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Duration Unit"
    }

    static var caseDisplayRepresentations: [DurationUnit: DisplayRepresentation] {
        [
            .minutes: "Minutes",
            .hours: "Hours",
        ]
    }
}

enum DisplayLightState: String, Codable, CaseIterable, AppEnum, Sendable {
    case on
    case off

    var label: String {
        switch self {
        case .on: return "On"
        case .off: return "Off"
        }
    }

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Display Light"
    }

    static var caseDisplayRepresentations: [DisplayLightState: DisplayRepresentation] {
        [
            .on: "On",
            .off: "Off",
        ]
    }
}

enum SwingVerticalMode: Int, Codable, CaseIterable, Identifiable, AppEnum, Sendable {
    case `default` = 0
    case full = 1
    case fixedTop = 2
    case fixedUpperMid = 3
    case fixedMid = 4
    case fixedLowerMid = 5
    case fixedBottom = 6

    var id: Int { rawValue }

    var label: String {
        switch self {
        case .default: return "Off"
        case .full: return "Full Swing"
        case .fixedTop: return "Top"
        case .fixedUpperMid: return "Upper-Mid"
        case .fixedMid: return "Middle"
        case .fixedLowerMid: return "Lower-Mid"
        case .fixedBottom: return "Bottom"
        }
    }

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Vertical Swing"
    }

    static var caseDisplayRepresentations: [SwingVerticalMode: DisplayRepresentation] {
        [
            .default: "Off (Default)",
            .full: "Full Swing",
            .fixedTop: "Top",
            .fixedUpperMid: "Upper-Mid",
            .fixedMid: "Middle",
            .fixedLowerMid: "Lower-Mid",
            .fixedBottom: "Bottom",
        ]
    }
}

enum ACPreset: String, Codable, CaseIterable, AppEnum, Sendable {
    case sleepMode
    case quickCool
    case ecoChill
    case turboOn
    case quietOn

    var label: String {
        switch self {
        case .sleepMode: return "Sleep Mode (25°C, Quiet, LED Off)"
        case .quickCool: return "Quick Cool (18°C, Turbo, High Fan)"
        case .ecoChill: return "Eco Chill (26°C, Eco, Auto Fan)"
        case .turboOn: return "Turbo Cooling On"
        case .quietOn: return "Quiet Mode On"
        }
    }

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "AC Preset"
    }

    static var caseDisplayRepresentations: [ACPreset: DisplayRepresentation] {
        [
            .sleepMode: "Sleep Mode (25°C, Quiet, LED Off)",
            .quickCool: "Quick Cool (18°C, Turbo, High Fan)",
            .ecoChill: "Eco Chill (26°C, Eco, Auto Fan)",
            .turboOn: "Turbo Cooling On",
            .quietOn: "Quiet Mode On",
        ]
    }
}

enum TemperatureStepDirection: String, Codable, CaseIterable, AppEnum, Sendable {
    case cooler
    case warmer

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Temperature Step"
    }

    static var caseDisplayRepresentations: [TemperatureStepDirection: DisplayRepresentation] {
        [
            .cooler: "Cooler (-)",
            .warmer: "Warmer (+)",
        ]
    }
}

struct ACState: Codable, Sendable {
    let model: String
    var power: Bool
    var targetTemp: Int
    var indoorTemp: Int?
    var mode: ACMode
    var fanSpeed: FanSpeed
    var swingVertical: Int
    var displayLight: Bool
    var quiet: Bool
    var turbo: Bool
    var eco: Bool
    var health: Bool
    var updatedAt: String
    var lastSyncedVia: String
}

struct ScheduledTimer: Codable, Identifiable, Sendable {
    let id: String
    let label: String
    let durationSeconds: Int
    let createdAt: String
    let scheduledOffAt: String
    let status: String
    let createdBy: String
    let executedAt: String?
    let cancelledAt: String?
    let cancelReason: String?

    var scheduledOffDate: Date? {
        DateParser.parseISO8601(scheduledOffAt)
    }

    var isActive: Bool {
        status == "active"
    }
}

struct DeviceSummary: Codable, Sendable {
    let model: String
    let name: String
    let ip: String
    let mac: String
    let hasLanKey: Bool
    let cipherVersion: String?
    let transportMode: String
    let connectionStatus: String
    let lastConnectedAt: String?
    let lastError: String?
}

struct StatusSnapshotResponse: Codable, Sendable {
    let acState: ACState
    let device: DeviceSummary
    let timers: [ScheduledTimer]
}

struct ACControlResponse: Codable, Sendable {
    let acState: ACState
    let timers: [ScheduledTimer]
    let cancelledTimerCount: Int
}

struct CreateTimerResponse: Codable, Sendable {
    let timer: ScheduledTimer
    let acState: ACState
    let timers: [ScheduledTimer]
}

struct SiriCommandAPIResponse: Codable, Sendable {
    let spokenResponse: String
    let acState: ACState
    let timers: [ScheduledTimer]
}

enum DateParser {
    private static let fractionalFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let basicFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func parseISO8601(_ value: String) -> Date? {
        fractionalFormatter.date(from: value) ?? basicFormatter.date(from: value)
    }
}
