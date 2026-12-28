import XCTest

/// Un paseo por la app como lo daría una persona: escribir una nota y pasar por todas las pantallas. Corre en
/// `.github/workflows/ios.yml`, con la cuenta ya dentro. Deja una captura de cada pantalla en `CAPTURAS`.
final class RecorridoTests: XCTestCase {
    private let olympus = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        olympus.launch()
        XCTAssertTrue(web("Nueva nota").waitForExistence(timeout: 60), "No abre en las notas")
    }

    override func tearDown() {
        XCUIDevice.shared.orientation = .portrait
    }

    override func record(_ issue: XCTIssue) {
        let test = name.filter(\.isLetter)
        capture("fallo-\(test)")
        try? olympus.debugDescription.write(to: file("fallo-\(test).txt"), atomically: true, encoding: .utf8)
        super.record(issue)
    }

    func testEscribirUnaNota() {
        web("Nueva nota").tap()
        let text = web("Contenido de la nota")
        XCTAssertTrue(text.waitForExistence(timeout: 30), "No se abre la nota nueva")
        text.tap()
        XCTAssertTrue(olympus.keyboards.firstMatch.waitForExistence(timeout: 20), "No sale el teclado")
        // Sin palabras que el corrector pueda cambiar. El flujo busca este texto en el servidor.
        olympus.typeText("Olympus 2026")
        capture("recorrido-1-escribir")
        tap(["Volver a las notas", "Cerrar nota"])
        XCTAssertTrue(containing("Olympus 2026").waitForExistence(timeout: 20), "La nota no sale en la lista")
        capture("recorrido-2-lista")
    }

    func testTodasLasPantallas() {
        visit("Recordatorios", shows: "Cómo verlos", capture: "recorrido-3-recordatorios")
        visit("Compartido", shows: "Compartido", capture: "recorrido-4-compartido")
        openMenu()
        capture("recorrido-5-menu")
        web("Papelera").tap()
        settle("recorrido-6-papelera")
        openMenu()
        visit("Semana", shows: "Semana", capture: "recorrido-7-semana")
        openMenu()
        visit("Plantillas Las tuyas y la de cada día", shows: "Plantillas", capture: "recorrido-8-plantillas")
        openMenu()
        visit("En este dispositivo", shows: "En este dispositivo", capture: "recorrido-9-dispositivo")
        openMenu()
        visit("Mi cuenta", shows: "Configuración", capture: "recorrido-10-cuenta")
        visit("Notas", shows: "Nueva nota", capture: "recorrido-11-notas")
        XCUIDevice.shared.orientation = .landscapeLeft
        settle("recorrido-12-tumbado")
    }

    /// El flujo la corre aparte: deja la app fuera de la cuenta.
    func testCerrarSesion() {
        openMenu()
        web("Cerrar sesión").tap()
        XCTAssertTrue(olympus.webViews.secureTextFields.firstMatch.waitForExistence(timeout: 30), "No sale el formulario")
        XCTAssertFalse(web("Nueva nota").exists, "Siguen las notas a la vista")
        capture("sesion-cerrada")
    }

    /// El botón dice también dónde estás: "Más: Papelera".
    private func openMenu() {
        let more = matching(NSPredicate(format: "label == 'Más' OR label BEGINSWITH 'Más: '"))
        XCTAssertTrue(more.waitForExistence(timeout: 20), "No está el botón Más")
        more.tap()
        XCTAssertTrue(web("Cerrar sesión").waitForExistence(timeout: 20), "No se abre el menú")
    }

    private func visit(_ screen: String, shows label: String, capture name: String) {
        tap([screen])
        XCTAssertTrue(web(label).waitForExistence(timeout: 30), "No se ve \(screen)")
        settle(name)
    }

    /// Las pantallas entran con una animación y piden lo suyo al servidor.
    private func settle(_ name: String) {
        Thread.sleep(forTimeInterval: 3)
        capture(name)
    }

    private func web(_ label: String) -> XCUIElement {
        matching(NSPredicate(format: "label == %@", label))
    }

    private func containing(_ text: String) -> XCUIElement {
        matching(NSPredicate(format: "label CONTAINS %@", text))
    }

    private func matching(_ predicate: NSPredicate) -> XCUIElement {
        olympus.webViews.firstMatch.descendants(matching: .any).matching(predicate).firstMatch
    }

    private func tap(_ labels: [String]) {
        let found = matching(NSPredicate(format: "label IN %@", labels))
        XCTAssertTrue(found.waitForExistence(timeout: 20), "No está: \(labels.joined(separator: ", "))")
        found.tap()
    }

    private func file(_ name: String) -> URL {
        URL(fileURLWithPath: ProcessInfo.processInfo.environment["CAPTURAS"] ?? NSTemporaryDirectory())
            .appendingPathComponent(name)
    }

    private func capture(_ name: String) {
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: file("\(name).png"))
    }
}
