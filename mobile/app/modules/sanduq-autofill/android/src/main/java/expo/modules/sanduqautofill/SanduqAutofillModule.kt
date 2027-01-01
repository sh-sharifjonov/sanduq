package expo.modules.sanduqautofill

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.autofill.AutofillManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SanduqAutofillModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun manager(): AutofillManager? =
    if (Build.VERSION.SDK_INT >= 26) context.getSystemService(AutofillManager::class.java) else null

  override fun definition() = ModuleDefinition {
    Name("SanduqAutofill")

    /** 'unsupported' | 'off' | 'on' — выбран ли Sanduq сервисом автозаполнения. */
    Function("state") {
      val manager = manager()
      when {
        Build.VERSION.SDK_INT < 26 || manager == null || !manager.isAutofillSupported -> "unsupported"
        manager.hasEnabledAutofillServices() -> "on"
        else -> "off"
      }
    }

    /** Системный выбор сервиса. false — экрана нет в этой сборке Android. */
    AsyncFunction("requestEnable") {
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT < 26 || activity == null) return@AsyncFunction false
      try {
        activity.startActivity(
          Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE, Uri.parse("package:${context.packageName}"))
        )
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("disable") {
      if (Build.VERSION.SDK_INT >= 26) manager()?.disableAutofillServices()
    }.runOnQueue(Queues.MAIN)

    Function("isFilling") { AutofillActivity.isOpen() }

    AsyncFunction("fill") { requestId: String, username: String, password: String, code: String ->
      AutofillActivity.fill(requestId, username, password, code)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancel") { requestId: String -> AutofillActivity.cancel(requestId) }.runOnQueue(Queues.MAIN)
  }
}
