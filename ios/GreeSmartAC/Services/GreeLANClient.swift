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

    func sendCommand(
        ip: String,
        mac: String,
        deviceKey: String,
        opt: [String],
        values: [Int],
        useCipherV2: Bool = false
    ) async throws {
        guard !ip.isEmpty, !mac.isEmpty, deviceKey.count == 16 else {
            throw GreeLANError.notConfigured
        }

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
        if let respTag = response["tag"] as? String {
            decrypted = try GreeCrypto.decryptAES128GCM(base64Pack: respPack, base64Tag: respTag, key: deviceKey)
        } else {
            decrypted = try GreeCrypto.decryptAES128ECB(base64Pack: respPack, key: deviceKey)
        }
        guard let code = decrypted["r"] as? Int, code == 200 else {
            throw GreeLANError.invalidResponse("AC returned non-200 status.")
        }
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
