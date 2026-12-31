package expo.modules.sanduqscreenguard

import android.app.Activity
import android.content.Context
import android.os.Bundle
import android.view.WindowManager
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/**
 * FLAG_SECURE на каждое окно приложения, до первого кадра (SECURITY.md §4). Android пересоздаёт MainActivity, а JS остаётся жив:
 * expo-screen-capture второй раз флаг не ставит. Expo находит этот класс сам — по имени `*Package` и импорту `Package`.
 */
class SanduqScreenGuardPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(SecureWindowListener())
}

private class SecureWindowListener : ReactActivityLifecycleListener {
  // Окно берём из аргумента, а не из appContext.currentActivity: текущим может быть другое окно.
  override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
    activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
  }
}
