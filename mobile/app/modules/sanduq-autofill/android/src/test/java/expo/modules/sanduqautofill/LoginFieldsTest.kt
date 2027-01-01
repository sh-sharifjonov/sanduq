package expo.modules.sanduqautofill

import android.text.InputType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val TEXT = InputType.TYPE_CLASS_TEXT
private const val SECRET = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD

class LoginFieldsTest {
  private fun web(id: String, type: String?, focused: Boolean = false, autocomplete: String = "", domain: String = "example.com") = FieldNode(
    id = id,
    html = listOfNotNull(type?.let { "type" to it }, "autocomplete" to autocomplete).toMap(),
    focused = focused,
    webDomain = domain,
    webScheme = "https"
  )

  private fun ids(vararg nodes: FieldNode<String>) = findLoginFields(nodes.toList())?.let { it.username to it.password }

  private fun code(vararg nodes: FieldNode<String>) = findLoginFields(nodes.toList())?.code

  @Test fun `web login form, cursor in either field`() {
    assertEquals("u" to "p", ids(web("u", "text", focused = true), web("p", "password")))
    assertEquals("u" to "p", ids(web("u", "email"), web("p", "password", focused = true)))
    val f = findLoginFields(listOf(web("u", null, focused = true), web("p", "password")))!!
    assertEquals("example.com", f.webDomain)
    assertEquals("https", f.webScheme)
  }

  @Test fun `username step without a password needs an explicit hint`() {
    assertEquals("u" to null, ids(web("u", "email", focused = true, autocomplete = "section-a username webauthn")))
    assertNull(ids(web("q", "text", focused = true)))
    assertNull(ids(web("e", "email", focused = true, autocomplete = "email")))
  }

  @Test fun `search box on a page with a login form is not offered`() {
    assertNull(ids(web("q", "text", focused = true), web("u", "text"), web("p", "password")))
    assertNull(ids(web("q", "search", focused = true), web("p", "password")))
  }

  @Test fun `password goes only into a real password input`() {
    assertNull(ids(web("x", "text", focused = true, autocomplete = "current-password")))
    assertEquals("u" to "p", ids(web("u", "text"), web("p", "password", focused = true), web("x", "text", autocomplete = "current-password")))
  }

  @Test fun `one-time code - only the field with the cursor, never together with the password`() {
    val github = FieldNode("c", html = mapOf("type" to "text", "autocomplete" to "one-time-code"), focused = true, webDomain = "example.com", webScheme = "https")
    val f = findLoginFields(listOf(web("u", "text"), web("p", "password"), github))!!
    assertEquals("c", f.code)
    assertEquals(null to null, f.username to f.password)
    assertEquals("example.com", f.webDomain)
    // Курсор в поле пароля: код не уходит.
    val login = findLoginFields(listOf(web("u", "text"), web("p", "password", focused = true), web("c", "text", autocomplete = "one-time-code")))!!
    assertEquals("u" to "p", login.username to login.password)
    assertNull(login.code)
    assertEquals("c", code(web("c", "password", focused = true, autocomplete = "one-time-code")))
    assertEquals("c", code(FieldNode("c", hints = listOf("2faAppOTPCode"), inputType = InputType.TYPE_CLASS_NUMBER, focused = true)))
  }

  @Test fun `one-time code split into boxes, sent by SMS or not marked is not offered`() {
    fun box(id: String, focused: Boolean = false, max: String = "1") =
      FieldNode(id, html = mapOf("type" to "text", "autocomplete" to "one-time-code", "maxlength" to max), focused = focused)
    assertNull(code(box("1", focused = true)))
    assertNull(code(web("1", "text", focused = true, autocomplete = "one-time-code"), web("2", "text", autocomplete = "one-time-code")))
    assertEquals("c", code(box("c", focused = true, max = "6")))
    assertNull(code(FieldNode("s", hints = listOf("smsOTPCode"), inputType = InputType.TYPE_CLASS_NUMBER, focused = true)))
    assertNull(code(web("x", "text", focused = true)))
    assertNull(code(web("x", "checkbox", focused = true, autocomplete = "one-time-code")))
  }

  @Test fun `new password is skipped`() {
    assertNull(ids(web("n", "password", focused = true, autocomplete = "new-password")))
    assertNull(ids(FieldNode("n", hints = listOf("newPassword"), inputType = SECRET, focused = true)))
  }

  @Test fun `fields of another document are never mixed in`() {
    // AutoSpill: страница внутри приложения и поля самого приложения.
    val page = web("page", "password", focused = true)
    val native = FieldNode("native", inputType = TEXT)
    assertEquals(null to "page", ids(native, page, FieldNode("native2", inputType = SECRET)))
    assertEquals(null to "page", ids(web("frame", "text", domain = "evil.example"), page))
    assertEquals(null to "page", ids(web("frame", "text").copy(webScheme = "http"), page))
  }

  @Test fun `native app fields`() {
    assertEquals("u" to "p", ids(FieldNode("u", inputType = TEXT), FieldNode("p", inputType = SECRET, focused = true)))
    assertEquals("u" to null, ids(FieldNode("u", hints = listOf("username"), inputType = TEXT, focused = true)))
    assertEquals(null to "p", ids(FieldNode("p", hints = listOf("password"), focused = true)))
    assertEquals("e" to "p", ids(FieldNode("e", hints = listOf("emailAddress"), focused = true), FieldNode("p", hints = listOf("password"))))
    assertNull(ids(FieldNode("x", focused = true)))
    // Показанный «глазом» пароль — открытый текст: не заполняем.
    assertNull(ids(FieldNode("v", inputType = TEXT or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD, focused = true)))
  }

  @Test fun `several passwords - the focused one, then the next after the cursor`() {
    assertEquals("u" to "b", ids(web("a", "password"), web("u", "text"), web("b", "password", focused = true)))
    assertEquals("u" to "b", ids(web("a", "password"), web("u", "text", focused = true), web("b", "password")))
    // Поле после формы входа: пароль выше по странице не трогаем.
    assertEquals("u" to null, ids(web("a", "password"), web("u", "text", focused = true, autocomplete = "username")))
  }

  @Test fun `nothing without a cursor`() {
    assertNull(ids(web("u", "text"), web("p", "password")))
    assertNull(findLoginFields(emptyList<FieldNode<String>>()))
  }

  @Test fun `browser certificates are SHA-256 in lower-case hex`() {
    for ((name, certificates) in TRUSTED_BROWSERS) {
      assertTrue(name, certificates.isNotEmpty() && certificates.all { Regex("[0-9a-f]{64}").matches(it) })
    }
  }
}
