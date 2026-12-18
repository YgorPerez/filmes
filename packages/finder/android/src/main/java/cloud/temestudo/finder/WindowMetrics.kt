package cloud.temestudo.finder

import android.content.Context
import com.facebook.react.uimanager.DisplayMetricsHolder

/**
 * React Native re-reads the window size only when the display rotation changes, and from the
 * Application, whose metrics can still be the landscape ones when the phone player closes (#2096).
 * Reads them again from the activity whenever they disagree, and says whether they changed.
 */
internal fun refreshWindowMetrics(context: Context): Boolean {
    val held = runCatching { DisplayMetricsHolder.getWindowDisplayMetrics() }.getOrNull() ?: return false
    val real = context.resources.displayMetrics
    if (held === real || (held.widthPixels == real.widthPixels && held.heightPixels == real.heightPixels)) return false
    DisplayMetricsHolder.initDisplayMetrics(context)
    return true
}
