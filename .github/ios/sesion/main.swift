import Foundation

// Prueba de `SessionKeeper` sin simulador, con un llavero y un servidor de mentira (`.github/workflows/ios.yml`).
// El servidor no contesta hasta que la prueba quiere: así se mezclan dos cuentas a propósito.

func check(_ ok: Bool, _ what: String) {
    print("PRUEBA_IOS sesion \(ok ? "bien" : "MAL"): \(what)")
    if !ok { exit(1) }
}

final class FakeStore: KeyStore {
    var key: String?
    var locked = false
    /// Deja leer pero no borrar.
    var stuck = false
    private func open() throws { if locked { throw SessionKeeper.Failure.keychain } }
    func read() throws -> String? { try open(); return key }
    func save(_ new: String) throws { try open(); key = new }
    func wipe() throws { try open(); if stuck { throw SessionKeeper.Failure.keychain }; key = nil }
}

final class FakeServer {
    struct Request {
        let route: SessionKeeper.Route
        let body: [String: String]
        let answer: CheckedContinuation<SessionKeeper.Answer, Error>
    }
    private let lock = NSLock()
    private var requests: [Request] = []

    func send(_ route: SessionKeeper.Route, _ body: [String: String]) async throws -> SessionKeeper.Answer {
        try await withCheckedThrowingContinuation { answer in
            lock.withLock { requests.append(Request(route: route, body: body, answer: answer)) }
        }
    }
    func count() -> Int { lock.withLock { requests.count } }
    /// La siguiente petición de esa ruta, cuando llegue.
    func next(_ route: SessionKeeper.Route) async -> Request {
        for _ in 0..<400 {
            let found: Request? = lock.withLock {
                requests.firstIndex { $0.route == route }.map { requests.remove(at: $0) }
            }
            if let found { return found }
            try? await Task.sleep(nanoseconds: 5_000_000)
        }
        check(false, "el servidor esperaba \(route)")
        fatalError()
    }
}

extension FakeServer.Request {
    func ok(_ refresh: String) {
        answer.resume(returning: .init(status: 200, data: [
            "success": true, "token": "corta-\(refresh)", "refresh": refresh, "otra": "cosa",
        ]))
    }
    func fails(_ status: Int, _ data: [String: Any] = [:]) {
        answer.resume(returning: .init(status: status, data: data))
    }
    func offline() { answer.resume(throwing: SessionKeeper.Failure.offline) }
}

func failure(_ task: Task<SessionKeeper.Answer, Error>) async -> SessionKeeper.Failure? {
    do { _ = try await task.value; return nil } catch { return error as? SessionKeeper.Failure }
}

/// Un teléfono con la app ya abierta alguna vez y, si se dice, una llave guardada.
func phone(_ key: String? = nil, opened: Bool = true) throws -> (SessionKeeper, FakeStore, FakeServer, URL) {
    let mark = FileManager.default.temporaryDirectory.appendingPathComponent("marca-\(UUID().uuidString)")
    if opened { try Data().write(to: mark) }
    let store = FakeStore(), server = FakeServer()
    store.key = key
    return (SessionKeeper(store: store, mark: mark, send: server.send), store, server, mark)
}
// Una petición que no debía salir se quedaría esperando para siempre.
DispatchQueue.global().asyncAfter(deadline: .now() + 30) { check(false, "se ha quedado esperando") }

let ana = ["email": "ana@example.test", "password": "x"]

