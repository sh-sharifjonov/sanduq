package expo.modules.sanduqqr

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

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

  private fun decode(y: ByteArray) = decodeQr(y, STRIDE, WIDTH, HEIGHT)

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

  @Test fun `nothing in the frame`() {
    assertNull(decode(ByteArray(STRIDE * HEIGHT) { 127 }))
  }
}
