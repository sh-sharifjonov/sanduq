package expo.modules.sanduqqr

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.sin

private const val WIDTH = 1920
private const val HEIGHT = 1080
private const val STRIDE = 1984

class QrDecoderTest {
  /** Кадр с QR-кодом посередине; [quarter] — повернуть на четверть оборота, [light] — светлый код на тёмном. */
  private fun frame(text: String, size: Int = 700, quarter: Boolean = false, light: Boolean = false): ByteArray {
    val code = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, mapOf(EncodeHintType.CHARACTER_SET to "UTF-8"))
    val dark = (if (light) 220 else 30).toByte()
    val back = (if (light) 30 else 220).toByte()
    val y = ByteArray(STRIDE * HEIGHT) { back }
    for (r in 0 until size) for (c in 0 until size) {
      if (if (quarter) code[r, size - 1 - c] else code[c, r]) y[(r + (HEIGHT - size) / 2) * STRIDE + c + (WIDTH - size) / 2] = dark
    }
    return y
  }

  /** Сколько попыток даём: камера шлёт кадры, и каждый следующий готовится иначе. */
  private fun decode(y: ByteArray, frames: Int = 4): String? {
    val decoder = QrDecoder()
    return (1..frames).firstNotNullOfOrNull { decoder.decode(y, STRIDE, WIDTH, HEIGHT) }
  }

  /** Кадр с руки: экран с кодом снят под углом, не в фокусе, с шумом и сеткой пикселей экрана. */
  private fun handHeld(text: String, seed: Long): ByteArray {
    val code = QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 1, 1, mapOf(EncodeHintType.CHARACTER_SET to "UTF-8", EncodeHintType.MARGIN to 4))
    val random = Random(seed)
    val n = code.width
    val side = 780.0
    val tilt = 0.05 + random.nextDouble() * 0.05
    val turn = random.nextGaussian() * 0.15
    fun light(r: Double, c: Double): Double {
      val x = (c - WIDTH / 2) / side
      val y = (r - HEIGHT / 2) / side
      val depth = 1 + tilt * x + tilt * y
      val u = ((x + turn * y) / depth + 0.5) * n
      val v = ((y - turn * x) / depth + 0.5) * n
      return if (u < 0 || v < 0 || u >= n || v >= n) 110.0 else if (code[u.toInt(), v.toInt()]) 25.0 else 235.0
    }
    val sharp = DoubleArray(WIDTH * HEIGHT) { light((it / WIDTH).toDouble(), (it % WIDTH).toDouble()) * (1 + 0.1 * sin(it % WIDTH * 0.9) * sin(it / WIDTH * 0.83)) }
    val y = ByteArray(STRIDE * HEIGHT)
    for (r in 2 until HEIGHT - 2) for (c in 2 until WIDTH - 2) {
      var sum = 0.0
      for (dr in -2..2) for (dc in -2..2) sum += sharp[(r + dr) * WIDTH + c + dc]
      y[r * STRIDE + c] = (sum / 25 + random.nextGaussian() * 10).coerceIn(0.0, 255.0).toInt().toByte()
    }
    return y
  }

  /** Один неудачный кадр не страшен: рука двигается, и следующий будет другим. Неверный текст не допускается никогда. */
  private fun assertMostRead(uri: String) {
    val read = List(10) { decode(handHeld(uri, it.toLong())) }.filterNotNull()
    assertEquals(setOf(uri), read.toSet())
    assertTrue("read ${read.size} of 10", read.size >= 8)
  }

  @Test fun `site code, also rotated and light on dark`() {
    val uri = "otpauth://totp/GitHub:me?secret=JBSWY3DPEHPK3PXP&issuer=GitHub"
    assertEquals(uri, decode(frame(uri)))
    assertEquals(uri, decode(frame(uri, quarter = true)))
    assertEquals(uri, decode(frame(uri, light = true)))
  }

  @Test fun `dense export of ten accounts`() {
    val uri = "otpauth-migration://offline?data=" + "CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZTAC".repeat(10)
    assertEquals(uri, decode(frame(uri)))
  }

  @Test fun `hand-held frames of a site code`() {
    val uri = "otpauth://totp/GitHub:me@example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=GitHub"
    assertMostRead(uri)
  }

  @Test fun `hand-held frames of an export`() {
    val uri = "otpauth-migration://offline?data=" + "CjEKCkhlbGxvId6tvu8SGEV4YW1wbGU6YWxpY2VAZ29vZ2xlLmNvbRoHRXhhbXBsZTAC".repeat(3)
    assertMostRead(uri)
  }

  @Test fun `nothing in the frame`() {
    assertNull(decode(ByteArray(STRIDE * HEIGHT) { 127 }))
  }
}
