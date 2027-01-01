package expo.modules.sanduqautofill

import android.app.PendingIntent
import android.app.assist.AssistStructure
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveRequest
import android.view.View
import android.view.autofill.AutofillId
import android.widget.RemoteViews
import androidx.annotation.RequiresApi
import java.security.SecureRandom
import java.util.UUID

/**
 * Autofill Service (ADR 0014). Хранилища не касается: находит поля входа и предлагает одну строку «выбрать запись».
 * Разблокировка, выбор и заполнение — в [AutofillActivity]. Ничего не пишет в журнал.
 */
@RequiresApi(26)
class SanduqAutofillService : AutofillService() {
  override fun onFillRequest(request: FillRequest, cancellationSignal: CancellationSignal, callback: FillCallback) {
    callback.onSuccess(request.fillContexts.lastOrNull()?.structure?.let(::respond))
  }

  /** Сохранения нет (SaveInfo не выставляем), система сюда не придёт. */
  override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) = callback.onSuccess()

  private fun respond(structure: AssistStructure): FillResponse? {
    // Пакет подставляет система: подменённый приложением компонент она заменяет настоящим.
    val client = structure.activityComponent.packageName
    if (client == packageName) return null
    val fields = findLoginFields(readFields(structure)) ?: return null
    val ids = listOfNotNull(fields.username, fields.password, fields.code)
    val trusted = fields.webDomain != null && isTrustedBrowser(packageManager, client)

    val target = FillTarget(
      requestId = UUID.randomUUID().toString(),
      packageName = client,
      webDomain = if (trusted) fields.webDomain else null,
      webScheme = if (trusted) fields.webScheme else null,
      username = fields.username,
      password = fields.password,
      code = fields.code
    )
    val row = chooserRow(this)
    val dataset = Dataset.Builder(row).setAuthentication(openChooser(target).intentSender)
    // Значений нет: до разблокировки и выбора ответ не содержит ничего из хранилища.
    for (id in ids) dataset.setValue(id, null)
    return FillResponse.Builder().addDataset(dataset.build()).build()
  }

  /**
   * IMMUTABLE: дописывать в intent нечего, всё нужное уже внутри. Код случайный, чтобы запрос другого приложения не подменил
   * поля в уже показанной строке. Не ONE_SHOT: отменил — ту же строку можно нажать ещё раз.
   */
  private fun openChooser(target: FillTarget): PendingIntent = PendingIntent.getActivity(
    this,
    SecureRandom().nextInt(),
    target.writeTo(Intent(this, AutofillActivity::class.java)),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_CANCEL_CURRENT
  )
}

@RequiresApi(26)
internal fun chooserRow(context: Context) = RemoteViews(context.packageName, R.layout.sanduq_autofill_row).apply {
  setTextViewText(R.id.sanduq_autofill_text, context.getString(R.string.sanduq_autofill_choose))
}

@RequiresApi(26)
private fun readFields(structure: AssistStructure): List<FieldNode<AutofillId>> {
  val found = mutableListOf<FieldNode<AutofillId>>()

  fun visit(node: AssistStructure.ViewNode, parentDomain: String?, parentScheme: String?) {
    if (node.visibility != View.VISIBLE) return
    val ownDomain = node.webDomain?.takeIf { it.isNotEmpty() }
    val domain = ownDomain ?: parentDomain
    // Схему берём вместе с адресом: чужой фрейм не должен унаследовать https страницы.
    val scheme = if (ownDomain == null) parentScheme else if (Build.VERSION.SDK_INT >= 28) node.webScheme else null
    val id = node.autofillId
    if (id != null && node.autofillType == View.AUTOFILL_TYPE_TEXT && node.isEnabled) {
      found += FieldNode(
        id = id,
        hints = node.autofillHints?.toList() ?: emptyList(),
        html = node.htmlInfo?.takeIf { it.tag.equals("input", ignoreCase = true) }?.attributes
          ?.filter { it.first != null }?.associate { it.first.lowercase() to (it.second ?: "") },
        inputType = node.inputType,
        focused = node.isFocused,
        webDomain = domain,
        webScheme = scheme
      )
    }
    for (i in 0 until node.childCount) visit(node.getChildAt(i), domain, scheme)
  }

  for (i in 0 until structure.windowNodeCount) structure.getWindowNodeAt(i).rootViewNode?.let { visit(it, null, null) }
  return found
}
