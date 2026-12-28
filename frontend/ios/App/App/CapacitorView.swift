import SwiftUI
import Capacitor

/// Los plugins propios no los encuentra Capacitor: se apuntan aquí.
final class OlympusViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SharedInboxPlugin())
        bridge?.registerPluginInstance(AppSessionPlugin())
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        OlympusViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
