package expo.modules.sanduqautofill

import android.text.InputType

/** Поле чужого экрана — без Android-классов, чтобы разбор проверялся обычными JVM-тестами. */
internal data class FieldNode<I>(
  val id: I,
  /** `View.autofillHints`; браузеры кладут сюда же `autocomplete`. */
  val hints: List<String> = emptyList(),
  /** Атрибуты `<input>` (имена в нижнем регистре); null — обычное поле приложения. */
  val html: Map<String, String>? = null,
  val inputType: Int = 0,
  val focused: Boolean = false,
  /** Документ, которому принадлежит поле; null — не веб-страница. */
  val webDomain: String? = null,
  val webScheme: String? = null
)

/** Либо логин и пароль, либо только код: второй фактор не уходит заодно с паролем. */
internal data class LoginFields<I>(
  val username: I?,
  val password: I?,
  val code: I?,
  val webDomain: String?,
  val webScheme: String?
)

private enum class Kind { USERNAME, PASSWORD, CODE, TEXT, OTHER }

// Имена сравниваются без регистра и разделителей: `new-password`, `newPassword`, `new_password`.
// Почта и телефон сами по себе — не вход: иначе Sanduq предлагал бы себя в каждой форме доставки.
private const val USERNAME_HINT = "username"
private val CONTACT_HINTS = setOf("emailaddress", "email", "phone", "phonenumber", "tel")
private val CODE_HINTS = setOf("onetimecode", "2faappotpcode")
// Код из SMS Sanduq не знает.
private const val SMS_CODE_HINT = "smsotpcode"
private const val NEW_PASSWORD_HINT = "newpassword"
private const val MIN_CODE_LENGTH = 6
private val TEXT_HTML_TYPES = setOf("", "text", "email", "tel")
private val CODE_HTML_TYPES = setOf("", "text", "tel", "number", "password")

private fun plain(hint: String) = hint.lowercase().filter { it.isLetterOrDigit() }

/** Поле для кода целиком: не галочка и не клетка на одну цифру. */
private fun fitsCode(node: FieldNode<*>): Boolean {
  val html = node.html ?: return true
  val length = html["maxlength"]?.toIntOrNull()
  return (html["type"]?.lowercase() ?: "") in CODE_HTML_TYPES && (length == null || length < 0 || length >= MIN_CODE_LENGTH)
}

private fun kindOf(node: FieldNode<*>): Kind {
  // autocomplete="section-a username webauthn" — несколько слов.
  val hints = (node.hints + (node.html?.get("autocomplete")?.split(' ') ?: emptyList())).map(::plain)
  if (hints.any { it == NEW_PASSWORD_HINT || it.startsWith(SMS_CODE_HINT) }) return Kind.OTHER
  if (hints.any { it in CODE_HINTS }) return if (fitsCode(node)) Kind.CODE else Kind.OTHER

  if (node.html != null) {
    val type = node.html["type"]?.lowercase() ?: ""
    // Поле пароля — только настоящее type=password: иначе пароль оказался бы на экране открытым текстом.
    if (type == "password") return Kind.PASSWORD
    if (type !in TEXT_HTML_TYPES) return Kind.OTHER
    return if (USERNAME_HINT in hints) Kind.USERNAME else Kind.TEXT
  }

  val variation = node.inputType and InputType.TYPE_MASK_VARIATION
  when (node.inputType and InputType.TYPE_MASK_CLASS) {
    InputType.TYPE_CLASS_TEXT -> {
      if (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD) return Kind.PASSWORD
      if (variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD) return if (USERNAME_HINT in hints) Kind.USERNAME else Kind.OTHER
    }
    InputType.TYPE_CLASS_NUMBER -> return if (variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD) Kind.PASSWORD else Kind.OTHER
    InputType.TYPE_CLASS_PHONE -> Unit
    // Тип не сообщён (своя отрисовка, не EditText): остаётся только явная подсказка разработчика.
    else -> return when {
      "password" in hints -> Kind.PASSWORD
      USERNAME_HINT in hints -> Kind.USERNAME
      hints.any { it in CONTACT_HINTS } -> Kind.TEXT
      else -> Kind.OTHER
    }
  }
  return if (USERNAME_HINT in hints) Kind.USERNAME else Kind.TEXT
}

/**
 * Поля входа рядом с курсором, в порядке экрана. null — предлагать нечего.
 *
 * Берём только поля того же документа, что и поле с курсором: страница внутри приложения и поля самого приложения не смешиваются
 * (AutoSpill), фрейм с чужого адреса — тоже. Текстовое поле без подсказки — логин, только если сразу за ним идёт пароль:
 * иначе Sanduq предлагал бы себя в каждом поиске.
 */
internal fun <I> findLoginFields(nodes: List<FieldNode<I>>): LoginFields<I>? {
  val focused = nodes.firstOrNull { it.focused } ?: return null
  val fields = nodes.filter { it.webDomain == focused.webDomain && it.webScheme == focused.webScheme }
  val kinds = fields.map(::kindOf)
  val at = fields.indexOf(focused)

  if (kinds[at] == Kind.CODE) {
    // Полей несколько — код разбит по клеткам: целиком он ни в одну не поместится.
    if (kinds.count { it == Kind.CODE } > 1) return null
    return LoginFields(username = null, password = null, code = focused.id, webDomain = focused.webDomain, webScheme = focused.webScheme)
  }

  // Несколько паролей (вход и регистрация рядом): тот, где курсор, иначе ближайший после курсора.
  val password = kinds.indices.firstOrNull { it >= at && kinds[it] == Kind.PASSWORD } ?: -1
  val username = when {
    kinds[at] == Kind.USERNAME -> at
    password < 0 -> -1
    else -> {
      val before = (0 until password).toList()
      before.lastOrNull { kinds[it] == Kind.USERNAME } ?: before.lastOrNull { kinds[it] == Kind.TEXT } ?: -1
    }
  }
  // Курсор в постороннем поле (поиск на странице с формой входа) — не предлагаем.
  if (at != password && at != username) return null
  return LoginFields(
    username = fields.getOrNull(username)?.id,
    password = fields.getOrNull(password)?.id,
    code = null,
    webDomain = focused.webDomain,
    webScheme = focused.webScheme
  )
}
