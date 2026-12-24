package cloud.temestudo.finder

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View.MeasureSpec
import androidx.media3.common.text.Cue
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SubtitleTest {
    @Test fun everySourceRendersTheChosenColorAndSize() {
        val profile = JSONObject("""{"preferredAudioLanguage":"en","fallbackAudioLanguage":"pt",
            "subtitleLanguage":"pt","subtitlesOnlyWhenAudioDiffers":true,
            "subtitleSize":"large","subtitleStyle":"yellow"}""")
        fun renderedPixels(plan: FinderPlaybackPlan): Int {
            val player = titleView(RuntimeEnvironment.getApplication(), TitlePlayback(plan))
            val view = requireNotNull(player.subtitleView)
            view.setCues(listOf(Cue.Builder().setText("Inverno").build()))
            val size = MeasureSpec.makeMeasureSpec(600, MeasureSpec.EXACTLY)
            view.measure(size, size)
            view.layout(0, 0, 600, 600)
            val bitmap = Bitmap.createBitmap(600, 600, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            val pixels = IntArray(600 * 600)
            bitmap.getPixels(pixels, 0, 600, 0, 0, 600, 600)
            return pixels.count { it == 0xFFFFEB3B.toInt() }
        }
        val plan = FinderPlaybackPlan.of(profile)
        val small = renderedPixels(plan.copy(appearance = plan.appearance.copy(size = "small")))
        assertTrue(small > 0)
        repeat(2) { assertTrue(renderedPixels(plan) > small) }
    }
}
