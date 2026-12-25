import SwiftUI
import UIKit

@objc(ShareViewController)
final class ShareViewController: UIViewController {
    private let share = IncomingShare()

    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor = UIColor(Palette.panel)
        let sheet = UIHostingController(rootView: ShareSheet(
            share: share,
            close: { [weak self] in self?.close() }))
        addChild(sheet)
        sheet.view.frame = view.bounds
        sheet.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        sheet.view.backgroundColor = .clear
        view.addSubview(sheet.view)
        sheet.didMove(toParent: self)
        let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
        Task { await share.load(items) }
    }

    private func close() {
        share.discard()
        extensionContext?.completeRequest(returningItems: nil)
    }
}

/// Los colores de `src/index.css`.
private enum Palette {
    static let panel = Color(red: 0x1d / 255, green: 0x1c / 255, blue: 0x19 / 255)
    static let card = Color(red: 0x25 / 255, green: 0x23 / 255, blue: 0x1f / 255)
    static let field = Color(red: 0x8a / 255, green: 0x83 / 255, blue: 0x71 / 255)
    static let ink = Color(red: 0xf3 / 255, green: 0xef / 255, blue: 0xe4 / 255)
    static let muted = Color(red: 0xb3 / 255, green: 0xac / 255, blue: 0x9b / 255)
    static let gold = Color(red: 0xff / 255, green: 0xc6 / 255, blue: 0)
    static let onGold = Color(red: 0x1a / 255, green: 0x16 / 255, blue: 0)
}

private struct ShareSheet: View {
    @ObservedObject var share: IncomingShare
    let close: () -> Void
    @State private var line = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Guardar en Olympus").font(.title2.weight(.semibold)).accessibilityAddTraits(.isHeader)
                switch share.state {
                case .loading:
                    ProgressView("Preparando...").tint(Palette.ink).frame(maxWidth: .infinity)
                case .failed:
                    Text("No se ha podido guardar. Vuelve a compartirlo.")
                case .ready:
                    received
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Añadir algo").font(.subheadline).foregroundStyle(Palette.muted)
                        TextField("", text: $line, prompt: Text("Para el domingo").foregroundColor(Palette.muted))
                            .accessibilityLabel("Añadir algo")
                            .submitLabel(.done)
                            .padding(12)
                            .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.field))
                    }
                    Button(action: save) {
                        Text("Guardar en la bandeja").fontWeight(.semibold).frame(maxWidth: .infinity).padding(14)
                    }
                    .background(Palette.gold, in: RoundedRectangle(cornerRadius: 6))
                    .foregroundStyle(Palette.onGold)
                case .saved:
                    Label("Guardado", systemImage: "checkmark.circle.fill").font(.headline)
                }
                if share.state == .ready || share.state == .saved {
                    Text(share.signedIn
                        ? "Entra en la bandeja al abrir Olympus."
                        : "Abre Olympus y entra con tu cuenta para verlo en la bandeja.")
                        .font(.footnote).foregroundStyle(Palette.muted)
                }
                if share.state != .saved {
                    Button(action: close) {
                        Text(share.state == .failed ? "Cerrar" : "Cancelar").frame(maxWidth: .infinity).padding(14)
                    }
                    .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.field))
                }
            }
            .padding(20)
        }
        .foregroundStyle(Palette.ink)
    }

    private var received: some View {
        HStack(spacing: 12) {
            if let preview = share.preview {
                Image(decorative: preview, scale: 1).resizable().scaledToFill()
                    .frame(width: 56, height: 56).clipShape(RoundedRectangle(cornerRadius: 6))
            } else {
                Image(systemName: share.url.isEmpty ? "text.alignleft" : "link").frame(width: 32)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(heading).fontWeight(.semibold).lineLimit(2)
                if !detail.isEmpty {
                    Text(detail).font(.footnote).foregroundStyle(Palette.muted).lineLimit(2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(12)
        .background(Palette.card, in: RoundedRectangle(cornerRadius: 8))
        .accessibilityElement(children: .combine)
    }

    private var heading: String {
        if share.photos > 0 { return share.photos == 1 ? "1 foto" : "\(share.photos) fotos" }
        return [share.title, share.text, share.url].first { !$0.isEmpty } ?? ""
    }

    private var detail: String {
        [share.text, share.url].first { !$0.isEmpty && $0 != heading } ?? ""
    }

    private func save() {
        guard share.save(adding: line) else { return }
        Task {
            try? await Task.sleep(nanoseconds: 1_200_000_000)
            close()
        }
    }
}
