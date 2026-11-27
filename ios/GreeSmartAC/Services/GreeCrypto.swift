import CommonCrypto
import CryptoKit
import Foundation

enum GreeCryptoError: Error {
    case invalidKeyLength
    case encryptionFailed(CCCryptorStatus)
    case decryptionFailed(CCCryptorStatus)
    case invalidUTF8
}

enum GreeCrypto {
    static let genericAESKey = "a3K8Bx%2r8Y7#xDh"
    static let genericV2AESKey = "{yxAHAY_Lm6pbC/<"
    static let v2Nonce = Data([0x54, 0x40, 0x78, 0x44, 0x49, 0x67, 0x5A, 0x51, 0x6C, 0x5E, 0x63, 0x13])
    static let v2AAD = Data("qualcomm-test".utf8)

    static func encryptAES128ECB(jsonObject: [String: Any], key: String = genericAESKey) throws -> String {
        let keyData = Data(key.utf8)
        guard keyData.count == kCCKeySizeAES128 else {
            throw GreeCryptoError.invalidKeyLength
        }
        let plainData = try JSONSerialization.data(withJSONObject: jsonObject, options: [])
        let bufferSize = plainData.count + kCCBlockSizeAES128
        var outBuffer = [UInt8](repeating: 0, count: bufferSize)
        var numBytesEncrypted: size_t = 0

        let status = keyData.withUnsafeBytes { keyBytes in
            plainData.withUnsafeBytes { dataBytes in
                CCCrypt(
                    CCOperation(kCCEncrypt),
                    CCAlgorithm(kCCAlgorithmAES),
                    CCOptions(kCCOptionPKCS7Padding | kCCOptionECBMode),
                    keyBytes.baseAddress,
                    kCCKeySizeAES128,
                    nil,
                    dataBytes.baseAddress,
                    plainData.count,
                    &outBuffer,
                    bufferSize,
                    &numBytesEncrypted
                )
            }
        }

        guard status == kCCSuccess else {
            throw GreeCryptoError.encryptionFailed(status)
        }
        return Data(outBuffer.prefix(numBytesEncrypted)).base64EncodedString()
    }

    static func decryptAES128ECB(base64Pack: String, key: String = genericAESKey) throws -> [String: Any] {
        let keyData = Data(key.utf8)
        guard keyData.count == kCCKeySizeAES128,
              let cipherData = Data(base64Encoded: base64Pack) else {
            throw GreeCryptoError.invalidKeyLength
        }

        let bufferSize = cipherData.count + kCCBlockSizeAES128
        var outBuffer = [UInt8](repeating: 0, count: bufferSize)
        var numBytesDecrypted: size_t = 0

        let status = keyData.withUnsafeBytes { keyBytes in
            cipherData.withUnsafeBytes { dataBytes in
                CCCrypt(
                    CCOperation(kCCDecrypt),
                    CCAlgorithm(kCCAlgorithmAES),
                    CCOptions(kCCOptionPKCS7Padding | kCCOptionECBMode),
                    keyBytes.baseAddress,
                    kCCKeySizeAES128,
                    nil,
                    dataBytes.baseAddress,
                    cipherData.count,
                    &outBuffer,
                    bufferSize,
                    &numBytesDecrypted
                )
            }
        }

        guard status == kCCSuccess else {
            throw GreeCryptoError.decryptionFailed(status)
        }
        let decryptedData = Data(outBuffer.prefix(numBytesDecrypted))
        guard let object = try JSONSerialization.jsonObject(with: decryptedData) as? [String: Any] else {
            throw GreeCryptoError.invalidUTF8
        }
        return object
    }

    static func encryptAES128GCM(jsonObject: [String: Any], key: String = genericV2AESKey) throws -> (pack: String, tag: String) {
        let keyData = Data(key.utf8)
        guard keyData.count == 16 else {
            throw GreeCryptoError.invalidKeyLength
        }
        let plainData = try JSONSerialization.data(withJSONObject: jsonObject, options: [])
        let symKey = SymmetricKey(data: keyData)
        let nonce = try AES.GCM.Nonce(data: v2Nonce)
        let sealed = try AES.GCM.seal(plainData, using: symKey, nonce: nonce, authenticating: v2AAD)
        return (
            pack: sealed.ciphertext.base64EncodedString(),
            tag: sealed.tag.base64EncodedString()
        )
    }

    static func decryptAES128GCM(base64Pack: String, base64Tag: String, key: String = genericV2AESKey) throws -> [String: Any] {
        let keyData = Data(key.utf8)
        guard keyData.count == 16,
              let cipherData = Data(base64Encoded: base64Pack),
              let tagData = Data(base64Encoded: base64Tag) else {
            throw GreeCryptoError.invalidKeyLength
        }
        let symKey = SymmetricKey(data: keyData)
        let nonce = try AES.GCM.Nonce(data: v2Nonce)
        let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: cipherData, tag: tagData)
        let plainData = try AES.GCM.open(box, using: symKey, authenticating: v2AAD)
        guard let object = try JSONSerialization.jsonObject(with: plainData) as? [String: Any] else {
            throw GreeCryptoError.invalidUTF8
        }
        return object
    }
}
