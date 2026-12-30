package cloud.temestudo.finder

import android.app.Activity

/**
 * Gives the window what its views asked of the screen before its first frame. Android notes a `keepScreenOn` set
 * between the window's coming and its first layout, but tells the window only of a later change: the screen went off
 * over a film that began at once (#5842). It tells it also when the attributes are set. For [Activity.onAttachedToWindow].
 */
internal fun Activity.tellWindowWhatViewsAsked() {
    window.decorView.post { window.attributes = window.attributes }
}
