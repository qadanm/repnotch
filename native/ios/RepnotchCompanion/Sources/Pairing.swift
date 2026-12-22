// Secure pairing URL parsing, host policy and a minimal bearer-token client for
// the optional self-hosted Repnotch companion API. The client never sends
// cookies, refuses redirects (so a bearer token can never be forwarded to
// another origin), and requires verified HTTPS except for loopback simulator
// development builds.
import Foundation

enum CompanionError: LocalizedError, Equatable {
    case invalidHost(String)
    case insecureHost
    case invalidPairingLink
    case invalidResponse
    case server(status: Int, message: String)
    case conflict(String)
    case unauthorized
    case bodyMassDisabled
    case certificate
    case offline
    case missingToken

    var errorDescription: String? {
        switch self {
        case .invalidHost(let why): return "Host URL is invalid: \(why)"
        case .insecureHost: return "Use a verified HTTPS host. Plain HTTP is allowed only for localhost in development builds."
        case .invalidPairingLink: return "That pairing link or code is not valid."
        case .invalidResponse: return "The server answered with an unexpected response."
        case .server(let status, let message): return "Server refused the request (\(status)): \(message)"
        case .conflict(let message): return message
        case .unauthorized: return "This paired device was revoked or its token is no longer valid. Pair again from Repnotch settings."
        case .bodyMassDisabled: return "Body mass import is not enabled for this paired device."
        case .certificate: return "Could not verify the host certificate. Check the HTTPS URL and try again."
        case .offline: return "Could not reach the host. Check your connection; queued items stay on this device."
        case .missingToken: return "No device token found. Pair this companion first."
        }
    }
}

struct PairingLink: Equatable {
    let host: URL
    let challenge: String

    /// Parses `repnotch://pair?host=<https URL>&challenge=<one-time secret>`.
    static func parse(_ raw: String) -> PairingLink? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let components = URLComponents(string: trimmed),
              components.scheme?.lowercased() == "repnotch",
              components.host?.lowercased() == "pair"
        else { return nil }
        let items = components.queryItems ?? []
        guard let hostValue = items.first(where: { $0.name == "host" })?.value,
              let challenge = items.first(where: { $0.name == "challenge" })?.value,
              challenge.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil,
              let host = try? HostPolicy.normalizedHost(hostValue)
        else { return nil }
        return PairingLink(host: host, challenge: challenge)
    }
}

enum HostPolicy {
    private static let loopbackHosts: Set<String> = ["localhost", "127.0.0.1", "::1", "[::1]"]

    static func isLoopback(_ host: String?) -> Bool {
        guard let host = host?.lowercased() else { return false }
        return loopbackHosts.contains(host)
    }

    /// Normalizes user input to a base URL and enforces transport rules:
    /// - HTTPS with a host and no embedded credentials/query/fragment;
    /// - plain HTTP is accepted only for loopback hosts in DEBUG builds.
    static func normalizedHost(_ input: String) throws -> URL {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { throw CompanionError.invalidHost("enter a host") }
        let candidate = trimmed.contains("://") ? trimmed : "https://\(trimmed)"
        guard let components = URLComponents(string: candidate),
              let scheme = components.scheme?.lowercased(),
              let host = components.host, !host.isEmpty
        else { throw CompanionError.invalidHost("expected https://host") }
        guard components.user == nil, components.password == nil else {
            throw CompanionError.invalidHost("credentials must not be embedded in the URL")
        }
        guard components.query == nil, components.fragment == nil else {
            throw CompanionError.invalidHost("remove the query string or fragment")
        }
        if scheme == "https" {
            // allowed on every build
        } else if scheme == "http" && isLoopback(host) {
            #if DEBUG
            // loopback simulator development only
            #else
            throw CompanionError.insecureHost
            #endif
        } else {
            throw CompanionError.insecureHost
        }
        var normalized = URLComponents()
        normalized.scheme = scheme
        normalized.host = components.host
        normalized.port = components.port
        let path = components.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        normalized.path = path.isEmpty ? "" : "/\(path)"
        guard let url = normalized.url else { throw CompanionError.invalidHost("could not build URL") }
        return url
    }
}

final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        // Never follow a redirect with a bearer token or pairing request.
        completionHandler(nil)
    }
}

struct PairingDevice: Codable, Equatable, Sendable {
    let id: String
    let name: String
    let sourceId: String
    let tokenLast4: String
    let scopes: [String]
    let bodyMassOptIn: Bool
    let createdAt: String
    let lastUsedAt: String?
}

struct PairingGrant: Codable, Equatable, Sendable {
    let token: String
    let device: PairingDevice
    let scopes: [String]
}

struct PairingConfig: Codable, Equatable, Sendable {
    let host: String
    let sourceId: UUID
    let deviceId: String
    let deviceName: String
    let tokenLast4: String
    let bodyMassOptIn: Bool
    let pairedAt: Date
}

