package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView

/** The resolver uses the series id for every episode. Downloads carry it in show. */
internal class Picture(context: Context, private val film: String) {
    private val saved = context.getSharedPreferences("picture", Context.MODE_PRIVATE)
    private val modes = listOf(
        "Ajustar" to AspectRatioFrameLayout.RESIZE_MODE_FIT,
        "Preencher" to AspectRatioFrameLayout.RESIZE_MODE_ZOOM,
        "Esticar" to AspectRatioFrameLayout.RESIZE_MODE_FILL
    )

    fun applyTo(view: PlayerView) {
        view.setBackgroundColor(view.token(R.color.finder_subtitle_edge))
        view.setShutterBackgroundColor(view.token(R.color.finder_subtitle_edge))
        view.resizeMode = modes.firstOrNull { it.second == saved.getInt(film, -1) }?.second ?: modes.first().second
    }

    fun section(view: PlayerView) = PanelSection("picture", PlayerOptions.label("picture"),
        modes.map { (label, mode) ->
            PanelChoice(label, view.resizeMode == mode) {
                view.resizeMode = mode
                saved.edit().putInt(film, mode).apply()
            }
        })
}
