package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import org.robolectric.RuntimeEnvironment
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class PlaybackTest {
    @Test fun browserIntentOpensFinderForTheExactEpisode() {
        val app = RuntimeEnvironment.getApplication()
        val link = "intent://play/tt9000102/2/7#Intent;scheme=finder;package=${app.packageName};end"
        val intent = Intent.parseUri(link, Intent.URI_INTENT_SCHEME).addCategory(Intent.CATEGORY_BROWSABLE)
        assertEquals("finder://play/tt9000102/2/7", intent.dataString)
        assertEquals(MainActivity::class.java.name, intent.resolveActivity(app.packageManager)?.className)
    }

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