struct NativeReceipt: Codable, Equatable, Sendable {
    let operationId: String
    let kind: String
    let status: String
    let reason: String?
    let sessionId: String?
    let bodyweightEntryId: String?
    let fingerprint: String
    let createdAt: String
}

struct NativeEventResponse: Codable, Equatable, Sendable {
    let receipt: NativeReceipt
    let duplicate: Bool
}

private struct PairRequest: Encodable {
    let challenge: String?
    let code: String?
    let sourceId: String
    let deviceName: String
    let bodyMassOptIn: Bool
}

private struct EventEnvelope: Encodable {
    let event: HealthEvent
}

private struct ReceiptEnvelope: Decodable {
    let receipt: NativeReceipt
}

private struct ErrorBody: Decodable {
    let error: String?
}

struct CompanionClient {
    var timeout: TimeInterval = 25

    private func makeSession() -> (URLSession, NoRedirectDelegate) {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        configuration.timeoutIntervalForRequest = timeout
        configuration.timeoutIntervalForResource = timeout
        configuration.tlsMinimumSupportedProtocolVersion = .TLSv12
        let delegate = NoRedirectDelegate()
        let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
        return (session, delegate)
    }

    private func endpoint(host: String, path: String) throws -> URL {
        guard let base = URL(string: host) else { throw CompanionError.invalidHost("bad host") }
        return base.appendingPathComponent(path)
    }

    private func perform(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (session, delegate) = makeSession()
        defer { session.finishTasksAndInvalidate() }
        do {
            let (data, response) = try await session.data(for: request, delegate: delegate)
            guard let http = response as? HTTPURLResponse else { throw CompanionError.invalidResponse }
            return (data, http)
        } catch let error as URLError {
            switch error.code {
            case .serverCertificateUntrusted, .serverCertificateHasBadDate,
                 .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid,
                 .clientCertificateRejected, .clientCertificateRequired:
                throw CompanionError.certificate
            case .cancelled:
                throw CancellationError()
            default:
                throw CompanionError.offline
            }
        }
    }

    private func decodeServerError(_ data: Data, status: Int) -> CompanionError {
        let message = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error ?? "Request failed"
        if status == 401 { return .unauthorized }
        if status == 403 && message.localizedCaseInsensitiveContains("body mass") {
            return .bodyMassDisabled
        }
        if status == 409 { return .conflict(message) }
        return .server(status: status, message: message)
    }

    func exchange(
        host: URL,
        challenge: String?,
        code: String?,
        sourceId: UUID,
        deviceName: String,
        bodyMassOptIn: Bool
    ) async throws -> PairingGrant {
        guard let hostString = Optional(host.absoluteString), !hostString.isEmpty else {
            throw CompanionError.invalidHost("missing host")
        }
        var request = URLRequest(url: try endpoint(host: host.absoluteString, path: "api/native/pair"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        let payload = PairRequest(
            challenge: challenge,
            code: code,
            sourceId: sourceId.uuidString.lowercased(),
            deviceName: deviceName,
            bodyMassOptIn: bodyMassOptIn
        )
        request.httpBody = try JSONEncoder().encode(payload)
        let (data, http) = try await perform(request)
        guard (200..<300).contains(http.statusCode) else {
            throw decodeServerError(data, status: http.statusCode)
        }
        guard let grant = try? JSONDecoder().decode(PairingGrant.self, from: data) else {
            throw CompanionError.invalidResponse
        }
        return grant
    }

    func send(event: HealthEvent, config: PairingConfig, token: String) async throws -> NativeEventResponse {
        var request = URLRequest(url: try endpoint(host: config.host, path: "api/native/health-events"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        request.httpBody = try JSONEncoder().encode(EventEnvelope(event: event))
        let (data, http) = try await perform(request)
        guard (200..<300).contains(http.statusCode) else {
            throw decodeServerError(data, status: http.statusCode)
        }
        guard let result = try? JSONDecoder().decode(NativeEventResponse.self, from: data) else {
            throw CompanionError.invalidResponse
        }
        return result
    }

    func receipt(operationId: UUID, config: PairingConfig, token: String) async throws -> NativeReceipt {
        let path = "api/native/receipts/\(operationId.uuidString.lowercased())"
        var request = URLRequest(url: try endpoint(host: config.host, path: path))
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        let (data, http) = try await perform(request)
        guard (200..<300).contains(http.statusCode) else {
            throw decodeServerError(data, status: http.statusCode)
        }
        guard let envelope = try? JSONDecoder().decode(ReceiptEnvelope.self, from: data) else {
            throw CompanionError.invalidResponse
        }
        return envelope.receipt
    }

    func revokeSelf(config: PairingConfig, token: String) async throws {
        var request = URLRequest(url: try endpoint(host: config.host, path: "api/native/device"))
        request.httpMethod = "DELETE"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        let (data, http) = try await perform(request)
        guard (200..<300).contains(http.statusCode) else {
            throw decodeServerError(data, status: http.statusCode)
        }
    }
}
