import SwiftUI
import UniformTypeIdentifiers

/// Lo que otra app acaba de compartir, mientras se enseña la hoja.
@MainActor
final class IncomingShare: ObservableObject {
    enum State {
        case loading, ready, failed, saved
    }

    @Published private(set) var state = State.loading
    @Published private(set) var title = ""
    @Published private(set) var text = ""
    @Published private(set) var url = ""
    @Published private(set) var photos = 0
    @Published private(set) var preview: CGImage?
    /// De quién es lo compartido: quien estaba dentro al abrir la hoja, no al guardar. Va antes que el borrador.
    private let account = SharedBox.owner
    /// Sin cuenta se guarda igual, pero hay que entrar para que llegue.
    var signedIn: Bool { account != nil }
    /// Se crea al abrir la hoja: si la sesión se cierra después, el borrador se va con ella.
    private let draft = try? SharedBox.draft()

    func load(_ items: [NSExtensionItem]) async {
        guard let draft else {
            state = .failed
            return
        }
        do {
            var texts: [String] = []
            for provider in items.flatMap({ $0.attachments ?? [] }) {
                if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                    try await provider.savePhoto(to: draft, index: photos)
                    photos += 1
                } else if provider.canLoadObject(ofClass: URL.self) {
                    let link = try await provider.object(URL.self)
                    if link.isFileURL { continue }
                    if url.isEmpty { url = link.absoluteString } else { texts.append(link.absoluteString) }
                } else if provider.canLoadObject(ofClass: String.self) {
                    texts.append(try await provider.object(String.self))
                }
            }
            // Con un enlace, Safari manda aquí el título de la página. Otras apps repiten el texto.
            let words = items.compactMap { $0.attributedContentText?.string }.joined(separator: "\n")
            if texts.isEmpty && url.isEmpty {
                text = words
            } else {
                text = texts.joined(separator: "\n")
                if !url.isEmpty && !text.contains(words) && !words.contains(url) { title = words }
            }
            preview = SharedBox.preview(of: draft)
            state = photos == 0 && text.isEmpty && url.isEmpty ? .failed : .ready
        } catch {
            state = .failed
        }
    }

    /// Falso si no se ha podido guardar.
    func save(adding line: String) -> Bool {
        guard let draft, state == .ready else { return false }
        let line = line.trimmingCharacters(in: .whitespacesAndNewlines)
        // La línea va debajo de lo compartido, como al añadirla en la app.
        let words = line.isEmpty
            ? text
            : [text, text.contains(url) ? "" : url, line].filter { !$0.isEmpty }.joined(separator: "\n")
        let record = SharedRecord(
            // En minúsculas, como los de la web: el mismo id no se guarda dos veces.
            id: UUID().uuidString.lowercased(),
            at: Int(Date().timeIntervalSince1970 * 1000),
            title: title, text: words, url: url, photos: photos,
            accepted: true, account: account)
        do {
            try SharedBox.save(record, draft: draft)
            state = .saved
            return true
        } catch {
            state = .failed
            return false
        }
    }

    func discard() {
        if let draft, state != .saved { SharedBox.discard(draft) }
    }
}

private extension NSItemProvider {
    func object<T: _ObjectiveCBridgeable>(_ type: T.Type) async throws -> T
    where T._ObjectiveCType: NSItemProviderReading {
        try await withCheckedThrowingContinuation { done in
            _ = loadObject(ofClass: type) { value, error in
                done.resume(with: Result {
                    guard let value else { throw error ?? CocoaError(.fileReadUnknown) }
                    return value
                })
            }
        }
    }

    func savePhoto(to draft: URL, index: Int) async throws {
        let images = registeredTypeIdentifiers.filter { UTType($0)?.conforms(to: .image) == true }
        let known = [UTType.jpeg, .png, .webP].map(\.identifier)
        let type = images.first(where: known.contains) ?? images.first ?? UTType.image.identifier
        do {
            try await withCheckedThrowingContinuation { (done: CheckedContinuation<Void, Error>) in
                // El fichero desaparece al salir de aquí: se copia dentro.
                _ = loadFileRepresentation(forTypeIdentifier: type) { file, error in
                    done.resume(with: Result {
                        guard let file else { throw error ?? SharedBoxError.unreadablePhoto }
                        try SharedBox.addPhoto(file, to: draft, index: index)
                    })
                }
            }
        } catch {
            // Las capturas de pantalla recién hechas llegan como imagen en memoria, sin fichero.
            guard canLoadObject(ofClass: UIImage.self) else { throw error }
            let data = try await withCheckedThrowingContinuation { (done: CheckedContinuation<Data, Error>) in
                _ = loadObject(ofClass: UIImage.self) { image, error in
                    done.resume(with: Result {
                        guard let data = (image as? UIImage)?.jpegData(compressionQuality: 0.9) else {
                            throw error ?? SharedBoxError.unreadablePhoto
                        }
                        return data
                    })
                }
            }
            try data.write(to: draft.appendingPathComponent("\(index).jpg"))
        }
    }
}
