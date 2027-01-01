package expo.modules.sanduqqr

import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.LuminanceSource
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.ReaderException
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

private val HINTS = mapOf(DecodeHintType.TRY_HARDER to true)

/**
 * QR-код в кадре камеры; null — не найден. Без Android-классов, чтобы проверялось обычными JVM-тестами.
 * [luminance] — плоскость Y, [rowStride] — её строка вместе с хвостом. Поворот кадра не важен: QR-код читается под любым углом.
 */
internal fun decodeQr(luminance: ByteArray, rowStride: Int, width: Int, height: Int): String? {
  val source = PlanarYUVLuminanceSource(luminance, rowStride, height, 0, 0, width, height, false)
  // Светлый код на тёмном фоне рисуют сайты с тёмной темой.
  return read(source) ?: read(source.invert())
}

private fun read(source: LuminanceSource): String? = try {
  QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source)), HINTS).text
} catch (_: ReaderException) {
  null
}
