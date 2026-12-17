package cloud.temestudo.finder

import android.content.Context
import android.util.TypedValue
import android.view.View
import android.widget.TextView
import kotlin.math.roundToInt

// The design system's tokens for the Kotlin chrome (#1949): theme.ts writes
// res/values/finder_theme.xml from frontend/src/ui/ds/tokens.css, the same
// dark room the web and the React Native screens use.

internal fun Context.token(id: Int) = getColor(id)
internal fun View.token(id: Int) = context.getColor(id)

/** The same token seen through, at [fraction] opacity (a scrim, a glass pill). */
internal fun Int.seenThrough(fraction: Float) = (this and 0xffffff) or ((fraction * 255).roundToInt() shl 24)

/** A step of the type scale (`finder_text_*`), in sp as the web's px. */
internal fun TextView.textToken(id: Int) = setTextSize(TypedValue.COMPLEX_UNIT_PX, resources.getDimension(id))
