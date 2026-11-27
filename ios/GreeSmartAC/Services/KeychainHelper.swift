import Foundation
import Security

enum KeychainKey: String {
    case backendURL = "com.personal.GreeSmartAC.backendURL"
    case apiBearerToken = "com.personal.GreeSmartAC.apiBearerToken"
    case lanIP = "com.personal.GreeSmartAC.lanIP"
    case lanMAC = "com.personal.GreeSmartAC.lanMAC"
    case lanAESKey = "com.personal.GreeSmartAC.lanAESKey"
    case lanCipherVersion = "com.personal.GreeSmartAC.lanCipherVersion"
}

enum KeychainHelper {
    static func save(_ value: String, for key: KeychainKey) {
        let data = Data(value.utf8)
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key.rawValue,
        ]
        SecItemDelete(query as CFDictionary)

        if value.isEmpty { return }

        let attributes: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key.rawValue,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock,
        ]
        SecItemAdd(attributes as CFDictionary, nil)
    }

    static func read(for key: KeychainKey) -> String {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccount as String: key.rawValue,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else {
            return ""
        }
        return String(data: data, encoding: .utf8) ?? ""
    }
}
