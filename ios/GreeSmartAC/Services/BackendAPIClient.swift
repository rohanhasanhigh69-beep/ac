import Foundation

enum BackendAPIError: LocalizedError {
    case missingBackendURL
    case httpError(Int, String)

    var errorDescription: String? {
        switch self {
        case .missingBackendURL:
            return "Configure your Controller Backend URL in Settings."
        case .httpError(let code, let message):
            return "Server error (\(code)): \(message)"
        }
    }
}

final class BackendAPIClient: Sendable {
    private let session: URLSession

    init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 10
        config.waitsForConnectivity = false
        self.session = URLSession(configuration: config)
    }

    private func buildRequest(path: String, method: String, body: [String: Any]? = nil) throws -> URLRequest {
        let baseRaw = KeychainHelper.read(for: .backendURL).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !baseRaw.isEmpty,
              let baseURL = URL(string: baseRaw.hasSuffix("/") ? String(baseRaw.dropLast()) : baseRaw),
              let url = URL(string: path, relativeTo: baseURL) else {
            throw BackendAPIError.missingBackendURL
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        let token = KeychainHelper.read(for: .apiBearerToken)
        if !token.isEmpty {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }

        if let body {
            request.httpBody = try JSONSerialization.data(withJSONObject: body, options: [])
        }
        return request
    }

    private func perform<T: Decodable>(_ request: URLRequest, as type: T.Type) async throws -> T {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw BackendAPIError.httpError(0, "Invalid server response.")
        }
        if !(200...299).contains(http.statusCode) {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
                ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw BackendAPIError.httpError(http.statusCode, msg)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func fetchStatus() async throws -> StatusSnapshotResponse {
        let req = try buildRequest(path: "/api/ac/status", method: "GET")
        return try await perform(req, as: StatusSnapshotResponse.self)
    }

    func controlAC(patch: [String: Any]) async throws -> ACControlResponse {
        var payload = patch
        payload["source"] = "ios_app"
        let req = try buildRequest(path: "/api/ac/control", method: "POST", body: payload)
        return try await perform(req, as: ACControlResponse.self)
    }

    func createTimer(
        durationSeconds: Int,
        label: String?,
        turnOnAc: Bool,
        targetTemp: Int? = nil,
        mode: ACMode? = nil,
        fanSpeed: FanSpeed? = nil,
        displayLight: Bool? = nil,
        source: String = "ios_app"
    ) async throws -> CreateTimerResponse {
        var payload: [String: Any] = [
            "durationSeconds": durationSeconds,
            "turnOnAc": turnOnAc,
            "source": source,
        ]
        if let label { payload["label"] = label }
        if let targetTemp { payload["targetTemp"] = targetTemp }
        if let mode { payload["mode"] = mode.rawValue }
        if let fanSpeed { payload["fanSpeed"] = fanSpeed.rawValue }
        if let displayLight { payload["displayLight"] = displayLight }
        let req = try buildRequest(path: "/api/timers", method: "POST", body: payload)
        return try await perform(req, as: CreateTimerResponse.self)
    }

    func updateTimer(id: String, durationSeconds: Int) async throws -> ScheduledTimer {
        let req = try buildRequest(
            path: "/api/timers/\(id)",
            method: "PATCH",
            body: ["durationSeconds": durationSeconds]
        )
        struct Wrapper: Codable { let timer: ScheduledTimer }
        return try await perform(req, as: Wrapper.self).timer
    }

    func cancelTimer(id: String) async throws {
        let req = try buildRequest(path: "/api/timers/\(id)", method: "DELETE")
        _ = try await session.data(for: req)
    }

    func executeSiriCommand(_ command: String) async throws -> SiriCommandAPIResponse {
        let req = try buildRequest(
            path: "/api/siri/command",
            method: "POST",
            body: ["command": command]
        )
        return try await perform(req, as: SiriCommandAPIResponse.self)
    }
}
