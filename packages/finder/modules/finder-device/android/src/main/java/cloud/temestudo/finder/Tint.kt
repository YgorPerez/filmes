package cloud.temestudo.finder

import kotlin.math.abs
import kotlin.math.pow

/** A colour's red, green and blue, 0 to 1. */
internal fun channels(color: String) = listOf(1, 3, 5).map { color.substring(it, it + 2).toInt(16) / 255.0 }

/** WCAG's relative luminance. */
private fun luminance(rgb: List<Double>) = rgb.map { if (it <= .04045) it / 12.92 else ((it + .055) / 1.055).pow(2.4) }
    .zip(listOf(.2126, .7152, .0722)) { part, weight -> part * weight }.sum()

internal fun contrast(one: List<Double>, other: List<Double>): Double {
    val lights = listOf(luminance(one), luminance(other))
    return (lights.max() + .05) / (lights.min() + .05)
}

/**
 * A colour as the sliders of "Outra cor" move it (#3945): the hue in degrees, the other two in percent. A port of `Tint`
 * in packages/finder/subtitle-appearance.ts.
 */
internal data class Tint(val hue: Double, val saturation: Double, val light: Double) {
    /** A grey has no hue to turn, nor has black or white: they take a full one. */
    fun turned(to: Int) = Tint(to.toDouble(), if (saturation == 0.0) 100.0 else saturation, if (light > 0 && light < 100) light else 50.0)

    fun color(): String {
        val middle = light / 100
        val reach = saturation / 100 * minOf(middle, 1 - middle)
        return listOf(0, 8, 4).joinToString("", "#") { from ->
            val at = (from + hue / 30) % 12
            "%02X".format(Math.round((middle - reach * maxOf(-1.0, minOf(at - 3, 9 - at, 1.0))) * 255))
        }
    }

    companion object {
        fun of(color: String): Tint {
            val (r, g, b) = channels(color)
            val most = maxOf(r, g, b)
            val span = most - minOf(r, g, b)
            val light = most - span / 2
            if (span == 0.0) return Tint(0.0, 0.0, light * 100)
            val sixth = when (most) {
                r -> ((g - b) / span + 6) % 6
                g -> (b - r) / span + 2
                else -> (r - g) / span + 4
            }
            return Tint(sixth * 60, span / (1 - abs(2 * light - 1)) * 100, light * 100)
        }
    }
}
