import Foundation

// Prueba de `SharedBox` sin simulador: se compila junto a él en el propio Mac (`.github/workflows/ios.yml`).
// La hoja de compartir y la app son dos procesos. Aquí se repite, paso a paso, el orden que mezclaba dos cuentas.

func check(_ ok: Bool, _ what: String) {
    print("PRUEBA_IOS cuentas \(ok ? "bien" : "MAL"): \(what)")
    if !ok { exit(1) }
}

func record(_ account: String?) -> SharedRecord {
    SharedRecord(
        id: UUID().uuidString.lowercased(), at: Int(Date().timeIntervalSince1970 * 1000),
        title: "", text: "Lo de Ana", url: "", photos: 0, accepted: true, account: account)
}

func saves(_ record: SharedRecord, _ draft: URL) -> Bool {
    (try? SharedBox.save(record, draft: draft)) != nil
}

/// Se rechaza por ser de otra cuenta, no por cualquier otro fallo, y sus fotos no se quedan en el teléfono.
func refuses(_ record: SharedRecord, _ draft: URL) throws -> Bool {
    try Data("foto".utf8).write(to: draft.appendingPathComponent("0.jpg"))
    do {
        try SharedBox.save(record, draft: draft)
        return false
    } catch SharedBoxError.otherAccount {
        return !FileManager.default.fileExists(atPath: draft.path)
    }
}

try SharedBox.clear()

// Lo normal: la misma cuenta de principio a fin.
SharedBox.owner = "ana"
check(saves(record("ana"), try SharedBox.draft()), "la misma cuenta guarda")
check(try SharedBox.list().count == 1, "y queda esperando")

// Ana abre la hoja y cierra la sesión. La app vuelve a crear `drafts` y solo entonces nace el borrador, que por eso
// sobrevive al cierre. Después entra Berta.
try SharedBox.clear()
_ = try SharedBox.list()
let late = try SharedBox.draft()
SharedBox.owner = "berta"
check(try refuses(record("ana"), late), "lo abierto por Ana no se guarda con Berta dentro, y se borra")
check(try SharedBox.list().isEmpty, "y a Berta no le llega nada")

// La sesión cerrada, sin que entre nadie más, tampoco vale.
SharedBox.owner = "ana"
let orphan = try SharedBox.draft()
SharedBox.owner = nil
check(try refuses(record("ana"), orphan), "lo abierto por Ana no se guarda con la sesión cerrada, y se borra")

// Sin cuenta al abrir la hoja: se guarda si sigue sin haberla, no si ha entrado alguien entretanto.
check(saves(record(nil), try SharedBox.draft()), "sin cuenta se guarda igual")
let nobody = try SharedBox.draft()
SharedBox.owner = "berta"
check(try refuses(record(nil), nobody), "lo abierto sin cuenta no pasa a quien entre después, y se borra")

try SharedBox.clear()
