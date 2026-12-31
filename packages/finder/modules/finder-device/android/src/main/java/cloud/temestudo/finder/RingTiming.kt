package cloud.temestudo.finder

import android.graphics.Canvas
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.HorizontalScrollView

/** Opt-in TV measurement. Tags stay in memory. Only timestamps and key codes leave the process. */
internal class RingTiming(private val emit: (String) -> Unit = { Log.i("RingTiming", it) }) {
    private var target: String? = null
    private var key = 0L
    private var focused: View? = null

    fun keyDown(event: KeyEvent, from: View?) {
        if (event.action != KeyEvent.ACTION_DOWN) return
        target = null
        focused = null
        if (event.repeatCount != 0 || from == null) return
        val step = when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_RIGHT -> 1
            KeyEvent.KEYCODE_DPAD_LEFT -> -1
            else -> return
        }
        val at = System.nanoTime()
        val card = cardOf(from) ?: return
        val row = card.parent as ViewGroup
        val neighbor = row.getChildAt(row.indexOfChild(card) + step) ?: return
        target = poster(neighbor) ?: return
        key = event.eventTime
        emit("key $key $at ${event.keyCode}")
    }

    fun focus(view: View?) {
        focused = null
        if (target == null || view?.tag != target) return
        focused = view
        emit("focus $key ${System.nanoTime()} 0")
    }

    fun outline() = object : GradientDrawable() {
        override fun draw(canvas: Canvas) {
            super.draw(canvas)
            val view = callback as? View ?: return
            if (view.foreground === this && canvas.isHardwareAccelerated && !bounds.isEmpty) drawn(view)
        }
    }

    fun drawn(view: View) {
        if (view !== focused || view.tag != target || !view.isFocused || !view.hasWindowFocus()) return
        val at = System.nanoTime()
        val card = cardOf(view) ?: return
        val scroll = card.parent.parent as HorizontalScrollView
        if (card.x != scroll.scrollX.toFloat() || !view.getGlobalVisibleRect(Rect())) return
        target = null
        focused = null
        emit("draw $key $at ${view.drawingTime}")
    }

    private fun cardOf(view: View): View? = generateSequence(view) { it.parent as? View }
        .firstOrNull { (it.parent?.parent as? HorizontalScrollView)?.tag == RowSlide.ROW }

    private fun poster(view: View): String? {
        val tag = view.tag as? String
        if (tag != null && tag.startsWith("poster/") && !tag.endsWith(RowSlide.SEE_ALL)) return tag
        if (view is ViewGroup) {
            for (i in 0 until view.childCount) poster(view.getChildAt(i))?.let { return it }
        }
        return null
    }
}
