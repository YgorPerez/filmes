package cloud.temestudo.finder

import cloud.temestudo.finder.device.BuildConfig

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.view.Gravity
import android.widget.TextView
import androidx.core.graphics.PathParser
import java.util.Locale
import kotlin.math.roundToInt
import org.json.JSONObject

// A language's short code and its flag (#3646), the same in Fonte, Legenda and Qualidade: the port of
// packages/finder/language-flags.ts. The codes and the drawings are language-flags.json's, which
// build.gradle puts in BuildConfig. SourceCardTest reads the web's examples.

/** How a language is shown. The code always comes with the flag; a language with no flag of its own has only the code. */
internal data class LanguageMark(val code: String, val flag: String? = null)

private val drawn by lazy { JSONObject(BuildConfig.LANGUAGE_FLAGS) }

/** Portuguese and Spanish are told apart by region; Spanish of any country but Spain is Latin American. */
private fun regional(tag: String): String {
    val base = languageBase(tag)
    val region = tag.trim().uppercase(Locale.ROOT).split('-', '_').getOrNull(1).orEmpty()
    return when {
        base == "pt" && region == "PT" -> "pt-PT"
        base == "es" && region.isNotEmpty() && region != "ES" -> "es-419"
        else -> base
    }
}

private fun known(language: String) = drawn.getJSONObject("languages").optJSONObject(language)

/** `pt-BR` is PT with Brazil's flag, `es-419` is LAT with Mexico's, `de` is only DE. */
internal fun languageMark(tag: String): LanguageMark {
    val language = regional(tag)
    return known(language)?.let { LanguageMark(it.getString("code"), it.optString("flag").ifEmpty { null }) }
        ?: LanguageMark(language.uppercase(Locale.ROOT))
}

/** A name that is not left to the system, which may write it another way: "híndi". */
internal fun nameOfOurs(code: String) = known(languageBase(code))?.optString("name")?.ifEmpty { null }

/** The language inside a sentence: `inglês`, `espanhol latino`. */
internal fun languageInWords(tag: String): String = inWords(tag)

private val inWords = OfTag { tag ->
    val language = regional(tag)
    known(language)?.optString("name")?.ifEmpty { null }
        ?: languageName(language).lowercase(Locale.forLanguageTag("pt-BR"))
}

/** The drawing of [flag], [height] px tall. */
internal class FlagDrawable(flag: String, private val height: Int) : Drawable() {
    private var faded = 255
    private val scale = height / drawn.getInt("height").toFloat()
    private val shapes = drawn.getJSONObject("flags").getJSONArray(flag).let { paths ->
        List(paths.length()) { i ->
            val path = paths.getJSONObject(i)
            PathParser.createPathFromPathData(path.getString("d")) to
                Paint(Paint.ANTI_ALIAS_FLAG).apply { color = path.getInt("fill") }
        }
    }

    override fun getIntrinsicHeight() = height
    override fun getIntrinsicWidth() = (drawn.getInt("width") * scale).roundToInt()

    override fun draw(canvas: Canvas) {
        // One layer: the shapes cover each other, and faded one by one they would show through.
        canvas.saveLayerAlpha(null, faded)
        canvas.translate(bounds.left.toFloat(), bounds.top.toFloat())
        canvas.scale(scale, scale)
        for ((path, paint) in shapes) canvas.drawPath(path, paint)
        canvas.restore()
    }

    override fun setAlpha(alpha: Int) {
        faded = alpha
        invalidateSelf()
    }

    override fun setColorFilter(filter: ColorFilter?) {
        for ((_, paint) in shapes) paint.colorFilter = filter
        invalidateSelf()
    }

    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.TRANSLUCENT
}

/**
 * [mark] as its code, in [ink] and of the [size] of a text token, with the flag before it. The flag grows with the text. An [unsure] one is faded, with
 * "?". Who shows it says the language in words to the screen reader ([languageInWords]).
 */
internal fun languageMarkView(context: Context, mark: LanguageMark, ink: ColorStateList, size: Int, unsure: Boolean = false) = TextView(context).apply {
    text = if (unsure) mark.code + "?" else mark.code
    typeface = cinemaFont("archivo-regular")
    textToken(size)
    setTextColor(ink)
    gravity = Gravity.CENTER_VERTICAL
    maxLines = 1
    mark.flag?.let { name ->
        val flag = FlagDrawable(name, textSize.roundToInt()).apply { if (unsure) alpha = 128 }
        setCompoundDrawablesRelativeWithIntrinsicBounds(flag, null, null, null)
        compoundDrawablePadding = dp(3)
    }
}
