package cloud.temestudo.finder

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.util.Base64
import java.io.IOException
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

/** The title as the film draws it (#3959), for the wide card and the player's loading screen. */
internal class FilmLogo private constructor(private val bytes: ByteArray, val bitmap: Bitmap) {
    /** What `film-logo.tsx` draws, with the picture in it: nothing is downloaded twice. */
    fun json(): String = JSONObject()
        .put("uri", "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP))
        .put("width", bitmap.width)
        .put("height", bitmap.height)
        .toString()

    companion object {
        /** A squarer one gets letters too small in the height of a title. */
        private const val SQUAREST = 1.3f
        /** The luminance that stands at about 3:1 on the dark under a title. */
        private const val LIGHT = .15f
        private const val STEPS = 64

        /** The logo at [url], or null for one that would not read as a title. Throws when it does not come. */
        fun read(http: OkHttpClient, url: String): FilmLogo? =
            http.newCall(Request.Builder().url(url).build()).execute().use { response ->
                if (!response.isSuccessful) throw IOException("logo ${response.code}")
                val bytes = response.body?.bytes() ?: throw IOException("logo without a body")
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: throw IOException("logo is no picture")
                FilmLogo(bytes, bitmap).takeIf { bitmap.reads() }
            }

        /** Wide enough for its letters, and mostly light: it goes over a dark picture, and many are drawn in black. */
        private fun Bitmap.reads(): Boolean {
            if (width < height * SQUAREST) return false
            val drawn = (0 until STEPS * STEPS)
                .map { getPixel(it % STEPS * width / STEPS, it / STEPS * height / STEPS) }
                .filter { Color.alpha(it) > 127 }
            return drawn.isNotEmpty() && drawn.count { Color.luminance(it) >= LIGHT } * 2 >= drawn.size
        }
    }
}
