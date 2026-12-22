// Keychain credential storage for the optional companion. The bearer token is
// never stored alone: it lives in one generic-password item together with the
// verified server instance, account binding, device registration and epoch it
// belongs to. Accessibility is when-unlocked-this-device-only; nothing is
// written to UserDefaults, files or logs.
import Foundation
import Security

struct VerifiedBinding: Codable, Equatable, Sendable {
    let origin: String
    let instanceId: String
    let accountBinding: String
    let deviceId: String
    let epoch: Int
}

struct StoredCredential: Codable, Equatable, Sendable {
    let token: String
    let binding: VerifiedBinding
    let sourceId: UUID
    let accountLabel: String
    let deviceName: String
    let tokenLast4: String
    let bodyMassOptIn: Bool
    let pairedAt: Date
}

enum KeychainStore {
    private static let service = "app.repnotch.companion"
    private static let account = "device-credential-v2"

    private static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .millisecondsSince1970
        return encoder
    }

    private static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .millisecondsSince1970
        return decoder
    }

    @discardableResult
    static func saveCredential(_ credential: StoredCredential) -> Bool {
        guard let data = try? encoder().encode(credential) else { return false }
        deleteCredential()
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]
        return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
    }

    static func readCredential() -> StoredCredential? {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return try? decoder().decode(StoredCredential.self, from: data)
    }

    static func deleteCredential() {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        SecItemDelete(query as CFDictionary)
    }
}
