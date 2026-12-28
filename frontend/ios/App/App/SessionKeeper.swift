import Foundation

/// Donde se guarda la llave: el llavero en la app, uno de mentira en `.github/ios/sesion/main.swift`.
protocol KeyStore {
    /// `nil` es que no hay llave. Si no se puede saber, falla.
    func read() throws -> String?
    /// La cambia de una vez: si falla, queda la que había.
    func save(_ key: String) throws
    func wipe() throws
}

/// La sesión de la app. La llave larga no sale de aquí: la web recibe todo lo demás.
///
/// `turn` es el número de sesión: sube al entrar, al salir y al cerrar. Cada petición recuerda con cuál salió, y si
/// al volver ya es otro, su respuesta no toca nada. Se apunta en la propia llamada, no dentro de la tarea.
final class SessionKeeper: @unchecked Sendable {
    enum Route: String { case login, secondStep = "second-step", refresh, logout }
    enum Failure: Error { case offline, keychain, changed }
    struct Answer: @unchecked Sendable {
        let status: Int
        let data: [String: Any]
    }
    typealias Send = (Route, [String: String]) async throws -> Answer

    /// Lo único que cruza a la web (`src/services/appSession.ts`).
    private static let known: Set = ["success", "message", "token", "user", "error", "errors", "ticket", "code"]

    private let store: KeyStore
    /// Existe si el llavero está limpio de otra instalación y ningún borrado se quedó a medias.
    private let mark: URL
    private let send: Send
    private let lock = NSLock()
    private var turn = 0
    private var renewing: Task<Answer, Error>?

    init(store: KeyStore, mark: URL, send: @escaping Send) {
        self.store = store
        self.mark = mark
        self.send = send
    }

    func enter(_ route: Route, _ body: [String: String]) -> Task<Answer, Error> {
        let started = lock.withLock { Result { try prepare(); return turn } }
        return Task {
            let mine = try started.get()
            let answer = try await ask(route, body)
            guard let key = answer.data["refresh"] as? String else {
                try lock.withLock { if turn != mine { throw Failure.changed } }
                return clean(answer)
            }
            do {
                try lock.withLock {
                    if turn != mine { throw Failure.changed }
                    try save(key)
                    next()
                }
            } catch {
                revoke(key)
                throw error
            }
            return clean(answer)
        }
    }

    /// Dos a la vez comparten la misma petición.
    func refresh() -> Task<Answer, Error> {
        lock.withLock {
            if let renewing { return renewing }
            let started = Result { (key: try current(), turn: turn) }
            let task = Task {
                let mine = try started.get()
                guard let key = mine.key else { return Answer(status: 401, data: ["success": false]) }
                let answer = try await askAgain(key, mine.turn)
                return clean(answer)
            }
            if case .success(let mine) = started, mine.key != nil { renewing = task }
            return task
        }
    }

    /// Contesta cuando la llave ya no está en el teléfono. Al servidor se le dice aparte: puede no haber red.
    func logout() -> Task<Answer, Error> {
        let (key, dropped) = lock.withLock { end() }
        return Task {
            if let key { revoke(key) }
            try dropped.get()
            return Answer(status: 200, data: ["success": true])
        }
    }

    /// La web ha terminado la sesión por su cuenta, como al cambiar la contraseña.
    func close() throws {
        let (key, dropped) = lock.withLock { end() }
        if case .failure = dropped, let key { revoke(key) }
        try dropped.get()
    }

    private func askAgain(_ key: String, _ mine: Int) async throws -> Answer {
        let result: Result<Answer, Error>
        do { result = .success(try await ask(.refresh, ["refresh": key])) } catch { result = .failure(error) }
        return try lock.withLock {
            if turn != mine { throw Failure.changed }
            renewing = nil
            let answer = try result.get()
            if let new = answer.data["refresh"] as? String {
                try save(new)
            } else if answer.status == 401 {
                next()
                // Si no se deja borrar, la marca ya no está y se borra antes de volver a usarla.
                try? drop()
            }
            return answer
        }
    }

    private func ask(_ route: Route, _ body: [String: String]) async throws -> Answer {
        let answer: Answer
        do { answer = try await send(route, body) } catch { throw Failure.offline }
        // Un 200 sin llave no es de nuestro servidor.
        if (200..<300).contains(answer.status), answer.data["refresh"] as? String == nil { throw Failure.offline }
        return answer
    }

    private func revoke(_ key: String) {
        Task { _ = try? await send(.logout, ["refresh": key]) }
    }

    private func clean(_ answer: Answer) -> Answer {
        Answer(status: answer.status, data: answer.data.filter { Self.known.contains($0.key) })
    }

    // Lo de abajo, siempre con `lock` echado.

    private func next() {
        turn += 1
        renewing = nil
    }

    /// Si no se deja borrar, devuelve también la llave: solo el servidor puede ya dejarla sin valor.
    private func end() -> (String?, Result<Void, Error>) {
        next()
        let key = try? current()
        return (key, Result { try drop() })
    }

    private func current() throws -> String? {
        try prepare()
        do { return try store.read() } catch { throw Failure.keychain }
    }

    private func save(_ key: String) throws {
        do { try store.save(key) } catch { throw Failure.keychain }
    }

    /// El llavero sobrevive a borrar la app. Sin marca se limpia primero, y se apunta solo si ha salido bien.
    private func prepare() throws {
        if FileManager.default.fileExists(atPath: mark.path) { return }
        do {
            try store.wipe()
            try Data().write(to: mark, options: .atomic)
        } catch { throw Failure.keychain }
    }

    private func drop() throws {
        try? FileManager.default.removeItem(at: mark)
        do { try store.wipe() } catch { throw Failure.keychain }
        try? Data().write(to: mark, options: .atomic)
    }
}
