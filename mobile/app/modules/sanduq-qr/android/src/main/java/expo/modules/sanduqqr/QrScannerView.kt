package expo.modules.sanduqqr

import android.content.Context
import android.util.Size
import android.view.View
import android.view.ViewGroup
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.UseCase
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

// В экспорте Google Authenticator код плотный: в кадре меньше этого его мелкие клетки сливаются.
private val FRAME = Size(1440, 1080)

/** Камера работает, только пока вид на экране. Разрешение спрашивает JS до его показа. */
class QrScannerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onCode by EventDispatcher()
  private val onFailure by EventDispatcher()

  private var camera: ProcessCameraProvider? = null
  private var analysis: ExecutorService? = null
  private val decoder = QrDecoder()
  private var useCases: Array<UseCase> = emptyArray()

  private val preview = PreviewView(context).apply {
    implementationMode = PreviewView.ImplementationMode.COMPATIBLE
    // PreviewView добавляет картинку уже после запуска камеры, а React Native такие виды сам не раскладывает.
    setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
      override fun onChildViewAdded(parent: View?, child: View?) = fill()
      override fun onChildViewRemoved(parent: View?, child: View?) = Unit
    })
  }

  init {
    addView(preview)
  }

  private fun fill() {
    preview.measure(
      MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)
    )
    preview.layout(0, 0, width, height)
  }

  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = fill()

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    val provider = ProcessCameraProvider.getInstance(context)
    provider.addListener({
      // Пока камера запускалась, экран могли закрыть.
      if (isAttachedToWindow) runCatching { start(provider.get()) }.onFailure { onFailure(emptyMap()) }
    }, ContextCompat.getMainExecutor(context))
  }

  override fun onDetachedFromWindow() {
    camera?.unbind(*useCases)
    camera = null
    analysis?.shutdown()
    analysis = null
    super.onDetachedFromWindow()
  }

  private fun start(provider: ProcessCameraProvider) {
    val owner = appContext.currentActivity as? LifecycleOwner ?: throw IllegalStateException("No activity")
    val picture = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
    val frames = ImageAnalysis.Builder()
      .setResolutionSelector(
        ResolutionSelector.Builder()
          .setResolutionStrategy(ResolutionStrategy(FRAME, ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
          .build()
      )
      .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
      .build()
    val executor = Executors.newSingleThreadExecutor()
    analysis = executor
    frames.setAnalyzer(executor, ::analyze)
    useCases = arrayOf(picture, frames)
    camera = provider
    val selector = if (provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
    provider.bindToLifecycle(owner, selector, picture, frames)
  }

  private fun analyze(frame: ImageProxy) {
    val text = frame.use {
      val plane = it.planes[0]
      // В последней строке хвоста может не быть: массив полный, а читаем сколько есть.
      val y = ByteArray(plane.rowStride * it.height)
      plane.buffer.get(y, 0, minOf(plane.buffer.remaining(), y.size))
      decoder.decode(y, plane.rowStride, it.width, it.height)
    }
    if (text != null) post { if (isAttachedToWindow) onCode(mapOf("text" to text)) }
  }
}
