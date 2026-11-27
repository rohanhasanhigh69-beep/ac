import Foundation
import Network

enum GreeLANError: LocalizedError {
    case notConfigured
    case timeout
    case invalidResponse(String)

    var errorDescription: String? {
        switch self {
        case .notConfigured:
            return "LAN IP, MAC, or device AES key is missing."
        case .timeout:
            return "GREE AC did not respond on local Wi-Fi UDP port 7000."
        case .invalidResponse(let msg):
            return msg
        }
    }
}

final class GreeLANClient: Sendable {
    private let port: NWEndpoint.Port = 7000

    static let statusColumns = [
        "Pow", "Mod", "SetTem", "WdSpd", "TemUn", "SwUpDn",
        "Lig", "Quiet", "Tur", "SvSt", "Health", "TemSen"
    ]

    func sendCommand(
        ip: String,
        mac: String,
        deviceKey: String,
        opt: [String],
        values: [Int],
        useCipherV2: Bool = true
    ) async throws {
        let trimmedIP = ip.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedMAC = mac.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: ":", with: "").replacingOccurrences(of: "-", with: "")
        guard !trimmedIP.isEmpty, normalizedMAC.count == 12, deviceKey.count == 16 else {
            throw GreeLANError.notConfigured
        }

        do {
            try await sendCommandAttempt(
                ip: trimmedIP,
                mac: normalizedMAC,
                deviceKey: deviceKey,
                opt: opt,
                values: values,
                useCipherV2: useCipherV2
            )
        } catch let primaryErr {
            do {
                try await sendCommandAttempt(
                    ip: trimmedIP,
                    mac: normalizedMAC,
                    deviceKey: deviceKey,
                    opt: opt,
                    values: values,
                    useCipherV2: !useCipherV2
                )
            } catch {
                throw primaryErr
            }
        }
    }

    private func sendCommandAttempt(
        ip: String,
        mac: String,
        deviceKey: String,
        opt: [String],
        values: [Int],
        useCipherV2: Bool
    ) async throws {
        let payloadDict: [String: Any] = [
            "t": "cmd",
            "mac": mac,
            "opt": opt,
            "p": values,
        ]

        var envelope: [String: Any] = [
            "cid": "app",
            "i": 0,
            "t": "pack",
            "uid": 0,
            "tcid": mac,
        ]

        if useCipherV2 {
            let sealed = try GreeCrypto.encryptAES128GCM(jsonObject: payloadDict, key: deviceKey)
            envelope["pack"] = sealed.pack
            envelope["tag"] = sealed.tag
        } else {
            envelope["pack"] = try GreeCrypto.encryptAES128ECB(jsonObject: payloadDict, key: deviceKey)
        }

        let response = try await sendUDP(ip: ip, payload: envelope)
        guard let respPack = response["pack"] as? String else {
            throw GreeLANError.invalidResponse("Missing encrypted pack in AC response.")
        }
        let decrypted: [String: Any]
        if let respTag = response["tag"] as? String, !respTag.isEmpty {
            decrypted = try GreeCrypto.decryptAES128GCM(base64Pack: respPack, base64Tag: respTag, key: deviceKey)
        } else {
            decrypted = try GreeCrypto.decryptAES128ECB(base64Pack: respPack, key: deviceKey)
        }
        let code = decrypted["r"] as? Int
        let respType = decrypted["t"] as? String
        let isSuccess = (code == 200) || (respType == "res" && code == nil)
        guard isSuccess else {
            throw GreeLANError.invalidResponse("AC returned status \(code.map(String.init) ?? "unknown").")
        }
    }

    func queryStatus(
        ip: String,
        mac: String,
        deviceKey: String,
        useCipherV2: Bool = true
    ) async throws -> [String: Int] {
        let trimmedIP = ip.trimmingCharacters(in: .whitespacesAndNewlines)
        let normalizedMAC = mac.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: ":", with: "").replacingOccurrences(of: "-", with: "")
        guard !trimmedIP.isEmpty, normalizedMAC.count == 12, deviceKey.count == 16 else {
            throw GreeLANError.notConfigured
        }

        do {
            return try await queryStatusAttempt(ip: trimmedIP, mac: normalizedMAC, deviceKey: deviceKey, useCipherV2: useCipherV2)
        } catch let primaryErr {
            do {
                return try await queryStatusAttempt(ip: trimmedIP, mac: normalizedMAC, deviceKey: deviceKey, useCipherV2: !useCipherV2)
            } catch {
                throw primaryErr
            }
        }
    }

    private func queryStatusAttempt(
        ip: String,
        mac: String,
        deviceKey: String,
        useCipherV2: Bool
    ) async throws -> [String: Int] {
        let payloadDict: [String: Any] = [
            "t": "status",
            "cols": Self.statusColumns,
            "mac": mac,
        ]

        var envelope: [String: Any] = [
            "cid": "app",
            "i": 0,
            "t": "pack",
            "uid": 0,
            "tcid": mac,
        ]

        if useCipherV2 {
            let sealed = try GreeCrypto.encryptAES128GCM(jsonObject: payloadDict, key: deviceKey)
            envelope["pack"] = sealed.pack
            envelope["tag"] = sealed.tag
        } else {
            envelope["pack"] = try GreeCrypto.encryptAES128ECB(jsonObject: payloadDict, key: deviceKey)
        }

        let response = try await sendUDP(ip: ip, payload: envelope)
        guard let respPack = response["pack"] as? String else {
            throw GreeLANError.invalidResponse("Missing encrypted pack in AC status response.")
        }
        let decrypted: [String: Any]
        if let respTag = response["tag"] as? String, !respTag.isEmpty {
            decrypted = try GreeCrypto.decryptAES128GCM(base64Pack: respPack, base64Tag: respTag, key: deviceKey)
        } else {
            decrypted = try GreeCrypto.decryptAES128ECB(base64Pack: respPack, key: deviceKey)
        }
        guard let cols = decrypted["cols"] as? [String],
              let dat = decrypted["dat"] as? [Int] else {
            throw GreeLANError.invalidResponse("AC status response missing cols/dat.")
        }
        var map: [String: Int] = [:]
        for (idx, col) in cols.enumerated() where idx < dat.count {
            map[col] = dat[idx]
        }
        return map
    }

    private func sendUDP(ip: String, payload: [String: Any]) async throws -> [String: Any] {
        let data = try JSONSerialization.data(withJSONObject: payload, options: [])
        let host = NWEndpoint.Host(ip)
        let connection = NWConnection(host: host, port: port, using: .udp)

        return try await withCheckedThrowingContinuation { continuation in
            let lock = NSLock()
            var finished = false

            func complete(_ result: Result<[String: Any], Error>) {
                lock.lock()
                defer { lock.unlock() }
                guard !finished else { return }
                finished = true
                connection.cancel()
                continuation.resume(with: result)
            }

            DispatchQueue.global().asyncAfter(deadline: .now() + 2.5) {
                complete(.failure(GreeLANError.timeout))
            }

            connection.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    connection.send(content: data, completion: .contentProcessed { sendErr in
                        if let sendErr {
                            complete(.failure(sendErr))
                            return
                        }
                        connection.receiveMessage { content, _, _, recvErr in
                            if let recvErr {
                                complete(.failure(recvErr))
                                return
                            }
                            guard let content,
                                  let json = try? JSONSerialization.jsonObject(with: content) as? [String: Any] else {
                                complete(.failure(GreeLANError.invalidResponse("Invalid JSON from AC.")))
                                return
                            }
                            complete(.success(json))
                        }
                    })
                case .failed(let err):
                    complete(.failure(err))
                default:
                    break
                }
            }
            connection.start(queue: .global(qos: .userInitiated))
        }
    }
}
