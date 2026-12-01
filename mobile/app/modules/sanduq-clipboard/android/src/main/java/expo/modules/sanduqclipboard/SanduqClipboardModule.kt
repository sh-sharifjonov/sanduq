package expo.modules.sanduqclipboard

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.PersistableBundle
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Буфер обмена с пометкой «конфиденциально». Автоочистку по таймеру делает JS (clipboard.ts), здесь только метка.
class SanduqClipboardModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SanduqClipboard")

    AsyncFunction("setSensitiveStringAsync") { text: String, _expiresInMs: Double ->
      val manager = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      val clip = ClipData.newPlainText("", text)
      val extras = PersistableBundle()
      if (Build.VERSION.SDK_INT >= 33) {
        extras.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
      } else {
        // Android 12 и ниже: недокументированный ключ, который понимают Gboard/Samsung; на остальных безвреден.
        extras.putBoolean("android.content.extra.IS_SENSITIVE", true)
      }
      clip.description.extras = extras
      manager.setPrimaryClip(clip)
    }
  }
}
