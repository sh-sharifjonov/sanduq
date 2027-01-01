package expo.modules.sanduqqr

import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

private val HINTS = mapOf(DecodeHintType.TRY_HARDER to true)

/** Как подготовить кадр: [radius] — сгладить шум и сетку пикселей экрана, [shrink] — уменьшить. Крупный код лучше читается мелким, плотный — в полном размере. */
private class Look(val radius: Int, val shrink: Int)
private val LOOKS = listOf(Look(1, 1), Look(0, 2), Look(0, 1), Look(0, 3))

/**
 * QR-код в кадрах камеры. ZXing читает ровную картинку, но на кадре с руки часто ошибается, поэтому кадры по очереди готовятся по-разному:
 * код держат перед камерой секунды, а одна попытка — доли. Без Android-классов, чтобы проверялось обычными JVM-тестами.
 */
internal class QrDecoder {
  private var next = 0

  /**
   * null — в этом кадре не найден. [luminance] — плоскость Y, [rowStride] — её строка вместе с хвостом.
   * Поворот кадра не важен: QR-код читается под любым углом.
   */
  fun decode(luminance: ByteArray, rowStride: Int, width: Int, height: Int): String? {
    val look = LOOKS[next]
    next = (next + 1) % LOOKS.size
    val w = width / look.shrink
    val h = height / look.shrink
    val source = if (look.radius == 0 && look.shrink == 1) {
      PlanarYUVLuminanceSource(luminance, rowStride, height, 0, 0, width, height, false)
    } else {
      PlanarYUVLuminanceSource(average(luminance, rowStride, width, height, look, w, h), w, h, 0, 0, w, h, false)
    }
    // Светлый код на тёмном фоне рисуют сайты с тёмной темой.
    return read(source) ?: read(source.invert())
  }
}

private fun read(source: LuminanceSource): String? = try {
  QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source)), HINTS).text
} catch (_: ReaderException) {
  null
} catch (_: RuntimeException) {
  // На случайном узоре ZXing может выйти за границы массива: это «не найден», а не причина уронить приложение.
  null
}

/** Средняя яркость вокруг каждой точки результата; через таблицу сумм, чтобы размер окна не влиял на скорость. */
private fun average(y: ByteArray, stride: Int, width: Int, height: Int, look: Look, w: Int, h: Int): ByteArray {
  val line = width + 1
  val sums = IntArray(line * (height + 1)) // 255 × пиксели кадра помещается в Int до 8 Мп
  for (r in 0 until height) {
    var row = 0
    for (c in 0 until width) {
      row += y[r * stride + c].toInt() and 0xff
      sums[(r + 1) * line + c + 1] = sums[r * line + c + 1] + row
    }
  }
  val out = ByteArray(w * h)
  for (r in 0 until h) {
    val top = maxOf(0, r * look.shrink - look.radius)
    val bottom = minOf(height, (r + 1) * look.shrink + look.radius)
    for (c in 0 until w) {
      val left = maxOf(0, c * look.shrink - look.radius)
      val right = minOf(width, (c + 1) * look.shrink + look.radius)
      val sum = sums[bottom * line + right] - sums[top * line + right] - sums[bottom * line + left] + sums[top * line + left]
      out[r * w + c] = (sum / ((bottom - top) * (right - left))).toByte()
    }
  }
  return out
}
