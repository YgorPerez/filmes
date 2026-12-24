package cloud.temestudo.finder

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.view.WindowManager.LayoutParams.FLAG_SECURE
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/**
 * What Android may picture of the app while the Casa's password or its link is on the screen (#3206): the password in
 * nothing, and the link only in a screenshot a Dono takes of its QR, never in Recents. The page hides them by itself as
 * the app leaves the screen, but the picture may come first: so what was covered stays so until the app is back.
 * Called on the main thread.
 */
internal object SecretScreen : ReactActivityLifecycleListener {
    private data class Covered(val password: Boolean = false, val link: Boolean = false)

    /** On the page now. */
    private var shown = Covered()
    /** What the window was last told. */
    private var drawn = Covered()
    private var resumed = false

    fun show(activity: Activity?, password: Boolean, link: Boolean) {
        shown = Covered(password, link)
        activity?.let(::cover)
    }

    private fun cover(activity: Activity) {
        val next = if (resumed) shown else Covered(shown.password || drawn.password, shown.link || drawn.link)
        drawn = next
        activity.window.setFlags(if (next.password) FLAG_SECURE else 0, FLAG_SECURE)
        if (Build.VERSION.SDK_INT >= 33) activity.setRecentsScreenshotEnabled(!next.password && !next.link)
    }

    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        resumed = false
        cover(activity)
    }

    override fun onResume(activity: Activity) {
        resumed = true
        cover(activity)
    }

    override fun onPause(activity: Activity) { resumed = false }
}
