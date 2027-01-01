package expo.modules.sanduqautofill

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.service.autofill.Dataset
import android.view.View
import android.view.WindowManager
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import java.lang.ref.WeakReference

/**
 * Окно выбора записи поверх приложения, где заполняются поля (ADR 0014). Интерфейс — React Native в том же JS, что и приложение:
 * хранилище, срок автоблокировки и ключ общие. Компонент — `src/autofill/register.android.ts`.
 */
class AutofillActivity : ReactActivity() {
  private var target: FillTarget? = null

  override fun getMainComponentName(): String = COMPONENT

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, COMPONENT, true) {
      override fun getLaunchOptions(): Bundle? = target?.toProps()
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    // До содержимого: ни одного кадра без защиты от снимков экрана.
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    window.decorView.filterTouchesWhenObscured = true
    if (Build.VERSION.SDK_INT >= 26) {
      window.decorView.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
      target = FillTarget.readFrom(intent)
    }
    current = WeakReference(this)
    super.onCreate(null)
    if (target == null) finish()
  }

  /**
   * «Назад» — всегда отмена, мимо BackHandler в JS: обработчики приложения, открытого в другой задаче, сюда вмешиваться не должны.
   * ReactActivity приводит сюда и жест (OnBackPressedDispatcher), и кнопку.
   */
  @Deprecated("Deprecated in Java")
  override fun onBackPressed() = finish()

  /** Ушли из окна (домой, экран погас) — отмена: выбор записи не остаётся висеть поверх чужого приложения. */
  override fun onStop() {
    super.onStop()
    if (!isChangingConfigurations) finish()
  }

  override fun onDestroy() {
    if (current?.get() === this) current = null
    super.onDestroy()
  }

  private fun fill(username: String, password: String, code: String): Boolean {
    val to = target
    if (Build.VERSION.SDK_INT < 26 || to == null || isFinishing) return false
    val values = listOf(to.username to username, to.password to password, to.code to code)
      .filter { (id, text) -> id != null && text.isNotEmpty() }
    if (values.isEmpty()) return false
    val dataset = Dataset.Builder(chooserRow(this))
    for ((id, text) in values) dataset.setValue(id!!, AutofillValue.forText(text))
    val result = Intent()
      .putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, dataset.build())
      // Иначе система запомнит ответ вместо нашей строки: следующее нажатие заполнило бы поля без окна и без разблокировки.
      // Константа есть с Android 12 (на прежних лишний ключ безвреден), поэтому строкой.
      .putExtra("android.view.autofill.extra.AUTHENTICATION_RESULT_EPHEMERAL_DATASET", true)
    setResult(Activity.RESULT_OK, result)
    finish()
    return true
  }

  companion object {
    private const val COMPONENT = "SanduqAutofill"
    private var current: WeakReference<AutofillActivity>? = null

    /** Открыто ли окно: приложение под ним не должно само показывать запрос биометрии. */
    fun isOpen(): Boolean = current?.get() != null

    /** Главный поток. false — окно закрыто или открыто уже для другого запроса. */
    fun fill(requestId: String, username: String, password: String, code: String): Boolean =
      current?.get()?.takeIf { it.target?.requestId == requestId }?.fill(username, password, code) ?: false

    fun cancel(requestId: String) {
      current?.get()?.takeIf { it.target?.requestId == requestId }?.finish()
    }
  }
}
