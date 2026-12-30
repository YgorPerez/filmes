package cloud.temestudo.finder

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContextWrapper
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import androidx.activity.ComponentDialog
import androidx.lifecycle.findViewTreeLifecycleOwner
import cloud.temestudo.finder.device.R
import java.util.WeakHashMap

/**
 * The TV's one focus ring (#3327): it lies on what OK would press, in the frame the remote gets there, whatever
 * JavaScript is doing. React Native opens its sheets in windows of their own, which take the ring with the focus.
 */
internal class FocusOutline(private val activity: Activity, private val timing: RingTiming? = null) {
    private val density = activity.resources.displayMetrics.density
    private val roots = WeakHashMap<View, Unit>()

    /** Android TV may move focus before React subscribes to the first row. */
    fun follow(root: View) {
        if (roots.put(root.rootView, Unit) != null) return
        val outline = (timing?.outline() ?: GradientDrawable()).apply {
            setStroke((3 * density).toInt(), activity.token(R.color.finder_fg))
        }
        // React can give a view focus before its first layout or before it becomes clickable.
        var outlined: View? = null
        // Android 9 fails when asked the corners of an outline that has none yet.
        var drawn: FloatArray? = null
        root.viewTreeObserver.addOnPreDrawListener {
            // A link from another app opens its sheet before the page has the window's focus to lose (#3202). The page
            // draws as React Native puts the sheet's place in it.
            if (!root.hasWindowFocus()) sheets().forEach(::follow)
            // What fills the window has nothing beside it to tell it from: a video over the whole TV (#4521).
            val focused = root.rootView.findFocus()
                ?.takeIf { it.isFocused && it.isClickable && it.width > 0 && (it.width < root.width || it.height < root.height) }
            if (focused !== outlined) {
                outlined?.let { if (it.foreground === outline) it.foreground = null }
                outlined = focused
            }
            if (focused != null) {
                val corners = focused.cornerRadii(10f, density)
                if (!corners.contentEquals(drawn)) {
                    outline.cornerRadii = corners
                    drawn = corners
                }
                if (focused.foreground !== outline) focused.foreground = outline
            }
            true
        }
        // A sheet takes the window's focus as it opens, over the page or over another sheet.
        root.viewTreeObserver.addOnWindowFocusChangeListener { here ->
            if (!here) root.post { sheets().forEach(::follow) }
        }
    }

    /** The other windows of this activity. The player's belong to its own. */
    private fun sheets(): List<View> {
        val page = activity.window.decorView
        return windows().filter { root ->
            root !== page && (root.token?.let { it == page.token } ?: ownsModal(root))
        }
    }

    // On API 25 Dialog.show adds a copy of the layout params. When React clears
    // FLAG_NOT_FOCUSABLE, Android replaces it with the original, tokenless params.
    private fun ownsModal(root: View): Boolean {
        val dialog = root.findViewTreeLifecycleOwner() as? ComponentDialog ?: return false
        if (!dialog.isShowing || dialog.window?.peekDecorView() !== root) return false
        var owner = dialog.context
        while (owner is ContextWrapper && owner !is Activity) owner = owner.baseContext
        return owner === activity && !activity.isDestroyed && !activity.isFinishing
    }
}

private val View.token get() = (layoutParams as? WindowManager.LayoutParams)?.token

/** The root of every window of the app.
 * Suppressed: before Android 10 (`WindowInspector`) no public call lists the windows, only this private one. */
@SuppressLint("PrivateApi", "DiscouragedPrivateApi")
private fun windows(): List<View> = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WindowInspector.getGlobalWindowViews()
else runCatching {
    val manager = Class.forName("android.view.WindowManagerGlobal")
    val views = manager.getDeclaredField("mViews").apply { isAccessible = true }
    (views.get(manager.getMethod("getInstance").invoke(null)) as List<*>).filterIsInstance<View>()
}.getOrDefault(emptyList())
