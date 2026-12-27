package cloud.temestudo.finder

import android.graphics.Color

/**
 * The ready colours of the Aparência da legenda (#3945), as packages/finder/subtitle-appearance.ts has them. They are what
 * the Pessoa's profile keeps and not the player's own (DESIGN.md, "Legendas do vídeo"), so they are no `finder_*` resource.
 */
internal object SubtitleColors {
    const val ORANGE = "#FFB52E"
    const val WHITE = "#FFFFFF"
    const val YELLOW = "#FFEB3B"
    const val CYAN = "#4DD0E1"
    const val GREEN = "#8BC34A"
    const val BLACK = "#000000"

    val TEXT = listOf(ORANGE to "Laranja", WHITE to "Branca", YELLOW to "Amarela", CYAN to "Ciano", GREEN to "Verde")

    /** Of the outline and of the background. */
    val DARK = listOf(BLACK to "Preta", "#424242" to "Cinza", "#0D2B52" to "Azul-escura", WHITE to "Branca")

    fun ink(color: String) = Color.parseColor(color)
}
