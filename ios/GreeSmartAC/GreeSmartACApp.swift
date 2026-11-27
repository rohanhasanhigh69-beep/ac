import AppIntents
import SwiftUI

@main
struct GreeSmartACApp: App {
    @StateObject private var store = ACStore()

    init() {
        GreeACShortcutsProvider.updateAppShortcutParameters()
    }

    var body: some Scene {
        WindowGroup {
            DashboardView(store: store)
        }
    }
}
