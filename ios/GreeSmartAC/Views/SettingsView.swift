import AppIntents
import SwiftUI

struct SettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ACStore

    @State private var backendURL = KeychainHelper.read(for: .backendURL)
    @State private var apiToken = KeychainHelper.read(for: .apiBearerToken)
    @State private var lanIP = KeychainHelper.read(for: .lanIP)
    @State private var lanMAC = KeychainHelper.read(for: .lanMAC)
    @State private var lanKey = KeychainHelper.read(for: .lanAESKey)
    @State private var savedBanner = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://your-controller.example.com", text: $backendURL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("iOS Bearer Token (from Web Console)", text: $apiToken)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } header: {
                    Text("Remote Controller Backend (Mobile Data & Persistent Timers)")
                } footer: {
                    Text("Stored securely in iOS Keychain. Required for Siri commands and 5-hour/6-hour auto-OFF execution when the app is closed.")
                }

                Section {
                    TextField("AC Local IP (e.g. 192.168.1.45)", text: $lanIP)
                        .keyboardType(.decimalPad)
                    TextField("AC MAC (12 hex chars)", text: $lanMAC)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("16-char AES Key", text: $lanKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } header: {
                    Text("Direct Home Wi-Fi LAN UDP (Optional Fast Path)")
                }

                Section("Siri & Apple Shortcuts") {
                    ShortcutsLink()
                }

                if savedBanner {
                    Section {
                        Label("Saved securely to iOS Keychain", systemImage: "checkmark.seal.fill")
                            .foregroundStyle(.green)
                    }
                }
            }
            .navigationTitle("Connection & Keychain")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        KeychainHelper.save(backendURL, for: .backendURL)
                        KeychainHelper.save(apiToken, for: .apiBearerToken)
                        KeychainHelper.save(lanIP, for: .lanIP)
                        KeychainHelper.save(lanMAC, for: .lanMAC)
                        KeychainHelper.save(lanKey, for: .lanAESKey)
                        savedBanner = true
                        Task { await store.refresh() }
                    }
                }
            }
        }
    }
}
