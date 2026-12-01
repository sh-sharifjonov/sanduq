import ExpoModulesCore
import UIKit
import UniformTypeIdentifiers

// Буфер обмена с пометкой «секрет»: без Universal Clipboard (localOnly) и с самоочисткой системой (expirationDate).
// Дополнительно JS очищает буфер сам через тот же срок (clipboard.ts).
public class SanduqClipboardModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SanduqClipboard")

    AsyncFunction("setSensitiveStringAsync") { (text: String, expiresInMs: Double) in
      let expiry = Date().addingTimeInterval(expiresInMs / 1000.0)
      DispatchQueue.main.async {
        UIPasteboard.general.setItems(
          [[UTType.utf8PlainText.identifier: text]],
          options: [.localOnly: true, .expirationDate: expiry]
        )
      }
    }
  }
}
