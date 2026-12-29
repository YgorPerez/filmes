package cloud.temestudo.finder

import android.content.Context
import android.os.Build
import android.view.Gravity
import android.widget.TextView

/**
 * A line whose text changes while the lines around it stay put (#2883): it keeps the tallest height
 * it has had at this width, and a character from a fallback font does not make its row taller.
 */
internal open class SteadyText(context: Context) : TextView(context) {
    private var spec = 0
    private var tallest = 0

    init {
        gravity = Gravity.CENTER_HORIZONTAL
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isFallbackLineSpacing = false
    }

    /** A new screen starts from the height of its own text. */
    fun settle() {
        tallest = 0
        requestLayout()
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
        if (spec != widthMeasureSpec) tallest = 0
        spec = widthMeasureSpec
        tallest = maxOf(tallest, measuredHeight)
        setMeasuredDimension(measuredWidth, tallest)
    }
}
