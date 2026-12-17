package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.view.View
import android.widget.FrameLayout
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SkipMarkersTest {
    private val markers = EpisodeMarkers.of(JSONObject(
        """{"recap":{"start":0,"end":8.5},"intro":{"start":10,"end":30},"credits":{"start":50,"end":60}}"""))!!

    @Test fun theRecapAndTheIntroOfferTheirSkipUntilHalfASecondBeforeTheirEnd() {
        assertEquals(EpisodeMarkers.Skip("Pular resumo", 8500), markers.skipAt(0))
        assertEquals(EpisodeMarkers.Skip("Pular abertura", 30000), markers.skipAt(12000))
        for (ms in listOf(9000L, 29600L, 40000L, 52000L)) assertNull(markers.skipAt(ms))
    }

    @Test fun theCreditsStartWhereTheirMarkerDoes() {
        assertFalse(markers.inCredits(49900))
        assertTrue(markers.inCredits(50000))
        assertFalse(EpisodeMarkers.of(JSONObject("""{"intro":{"start":10,"end":30}}"""))!!.inCredits(59000))
    }

    @Test fun anEpisodeWithoutMarkersOrWithBrokenOnesHasNone() {
        assertNull(EpisodeMarkers.of(null))
        assertNull(EpisodeMarkers.of(JSONObject("{}")))
        assertNull(EpisodeMarkers.of(JSONObject("""{"intro":{"start":40,"end":12},"recap":{"start":"x"}}""")))
    }

    @Test fun theButtonShowsTheSkipOnOfferAndJumpsToItsEnd() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val root = FrameLayout(activity).also(activity::setContentView)
        val jumps = mutableListOf<Long>()
        val skip = SkipButton(activity, television = false) { jumps.add(it) }
        skip.attach(root)
        skip.update(markers, 1000)
        assertTrue(skip.shown)
        assertEquals("Pular resumo", skip.button.text)
        skip.update(markers, 12000)
        assertEquals("Pular abertura", skip.button.text)
        skip.button.performClick()
        assertEquals(listOf(30000L), jumps)
        assertFalse(skip.shown)
        skip.update(markers, 40000)
        assertEquals(View.GONE, skip.button.visibility)
        skip.update(null, 12000)
        assertFalse(skip.shown)
    }
}
