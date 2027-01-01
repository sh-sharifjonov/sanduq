package expo.modules.sanduqautofill

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Parcelable
import android.view.autofill.AutofillId

private const val REQUEST_ID = "requestId"
private const val PACKAGE = "packageName"
private const val DOMAIN = "webDomain"
private const val SCHEME = "webScheme"
private const val USERNAME = "usernameField"
private const val PASSWORD = "passwordField"
private const val CODE = "codeField"

/** Что и где заполнить. Секретов здесь нет: имя пакета, адрес страницы и идентификаторы полей. */
internal data class FillTarget(
  val requestId: String,
  val packageName: String,
  /** Только от проверенного браузера; иначе null — окно показывает приложение. */
  val webDomain: String?,
  val webScheme: String?,
  val username: AutofillId?,
  val password: AutofillId?,
  /** Одноразовый код (TOTP); тогда логина и пароля в запросе нет. */
  val code: AutofillId?
) {
  fun writeTo(intent: Intent): Intent = intent
    .putExtra(REQUEST_ID, requestId)
    .putExtra(PACKAGE, packageName)
    .putExtra(DOMAIN, webDomain)
    .putExtra(SCHEME, webScheme)
    .putExtra(USERNAME, username as Parcelable?)
    .putExtra(PASSWORD, password as Parcelable?)
    .putExtra(CODE, code as Parcelable?)

  /** Начальные свойства экрана в JS (`src/autofill/AutofillApp.tsx`). */
  fun toProps(): Bundle = Bundle().apply {
    putString(REQUEST_ID, requestId)
    putString(PACKAGE, packageName)
    putString(DOMAIN, webDomain)
    putString(SCHEME, webScheme)
    putBoolean("hasUsername", username != null)
    putBoolean("hasPassword", password != null)
    putBoolean("hasCode", code != null)
  }

  companion object {
    fun readFrom(intent: Intent): FillTarget? {
      return FillTarget(
        requestId = intent.getStringExtra(REQUEST_ID) ?: return null,
        packageName = intent.getStringExtra(PACKAGE) ?: return null,
        webDomain = intent.getStringExtra(DOMAIN),
        webScheme = intent.getStringExtra(SCHEME),
        username = intent.autofillId(USERNAME),
        password = intent.autofillId(PASSWORD),
        code = intent.autofillId(CODE)
      )
    }

    private fun Intent.autofillId(name: String): AutofillId? =
      if (Build.VERSION.SDK_INT >= 33) {
        getParcelableExtra(name, AutofillId::class.java)
      } else {
        @Suppress("DEPRECATION")
        getParcelableExtra(name)
      }
  }
}
