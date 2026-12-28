import XCTest

/// Compartir de verdad, desde Safari y desde Fotos. Corre en `.github/workflows/ios.yml`, que deja la app con una
/// cuenta dentro, una página en `PAGINA` y una foto HEIC en el carrete. Capturas y árbol de pantalla, en `CAPTURAS`.
final class CompartirTests: XCTestCase {
    private let olympus = XCUIApplication()
    private var otherApp: XCUIApplication!
    private let environment = ProcessInfo.processInfo.environment

    override func setUp() {
        continueAfterFailure = false
    }

    override func record(_ issue: XCTIssue) {
        capture("fallo-\(name.filter(\.isLetter))")
        let tree = "\(otherApp?.debugDescription ?? "")\n\n\(olympus.debugDescription)"
        try? tree.write(to: file("fallo-\(name.filter(\.isLetter)).txt"), atomically: true, encoding: .utf8)
        super.record(issue)
    }

    func testEnlaceConLaAppAbiertaDetras() throws {
        olympus.launch()
        XCTAssertTrue(olympus.webViews.firstMatch.waitForExistence(timeout: 60))
        otherApp = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        otherApp.open(try XCTUnwrap(URL(string: environment["PAGINA"] ?? "")))
        XCTAssertTrue(element("Tarta de queso", in: otherApp.webViews.firstMatch).waitForExistence(timeout: 60))
        if !tap(["Share", "ShareButton", "Compartir"], timeout: 10) {
            XCTAssertTrue(tap(["More", "MoreMenuButton", "Más"]), "Safari no enseña el menú")
            XCTAssertTrue(tap(["Share", "ShareButton", "Compartir"]), "Safari no enseña Compartir")
        }
        try share(adding: "Para el domingo", capture: "compartir-enlace")
        olympus.activate()
        assertArrived(capture: "bandeja-enlace")
    }

    func testFotoConLaAppCerrada() throws {
        olympus.terminate()
        otherApp = XCUIApplication(bundleIdentifier: "com.apple.mobileslideshow")
        otherApp.launch()
        _ = tap(["Continue", "Continuar"], timeout: 10)
        let photos = otherApp.images.matching(identifier: "PXGGridLayout-Info")
        XCTAssertTrue(photos.firstMatch.waitForExistence(timeout: 30), "Fotos no enseña el carrete")
        photos.element(boundBy: photos.count - 1).tap()
        XCTAssertTrue(tap(["Share", "Compartir"]), "Fotos no enseña Compartir")
        try share(adding: "Foto de prueba", capture: "compartir-foto")
        dismissSystemAlert()
        olympus.launch()
        assertArrived(capture: "bandeja-foto")
    }

    /// Con el menú de compartir abierto: elige Olympus, escribe y guarda.
    private func share(adding line: String, capture name: String) throws {
        XCTAssertTrue(tap(["Olympus"], timeout: 30), "Olympus no sale en Compartir")
        let field = otherApp.textFields["Añadir algo"]
        if !field.waitForExistence(timeout: 30) {
            // Con el ordenador muy cargado el toque se puede perder. Una vez más y que quede escrito.
            print("PRUEBA_IOS segundo toque en Olympus: \(name)")
            XCTAssertTrue(tap(["Olympus"], timeout: 5), "Ni la hoja ni el menú de compartir")
            XCTAssertTrue(field.waitForExistence(timeout: 30), "La hoja no llega a estar lista")
        }
        capture(name)
        field.tap()
        field.typeText(line + "\n")
        XCTAssertTrue(tap(["Guardar en la bandeja"]))
        // "Guardado" se ve un momento y a un Mac cargado se le escapa. Si falla, la hoja se queda abierta con el error.
        XCTAssertTrue(field.waitForNonExistence(timeout: 30), "No se ha guardado")
    }

    private func assertArrived(capture name: String) {
        let notice = olympus.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS '1 captura guardada en la bandeja'")).firstMatch
        // El aviso dura 4 segundos: se mira desde el principio, también mientras se quita un cartel de Fotos.
        let limit = Date(timeIntervalSinceNow: 60)
        var arrived = notice.exists
        while !arrived && Date() < limit {
            if refuseAlert.exists { refuseAlert.tap() }
            arrived = notice.waitForExistence(timeout: 1)
        }
        XCTAssertTrue(arrived, "No ha llegado a la bandeja")
        capture(name)
        dismissSystemAlert()
        // Que dé tiempo a mandarlo al servidor antes de que la prueba cierre la app.
        Thread.sleep(forTimeInterval: 8)
    }

    /// Fotos pide permiso para avisar cuando le parece, y su cartel puede salir encima de Olympus.
    private var refuseAlert: XCUIElement {
        XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons
            .matching(NSPredicate(format: "label IN %@", ["Don’t Allow", "Don't Allow", "No permitir"])).firstMatch
    }

    private func dismissSystemAlert() {
        if refuseAlert.waitForExistence(timeout: 3) { refuseAlert.tap() }
    }

    private func element(_ label: String, in place: XCUIElement) -> XCUIElement {
        place.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    private func tap(_ names: [String], timeout: TimeInterval = 20) -> Bool {
        let found = otherApp.descendants(matching: .any)
            .matching(NSPredicate(format: "label IN %@ OR identifier IN %@", names, names)).firstMatch
        guard found.waitForExistence(timeout: timeout) else { return false }
        found.tap()
        return true
    }

    private func file(_ name: String) -> URL {
        URL(fileURLWithPath: environment["CAPTURAS"] ?? NSTemporaryDirectory()).appendingPathComponent(name)
    }

    private func capture(_ name: String) {
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: file("\(name).png"))
    }
}
