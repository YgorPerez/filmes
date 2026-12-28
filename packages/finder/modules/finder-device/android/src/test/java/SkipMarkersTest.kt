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

    @Test fun theMatroskaChapterSuppliesItsOwnTimeAndSource() {
        fun element(id: String, value: ByteArray): ByteArray =
            id.chunked(2).map { it.toInt(16).toByte() }.toByteArray() + (128 + value.size).toByte() + value
        for (name in listOf("OP", "Opening", "Abertura", "オープニング")) {
            val atom = element("91", byteArrayOf(0)) + element("92", byteArrayOf(0x77, 0x35, 0x94.toByte(), 0)) +
                element("80", element("85", name.toByteArray()))
            val data = element("1a45dfa3", byteArrayOf()) + element("18538067",
                element("1043a770", element("45b9", element("b6", atom))))
            val intro = chapterMarkers(data, data.size.toLong()) { _, _ -> error("no range") }!!.getJSONObject("intro")
            assertEquals("chapter", intro.getString("source"))
            assertEquals(2.0, intro.getDouble("end"), 0.0)
        }
    }

    @Test fun selectEachMarkerAtThePlayingDuration() {
        val options = JSONObject("""{"intro":{"source":"introdb","duration":30,"start":0,"end":8},"aniSkip":[{"source":"aniskip","kind":"intro","duration":30,"start":0,"end":7}],"fingerprint":{"intro":{"source":"fingerprint","start":0,"end":6}}}""")
        assertEquals(7000L, EpisodeMarkers.of(options, 30000)?.skipAt(1)?.toMs)
        assertEquals(6000L, EpisodeMarkers.of(options, 34000)?.skipAt(1)?.toMs)
        options.put("chapter", JSONObject("""{"intro":{"source":"chapter","start":0,"end":2}}"""))
        assertEquals(2000L, EpisodeMarkers.of(options, 30000)?.skipAt(1)?.toMs)
    }

    @Test fun aSceneAfterTheEndingIsKept() {
        val options = JSONObject("""{"chapter":{"credits":{"source":"chapter","start":80,"end":90}}}""")
        val picked = EpisodeMarkers.of(options, 100000)!!
        assertFalse(picked.inCredits(85000))
        assertEquals(90000L, picked.skipAt(85000)?.toMs)
    }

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
