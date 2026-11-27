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
    @State private var lanCipher = KeychainHelper.read(for: .lanCipherVersion).isEmpty
        ? "v2"
        : KeychainHelper.read(for: .lanCipherVersion)
    @State private var savedBanner = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("AC Local IP (e.g. 192.168.0.139)", text: $lanIP)
                        .keyboardType(.decimalPad)
                    TextField("AC MAC (12 hex chars)", text: $lanMAC)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("16-char AES Key", text: $lanKey)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Picker("Protocol Cipher", selection: $lanCipher) {
                        Text("V2 (AES-128-GCM)").tag("v2")
                        Text("V1 (AES-128-ECB)").tag("v1")
                    }
                } header: {
                    Text("Direct Home Wi-Fi LAN UDP (Works with PC Off)")
                } footer: {
                    Text("Controls your GREE AC directly over home 5GHz/2.4GHz Wi-Fi on UDP port 7000 even when your PC is powered off.")
                }

                Section {
                    TextField("https://your-pc.tailxxxx.ts.net (optional)", text: $backendURL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("iOS Bearer Token (from Web Console)", text: $apiToken)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                } header: {
                    Text("Controller Backend (Optional: Timers & Tailscale Remote)")
                } footer: {
                    Text("Stored securely in iOS Keychain. Used for persistent 5h/6h auto-OFF timers and remote control over mobile data when your PC is on.")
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
                        KeychainHelper.save(lanCipher, for: .lanCipherVersion)
                        savedBanner = true
                        Task { await store.refresh() }
                    }
                }
            }
        }
    }
}
