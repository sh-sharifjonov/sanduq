package expo.modules.sanduqqr

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Сканер QR-кодов 2FA (ADR 0016). Кадры не сохраняются и не покидают устройство, текст кода не пишется в журнал. */
class SanduqQrModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SanduqQr")

    View(QrScannerView::class) {
      Events("onCode", "onFailure")
    }
  }
}