do {
    let (keeper, store, server, _) = try phone()
    let entering = keeper.enter(.login, ana)
    await server.next(.login).ok("A")
    let answer = try await entering.value
    check(store.key == "A", "entrar guarda la llave")
    check(answer.data["token"] as? String == "corta-A", "la web recibe la suya")
    check(answer.data["refresh"] == nil && answer.data["otra"] == nil, "y nada más que lo conocido")
}
do {
    let (keeper, store, server, _) = try phone("A")
    let one = keeper.refresh(), two = keeper.refresh()
    let request = await server.next(.refresh)
    check(request.body["refresh"] == "A", "renovar usa la llave guardada")
    request.ok("A2")
    let both = [try await one.value, try await two.value].map { $0.data["token"] as? String }
    check(both == ["corta-A2", "corta-A2"] && server.count() == 0, "dos a la vez son una sola petición")
    check(store.key == "A2", "y queda la llave nueva")
    let later = keeper.refresh()
    await server.next(.refresh).ok("A3")
    _ = try await later.value
    check(store.key == "A3", "la siguiente vuelve a pedir")
}
do {
    let (keeper, store, server, _) = try phone("A")
    let late = keeper.refresh()
    let request = await server.next(.refresh)
    let out = try await keeper.logout().value
    check(out.status == 200 && store.key == nil, "salir borra la llave sin esperar al servidor")
    let told = await server.next(.logout)
    check(told.body["refresh"] == "A", "y se lo dice")
    told.offline()
    let entering = keeper.enter(.login, ana)
    await server.next(.login).ok("B")
    _ = try await entering.value
    request.ok("A2")
    check(await failure(late) == .changed && store.key == "B", "lo que llega tarde de A no pisa a B")
}
do {
    let (keeper, store, server, _) = try phone("A")
    let late = keeper.refresh()
    let request = await server.next(.refresh)
    try keeper.close()
    let entering = keeper.enter(.login, ana)
    await server.next(.login).ok("B")
    _ = try await entering.value
    request.fails(401)
    check(await failure(late) == .changed && store.key == "B", "un 401 tardío de A no echa a B")
}
do {
    let (keeper, store, server, _) = try phone("A")
    let entering = keeper.enter(.login, ana)
    let login = await server.next(.login)
    let late = keeper.refresh()
    let request = await server.next(.refresh)
    login.ok("B")
    _ = try await entering.value
    request.ok("A2")
    check(await failure(late) == .changed && store.key == "B", "ni una renovación empezada mientras B entraba")
}
do {
    let (keeper, store, server, _) = try phone()
    let entering = keeper.enter(.secondStep, ["ticket": "t", "code": "1"])
    let request = await server.next(.secondStep)
    _ = try await keeper.logout().value
    request.ok("A")
    check(await failure(entering) == .changed && store.key == nil, "un segundo paso tras salir no abre sesión")
    let revoked = await server.next(.logout)
    check(revoked.body["refresh"] == "A", "y su llave se anula")
    revoked.offline()
}
do {
    for status in [403, 409, 429, 503] {
        let (keeper, store, server, _) = try phone("A")
        let asking = keeper.refresh()
        await server.next(.refresh).fails(status, ["code": "X"])
        let answer = try await asking.value
        check(answer.status == status && answer.data["code"] as? String == "X" && store.key == "A", "un \(status) no borra nada")
    }
    let (keeper, store, server, _) = try phone("A")
    var asking = keeper.refresh()
    await server.next(.refresh).offline()
    check(await failure(asking) == .offline && store.key == "A", "sin red tampoco")
    asking = keeper.refresh()
    await server.next(.refresh).fails(200, ["success": true])
    check(await failure(asking) == .offline && store.key == "A", "ni un 200 sin llave, como el de la wifi de un hotel")
    asking = keeper.refresh()
    await server.next(.refresh).fails(401)
    let ended = try await asking.value
    check(ended.status == 401 && store.key == nil, "solo el 401 la borra")
    asking = keeper.refresh()
    let none = try await asking.value
    check(none.status == 401 && server.count() == 0, "sin llave no se pregunta al servidor")
}
do {
    let (keeper, store, _, mark) = try phone("vieja", opened: false)
    store.locked = true
    check(await failure(keeper.refresh()) == .keychain, "llavero cerrado no es lo mismo que no tener llave")
    check(!FileManager.default.fileExists(atPath: mark.path), "la primera limpieza a medias no se da por hecha")
    store.locked = false
    let answer = try await keeper.refresh().value
    check(answer.status == 401 && store.key == nil, "se repite, y la llave de otra instalación no vale")
    check(FileManager.default.fileExists(atPath: mark.path), "y entonces queda hecha")
}
do {
    let (keeper, store, server, mark) = try phone("A")
    store.locked = true
    check(await failure(keeper.logout()) == .keychain, "si no se puede borrar, salir no dice que sí")
    store.locked = false
    // La app se cierra ahí y se vuelve a abrir.
    let again = SessionKeeper(store: store, mark: mark, send: server.send)
    let answer = try await again.refresh().value
    check(answer.status == 401 && store.key == nil, "y se borra antes de volver a usarla")
}
do {
    let (keeper, store, server, _) = try phone("A")
    var asking = keeper.refresh()
    var request = await server.next(.refresh)
    store.locked = true
    request.ok("A2")
    check(await failure(asking) == .keychain && store.key == "A", "si la nueva no se guarda, sigue la anterior")
    store.locked = false
    asking = keeper.enter(.login, ana)
    request = await server.next(.login)
    store.locked = true
    request.ok("B")
    check(await failure(asking) == .keychain, "entrar sin poder guardar la llave no es entrar")
    let revoked = await server.next(.logout)
    check(revoked.body["refresh"] == "B", "y esa llave se anula")
    revoked.offline()
}
do {
    // Una carpeta donde la marca no se puede quitar.
    func fixedMark() throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("fija-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let mark = folder.appendingPathComponent("marca")
        try Data().write(to: mark)
        try FileManager.default.setAttributes([.posixPermissions: 0o500], ofItemAtPath: folder.path)
        return mark
    }
    let (_, store, server, _) = try phone("A")
    let mark = try fixedMark()
    let keeper = SessionKeeper(store: store, mark: mark, send: server.send)
    try keeper.close()
    check(FileManager.default.fileExists(atPath: mark.path) && store.key == nil, "se borra aunque la marca no se deje quitar")
    // Ni la marca ni la llave se dejan quitar: al volver a abrir no se sabría, así que la anula el servidor.
    for leave in ["salir", "cerrar"] {
        store.key = "B"
        store.stuck = true
        if leave == "salir" {
            check(await failure(keeper.logout()) == .keychain, "\(leave) sin poder borrar nada no dice que sí")
        } else {
            var failed = false
            do { try keeper.close() } catch { failed = true }
            check(failed, "\(leave) sin poder borrar nada no dice que sí")
        }
        let revoked = await server.next(.logout)
        check(revoked.body["refresh"] == "B", "\(leave) anula en el servidor la llave que se queda en el teléfono")
        revoked.fails(200, ["success": true])
    }
}
