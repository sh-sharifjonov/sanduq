package expo.modules.sanduqautofill

import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Build
import java.security.MessageDigest

/**
 * Браузеры, которым верим в адресе сайта, и SHA-256 их сертификатов подписи (ADR 0014). Имя пакета без подписи ничего не значит:
 * приложение с таким же именем можно собрать и поставить на телефон, где настоящего браузера нет.
 * Источник — список Google для Credential Manager (только release-ключи), 2026-12-31.
 */
internal val TRUSTED_BROWSERS: Map<String, Set<String>> = mapOf(
  "com.android.chrome" to setOf(
    "f0fd6c5b410f25cb25c3b53346c8972fae30f8ee7411df910480ad6b2d60db83"
  ),
  "com.chrome.beta" to setOf(
    "da633d34b69e63ae2103b49d53ce052fc5f7f3c53aab94fdc2a208bdfd14249c",
    "3d7a1223019aa39d9ea0e3436ab7c0896bfb4fb679f4de5fe7c23f326c8f994a"
  ),
  "com.chrome.dev" to setOf(
    "9044ee5fee4bbc5e21dd44665431c4eb1f1f71a32716a0bc927bcbb39233cabf",
    "3d7a1223019aa39d9ea0e3436ab7c0896bfb4fb679f4de5fe7c23f326c8f994a"
  ),
  "org.mozilla.firefox" to setOf(
    "a78b62a5165b4494b2fead9e76a280d22d937fee6251aece599446b2ea319b04"
  ),
  "org.mozilla.firefox_beta" to setOf(
    "a78b62a5165b4494b2fead9e76a280d22d937fee6251aece599446b2ea319b04"
  ),
  "org.mozilla.focus" to setOf(
    "6203a473be36d64ee37f87fa500edbc79eab930610ab9b9fa4ca7d5c1f1b4ffc"
  ),
  "org.mozilla.klar" to setOf(
    "6203a473be36d64ee37f87fa500edbc79eab930610ab9b9fa4ca7d5c1f1b4ffc"
  ),
  "com.microsoft.emmx" to setOf(
    "01e1999710a82c2749b4d50c445dc85d670b6136089d0a766a73827c82a1eac9"
  ),
  "com.brave.browser" to setOf(
    "9c2db70513515fdbfbbc585b3edf3d7123d4dc67c94ffd306361c1d79bbf18ac"
  ),
  "com.sec.android.app.sbrowser" to setOf(
    "34df0e7a9f1cf1892e45c056b4973cd81ccf148a4050d11aea4ac5a65f900a42"
  ),
  "com.opera.browser" to setOf(
    "5d6afbf87f652af04647ada0df634cf22370900b164b09d50bd23aa2cb5285b8"
  ),
  "com.opera.mini.native" to setOf(
    "57acbc525f1b2ebd19196cd6f014397cc910fd18841e0ae850febc3e1e593ff2"
  ),
  "com.vivaldi.browser" to setOf(
    "e8a78544655ba8c09817f732768f5689b1662ec4b2bc5a0bc0ec138d33ca3d1e"
  ),
  "com.yandex.browser" to setOf(
    "aca405ded8b25cb2e8c6da69425d2b4307d087c1276fc06ad5942731ccc51dba"
  ),
  "com.duckduckgo.mobile.android" to setOf(
    "bb7bb31c573c46a1da7fc5c528a6acf432108456feec50810c7f33694eb3d2d4"
  )
)

private fun hexToBytes(hex: String) = ByteArray(hex.length / 2) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }

private fun sha256Hex(signature: Signature): String =
  MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { "%02x".format(it) }

/** Известный браузер с верной подписью. Любая ошибка — «не доверяем». */
@SuppressLint("PackageManagerGetSignatures")
internal fun isTrustedBrowser(packages: PackageManager, packageName: String): Boolean {
  val known = TRUSTED_BROWSERS[packageName] ?: return false
  return try {
    if (Build.VERSION.SDK_INT >= 28) {
      known.any { packages.hasSigningCertificate(packageName, hexToBytes(it), PackageManager.CERT_INPUT_SHA256) }
    } else {
      @Suppress("DEPRECATION")
      val signatures = packages.getPackageInfo(packageName, PackageManager.GET_SIGNATURES).signatures
      // Подписей несколько — сверяем все: до Android 9 лишнюю можно было подсунуть (Fake ID).
      !signatures.isNullOrEmpty() && signatures.all { sha256Hex(it) in known }
    }
  } catch (_: PackageManager.NameNotFoundException) {
    false
  }
}
