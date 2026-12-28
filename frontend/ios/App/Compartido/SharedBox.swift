import Foundation
import ImageIO
import UniformTypeIdentifiers

/// Lo mismo que `Shared` en `src/services/sharedBox.ts`: lo lee la web.
struct SharedRecord: Codable {
    let id: String
    let at: Int
    let title: String
    let text: String
    let url: String
    let photos: Int
    let accepted: Bool
    let account: String?
}

enum SharedBoxError: Error {
    case noContainer, badId, unreadablePhoto, otherAccount
}

/// La carpeta que comparten la app y su extensión. Cada cosa compartida es una carpeta con `record.json` y sus
/// fotos (`0.jpg`, `1.png`...). Se prepara aparte y se mueve entera: la app nunca ve una a medias.
enum SharedBox {
    private static let group = "group.net.dynv6.olympuscribe"
    private static let recordName = "record.json"
    private static let ownerKey = "owner"
    private static var files: FileManager { .default }
    private static var settings: UserDefaults? { UserDefaults(suiteName: group) }

    private static func folder(_ name: String) throws -> URL {
        guard let root = files.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw SharedBoxError.noContainer
        }
        let folder = root.appendingPathComponent(name, isDirectory: true)
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder
    }

    /// El id viene de fuera y acaba en una ruta: solo vale un UUID.
    private static func place(_ id: String) throws -> URL {
        guard UUID(uuidString: id) != nil else { throw SharedBoxError.badId }
        return try folder("shared").appendingPathComponent(id, isDirectory: true)
    }

    /// La cuenta que ha entrado en este teléfono. Lo que se comparta es suyo.
    static var owner: String? {
        get { settings?.string(forKey: ownerKey) }
        set { settings?.set(newValue, forKey: ownerKey) }
    }

    // MARK: Lo que hace la extensión

    static func draft() throws -> URL {
        let draft = try folder("drafts").appendingPathComponent(UUID().uuidString, isDirectory: true)
        // Sin crear `drafts` otra vez: si `clear` se la acaba de llevar, esto era de antes de cerrar la sesión.
        try files.createDirectory(at: draft, withIntermediateDirectories: false)
        return draft
    }

    /// Guarda la foto como la sabe abrir el servidor. Lo demás (HEIC, sobre todo) pasa a JPEG.
    static func addPhoto(_ file: URL, to draft: URL, index: Int) throws {
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil),
              let type = CGImageSourceGetType(source).flatMap({ UTType($0 as String) }) else {
            throw SharedBoxError.unreadablePhoto
        }
        if let known = [UTType.jpeg: "jpg", .png: "png", .webP: "webp"][type] {
            return try files.copyItem(at: file, to: draft.appendingPathComponent("\(index).\(known)"))
        }
        // Una extensión tiene muy poca memoria: se reduce al leer, sin abrir la foto entera.
        let target = draft.appendingPathComponent("\(index).jpg")
        guard let small = thumbnail(source, side: 4000),
              let output = CGImageDestinationCreateWithURL(
                target as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw SharedBoxError.unreadablePhoto
        }
        CGImageDestinationAddImage(
            output, small, [kCGImageDestinationLossyCompressionQuality: 0.9] as CFDictionary)
        guard CGImageDestinationFinalize(output) else { throw SharedBoxError.unreadablePhoto }
    }

    static func preview(of draft: URL) -> CGImage? {
        photos(in: draft).first
            .flatMap { CGImageSourceCreateWithURL($0 as CFURL, nil) }
            .flatMap { thumbnail($0, side: 200) }
    }

    private static func thumbnail(_ source: CGImageSource, side: Int) -> CGImage? {
        CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: side
        ] as CFDictionary)
    }

    /// Guardado es tener el `record.json` escrito. Si luego falla el moverlo, `recoverDrafts` lo acaba o ya lo
    /// ha acabado, y pedir que se comparta otra vez lo duplicaría. Solo se pierde si se ha cerrado la sesión.
    ///
    /// `record.account` es la cuenta que abrió la hoja. Si ya no es la que está dentro, no se guarda y se borra: el
    /// borrador pudo nacer justo después de que `clear` vaciara la carpeta. Y si cambia después de mirarlo aquí, lo guardado
    /// sigue a nombre de quien lo compartió, y la web no se lo enseña a otra cuenta.
    static func save(_ record: SharedRecord, draft: URL) throws {
        guard record.account == owner else {
            discard(draft)
            throw SharedBoxError.otherAccount
        }
        let drafts = draft.deletingLastPathComponent()
        let before = try number(of: drafts)
        // De una vez: si `record.json` está, el borrador está completo y `recoverDrafts` puede acabarlo.
        try JSONEncoder().encode(record).write(
            to: draft.appendingPathComponent(recordName), options: .atomic)
        do {
            try files.moveItem(at: draft, to: place(record.id))
        } catch {
            guard try number(of: drafts) == before else { throw error }
        }
    }

    /// Distingue la carpeta de otra creada después con el mismo nombre, como hace `clear`.
    private static func number(of folder: URL) throws -> Int? {
        (try files.attributesOfItem(atPath: folder.path)[.systemFileNumber] as? NSNumber)?.intValue
    }

    static func discard(_ draft: URL) {
        try? files.removeItem(at: draft)
    }

    // MARK: Lo que hace la app

    static func list() throws -> [(record: String, photos: [URL])] {
        emptyTrash()
        try recoverDrafts()
        return try files.contentsOfDirectory(at: folder("shared"), includingPropertiesForKeys: nil)
            .compactMap { item in
                guard let record = try? String(
                    contentsOf: item.appendingPathComponent(recordName), encoding: .utf8) else { return nil }
                return (record, photos(in: item))
            }
    }

    static func write(_ record: String, id: String) throws {
        let item = try place(id)
        // Si ya no está es que se guardó: escribirla otra vez la devolvería sin sus fotos.
        guard files.fileExists(atPath: item.path) else { return }
        try Data(record.utf8).write(to: item.appendingPathComponent(recordName), options: .atomic)
    }

    static func drop(_ id: String) throws {
        let item = try place(id)
        if files.fileExists(atPath: item.path) { try files.removeItem(at: item) }
    }

    /// Se cierra la sesión: no queda nada, tampoco de quién era. La extensión es otro proceso y puede estar
    /// guardando ahora: cada carpeta se aparta de golpe, y los borradores primero. Así, lo empezado antes
    /// de cerrar o ya está en `shared` y se va con ella, o se queda sin borrador y no se guarda.
    static func clear() throws {
        owner = nil
        defer { emptyTrash() }
        for name in ["drafts", "shared"] {
            try files.moveItem(
                at: folder(name), to: folder("trash").appendingPathComponent(UUID().uuidString))
        }
    }

    /// También al abrir la app: pudo cerrarse antes de terminar de borrar.
    private static func emptyTrash() {
        if let trash = try? folder("trash") { try? files.removeItem(at: trash) }
    }

    private static func photos(in item: URL) -> [URL] {
        let all = (try? files.contentsOfDirectory(at: item, includingPropertiesForKeys: nil)) ?? []
        return all.filter { $0.lastPathComponent != recordName }
            .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
    }

    /// Lo que se quedó a medias al cerrar la hoja, con margen porque puede haber una abierta ahora. Si ya
    /// tenía su `record.json`, la persona lo guardó y solo faltaba moverlo: se termina. Lo demás se tira.
    private static func recoverDrafts() throws {
        let drafts = try files.contentsOfDirectory(
            at: folder("drafts"), includingPropertiesForKeys: [.creationDateKey])
        for draft in drafts {
            let file = draft.appendingPathComponent(recordName)
            if let data = try? Data(contentsOf: file),
               let record = try? JSONDecoder().decode(SharedRecord.self, from: data) {
                let saved = Date(timeIntervalSince1970: Double(record.at) / 1000)
                // Si no se puede mover ahora, se queda para la próxima vez.
                if saved.timeIntervalSinceNow < -60 { try? files.moveItem(at: draft, to: place(record.id)) }
                continue
            }
            // La extensión pudo moverlo mientras tanto: entonces no hay nada que tirar.
            guard let made = try? draft.resourceValues(forKeys: [.creationDateKey]).creationDate else { continue }
            if made.timeIntervalSinceNow < -3600 { discard(draft) }
        }
    }
}
