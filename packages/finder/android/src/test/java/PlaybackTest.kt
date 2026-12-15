package cloud.temestudo.finder

import android.app.Application
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlaybackTest {
    @Test fun keepsTheChoosersLanguageAndSubtitlePreferences() {
        val plan = FinderPlaybackPlan.of(JSONObject("""{
            "preferredAudioLanguage":"pt-BR", "fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR", "subtitlesOnlyWhenAudioDiffers":true,
            "subtitleSize":"large", "subtitleStyle":"yellow"
        }"""))
        assertEquals("pt-br", plan.audioLanguage)
        assertEquals("en", plan.secondaryAudioLanguage)
        assertEquals("pt-br", plan.subtitleLanguage)
        assertTrue(plan.subtitlesOnlyWhenAudioDiffers)
        assertEquals(130, plan.subtitleSizePercent)
        assertEquals(0xFFFFEB3B.toInt(), plan.subtitleTextColor)
    }
}
