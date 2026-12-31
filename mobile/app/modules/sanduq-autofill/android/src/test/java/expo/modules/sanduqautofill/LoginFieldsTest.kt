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

  @Test fun `new password and one-time code are skipped`() {
    assertNull(ids(web("n", "password", focused = true, autocomplete = "new-password")))
    assertNull(ids(web("c", "text", focused = true, autocomplete = "one-time-code"), web("p", "password", domain = "other.example")))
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
