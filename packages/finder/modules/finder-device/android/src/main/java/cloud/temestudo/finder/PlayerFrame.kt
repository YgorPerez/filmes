package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.view.MotionEvent
import android.widget.FrameLayout

/**
 * The player's layers over one another: the [stage] with the film, and what stands over it. The film takes what an
 * open panel of the [controls] leaves (#3648). It gets there by layout alone, never scaled nor drawn into a texture:
 * its SurfaceView is the window's own layer, which HDR and Dolby Vision need, and the same surface stays, so the
 * decoder and the buffer do not notice.
 */
internal class PlayerFrame(context: Context, private val stage: FrameLayout, private val controls: PlayerControls) : FrameLayout(context) {
    init {
        setBackgroundColor(token(R.color.finder_canvas))
        // Beside the camera too, where the film stops short of the edge.
        stage.setBackgroundColor(token(R.color.finder_subtitle_edge))
        addView(stage, LayoutParams(-1, -1))
    }

    /** The skip and the offers stand over the controls, which have to know of a touch there too (#3650). */
    override fun dispatchTouchEvent(event: MotionEvent) = super.dispatchTouchEvent(event).also {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) controls.touched(event)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val width = MeasureSpec.getSize(widthMeasureSpec)
        val height = MeasureSpec.getSize(heightMeasureSpec)
        val room = controls.filmRoom(width, height)
        (stage.layoutParams as LayoutParams).setMargins(0, 0, width - room.right, height - room.bottom)
        stage.setPadding(room.left, room.top, 0, 0)
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }
}
