import Capacitor
import Security
import UIKit

/// Lo que la web pide a `SessionKeeper` (`src/services/appSession.ts`). Capacitor llama de una en una y en orden.
@objc(AppSessionPlugin)
final class AppSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "AppSessionPlugin"
    let jsName = "AppSession"
    let pluginMethods: [CAPPluginMethod] = ["login", "secondStep", "refresh", "logout", "close"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private var ready: SessionKeeper?

    /// Si falla no se guarda nada: la siguiente llamada lo vuelve a intentar.
    private func keeper() throws -> SessionKeeper {
        if let ready { return ready }
        // La dirección va dentro de la app (`capacitor.config.ts`): la web no puede mandar la llave a otro sitio.
        guard let server = getConfig().getString("server").flatMap(URL.init(string:)),
            let folder = try? FileManager.default.url(
                for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        else { throw SessionKeeper.Failure.keychain }
        let made = SessionKeeper(
            store: Keychain(), mark: folder.appendingPathComponent("llavero-listo"), send: SessionServer(server).send)
        ready = made
        return made
    }

    /// Al fallar cruza solo un código: el error de iOS puede llevar la petición dentro.
    private func answer(
        _ call: CAPPluginCall, _ ask: (SessionKeeper) -> Task<SessionKeeper.Answer, Error>
    ) {
        let asked: Task<SessionKeeper.Answer, Error>
        do { asked = ask(try keeper()) } catch { return fail(call, error) }
        Task {
            await awake {
                do {
                    let answer = try await asked.value
                    call.resolve(["status": answer.status, "data": answer.data])
                } catch {
                    self.fail(call, error)
                }
            }
        }
    }

    private func fail(_ call: CAPPluginCall, _ error: Error) {
        let code: String
        switch error as? SessionKeeper.Failure {
        case .changed: code = "SESSION_CHANGED"
        case .keychain: code = "KEYCHAIN"
        case .offline, nil: code = "OFFLINE"
        }
        call.reject("No se ha podido con la sesión", code)
    }

    @objc func login(_ call: CAPPluginCall) {
        let body = ["email": call.getString("email", ""), "password": call.getString("password", "")]
        answer(call) { $0.enter(.login, body) }
    }

    @objc func secondStep(_ call: CAPPluginCall) {
        let body = ["ticket": call.getString("ticket", ""), "code": call.getString("code", "")]
        answer(call) { $0.enter(.secondStep, body) }
    }

    @objc func refresh(_ call: CAPPluginCall) { answer(call) { $0.refresh() } }

    @objc func logout(_ call: CAPPluginCall) { answer(call) { $0.logout() } }

    @objc func close(_ call: CAPPluginCall) {
        do {
            try keeper().close()
            call.resolve()
        } catch {
            fail(call, error)
        }
    }
}

/// Pide a iOS que no pare la app hasta acabar, aunque se salga de ella: la llave nueva tiene que quedar guardada.
private func awake<T>(_ work: () async throws -> T) async rethrows -> T {
    let id = await MainActor.run {
        var id = UIBackgroundTaskIdentifier.invalid
        id = UIApplication.shared.beginBackgroundTask(withName: "sesion") { UIApplication.shared.endBackgroundTask(id) }
        return id
    }
    defer { Task { @MainActor in UIApplication.shared.endBackgroundTask(id) } }
    return try await work()
}

/// Las cuatro rutas de sesión de la app (`backend/src/routes/appSession.ts`), sin cookies ni nada guardado en disco.
private final class SessionServer: NSObject, URLSessionTaskDelegate {
    private let base: URL
    private lazy var session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCache = nil
        config.urlCredentialStorage = nil
        // Menos de lo que iOS deja seguir a una app que ya no se ve.
        config.timeoutIntervalForResource = 20
        return URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }()

    init(_ server: URL) {
        base = server.appendingPathComponent("auth/app")
        super.init()
        _ = session
    }

    func send(_ route: SessionKeeper.Route, _ body: [String: String]) async throws -> SessionKeeper.Answer {
        var request = URLRequest(url: base.appendingPathComponent(route.rawValue))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("XMLHttpRequest", forHTTPHeaderField: "X-Requested-With")
        request.setValue("capacitor://localhost", forHTTPHeaderField: "Origin")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let ready = request
        return try await awake {
            let (data, response) = try await session.data(for: ready)
            guard let status = (response as? HTTPURLResponse)?.statusCode else { throw URLError(.badServerResponse) }
            let fields = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            return SessionKeeper.Answer(status: status, data: fields ?? [:])
        }
    }

    /// La llave no sigue a nadie a otra dirección.
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

/// Una sola llave, que no sale de este teléfono ni en las copias. Se puede leer con la pantalla bloqueada, pero no
/// antes de desbloquearlo la primera vez tras encenderlo.
private struct Keychain: KeyStore {
    private struct Unavailable: Error {}
    private let item: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "sesion", kSecAttrAccount: "renovar",
    ]

    func read() throws -> String? {
        var found: CFTypeRef?
        let status = SecItemCopyMatching(item.merging([kSecReturnData: true]) { $1 } as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = found as? Data else { throw Unavailable() }
        return String(decoding: data, as: UTF8.self)
    }

    func save(_ key: String) throws {
        let new: [CFString: Any] = [
            kSecValueData: Data(key.utf8), kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        var status = SecItemUpdate(item as CFDictionary, new as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(item.merging(new) { $1 } as CFDictionary, nil) }
        guard status == errSecSuccess else { throw Unavailable() }
    }

    func wipe() throws {
        let status = SecItemDelete(item as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Unavailable() }
    }
}
