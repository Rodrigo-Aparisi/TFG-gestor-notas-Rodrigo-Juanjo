import Capacitor

/// Lo que la web pide a `SharedBox` (`src/services/sharedBox.ts`).
@objc(SharedInboxPlugin)
final class SharedInboxPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SharedInboxPlugin"
    let jsName = "SharedInbox"
    let pluginMethods: [CAPPluginMethod] = ["list", "write", "drop", "clear", "owner"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    private func answer(_ call: CAPPluginCall, _ work: () throws -> [String: Any]) {
        do {
            call.resolve(try work())
        } catch {
            call.reject("No se ha podido abrir lo compartido", nil, error)
        }
    }

    @objc func list(_ call: CAPPluginCall) {
        answer(call) {
            ["items": try SharedBox.list().map {
                ["record": $0.record, "photos": $0.photos.map(\.absoluteString)] as [String: Any]
            }]
        }
    }

    @objc func write(_ call: CAPPluginCall) {
        answer(call) {
            try SharedBox.write(call.getString("record", ""), id: call.getString("id", ""))
            return [:]
        }
    }

    @objc func drop(_ call: CAPPluginCall) {
        answer(call) {
            try SharedBox.drop(call.getString("id", ""))
            return [:]
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        answer(call) {
            try SharedBox.clear()
            return [:]
        }
    }

    @objc func owner(_ call: CAPPluginCall) {
        SharedBox.owner = call.getString("account")
        call.resolve()
    }
}
