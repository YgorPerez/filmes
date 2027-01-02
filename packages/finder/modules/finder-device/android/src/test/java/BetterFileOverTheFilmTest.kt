package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.common.Timeline
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
import androidx.media3.ui.PlayerView
import java.time.Duration
import java.util.concurrent.FutureTask
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowLog
import org.robolectric.util.ReflectionHelpers

/** A better picture gets ready beside the film, and takes its place only if it keeps up (#5442). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PacedPlayer::class])
class BetterFileOverTheFilmTest {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int, val gb: Long = 0) {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
    }

    private val playing = File(1, 1080)
    private val fourK = File(2, 2160)
    private val other = File(3, 2160)
    private var files = listOf(playing, fourK)

    @Before fun reset() {
        PacedPlayer.reset()
        val network = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(network).setNetworkCapabilities(network.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
            .also { shadowOf(it).addTransportType(android.net.NetworkCapabilities.TRANSPORT_WIFI) })
    }

    /** The Via of each file. */
    private var via: JSONObject.() -> Unit = { put("linkId", "RD") }

    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id).apply(via)
        .put("relay", "relay-${file.n}").put("direct", "https://debrid.test/${file.n}")
        .put("audio", JSONArray(listOf("de"))).put("sources", JSONArray(files.map { it.n }))
        .put("sourceDetails", JSONArray(files.map {
            JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray(listOf("de")))
                .apply { if (it.gb > 0) put("size", it.gb * 1_000_000_000) }
        }))

    private fun pass(ms: Long) = repeat((ms / 250).toInt()) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(250))
        PacedPlayer.players.toList().forEach { it.pass() }
        shadowOf(Looper.getMainLooper()).idle()
    }

    // The throughput trials need a UHD output for both 2160p alternatives to be eligible.
    class UhdViewing : PickOverTheFilmTest.Searching() {
        var pending: String? = null
        internal override fun renderedChange(ready: FileTrial.Ready) = pending?.also { pending = null } ?: SimulatedWindow().check(true)
        override fun outputSize() = 3840 to 2160
    }

    private fun watching(): PickOverTheFilmTest.Searching {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val viewing = screens.open(UhdViewing::class.java, Intent().putExtra("viewing", """{"film":"tt9054420",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        assertEquals(2160, viewing.asked.first().getInt("outputResolution"))
        PacedPlayer.rates[playing.url] = 4.0
        viewing.answer(source(playing))
        pass(2_000)
        PacedPlayer.of(viewing.player()).held = 30_000.0
        PacedPlayer.stood = 0
        return viewing
    }

    private fun ViewingActivity.player() = findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<PlayerView>().first { it.player != null }.player!!
    private fun PickOverTheFilmTest.Searching.goesOn(ms: Long) = repeat((ms / 500).toInt()) {
        pass(500)
        val asked = beside.filter { it.first.has("expectedFile") }
        beside -= asked.toSet()
        for ((body, answer) in asked) answer(source(files.single { it.id == body.getString("expectedFile") }))
    }
    private val tried get() = PacedPlayer.players.mapNotNull { it.opened }.distinct()
    private fun said() = ShadowLog.getLogsForTag("FinderOpening").map { it.msg }
        .filter { it.startsWith("step better") || it.startsWith("step file_change") }.map { it.split(", ")[1] }

    @Test fun theFilmGoesOnUntilTheBetterOneKeepsUp() {
        PacedPlayer.rates[fourK.url] = 2.0
        val viewing = watching()
        val before = viewing.player().currentPosition
        viewing.goesOn(12_000)
        assertEquals(fourK.url, viewing.player().url)
        assertEquals("The film never stands", 0, PacedPlayer.stood)
        val now = viewing.player().currentPosition
        assertTrue("From the same point: $now after $before", now in before + 9_000..before + 15_000)
        assertEquals("One progress clock", 1, PacedPlayer.concurrent)
        assertEquals(listOf("better_picture"), said())
    }

    @Test fun oneThatArrivesSlowerThanItPlaysIsNeverShown() {
        PacedPlayer.rates[fourK.url] = .5
        val viewing = watching()
        viewing.goesOn(25_000)
        assertTrue("It was tried", fourK.url in tried)
        assertEquals(playing.url, viewing.player().url)
        assertEquals(0, PacedPlayer.stood)
        assertEquals(listOf("slow"), said())
    }

    @Test fun aLateCacheWriteDoesNotBlacklistTheBetterFile() {
        PacedPlayer.rates[fourK.url] = 4.0
        val viewing = watching() as UhdViewing
        viewing.pending = "unknown"
        repeat(48) { if (said().isEmpty()) viewing.goesOn(500) }
        assertEquals(listOf("unknown"), said())
        viewing.goesOn(4_000)
        assertEquals(playing.url, viewing.player().url)
        viewing.goesOn(35_000)
        assertEquals(listOf("unknown", "better_picture"), said())
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun aDifferentEditionIsStillRefusedAfterRecovery() {
        PacedPlayer.rates[fourK.url] = 4.0
        val viewing = watching() as UhdViewing
        viewing.pending = "edition"
        viewing.goesOn(55_000)
        assertEquals(listOf("edition"), said())
        assertEquals(playing.url, viewing.player().url)
    }

    @Test fun aSlowUpgradeCanReturnOnlyAfterSustainedRecovery() {
        PacedPlayer.rates[fourK.url] = .5
        val viewing = watching()
        viewing.goesOn(15_000)
        repeat(24) { if (said().isEmpty()) viewing.goesOn(500) }
        assertEquals(listOf("slow"), said())
        PacedPlayer.rates[fourK.url] = 4.0
        viewing.goesOn(4_000)
        assertEquals(playing.url, viewing.player().url)
        viewing.goesOn(35_000)
        assertEquals(fourK.url, viewing.player().url)
        assertEquals(listOf("slow", "better_picture"), said())
        assertEquals(1, PacedPlayer.concurrent)
    }

    @Test fun oneThatNeverAnswersIsNeverNoticed() {
        val viewing = watching()
        viewing.goesOn(29_000)
        assertTrue("It was tried", fourK.url in tried)
        assertEquals(playing.url, viewing.player().url)
        assertEquals(0, PacedPlayer.stood)
    }

    @Test fun theNextOneHasItsTurnAfterOneThatIsSlow() {
        files = listOf(playing, fourK, other)
        PacedPlayer.rates[fourK.url] = .5
        PacedPlayer.rates[other.url] = 3.0
        val viewing = watching()
        viewing.goesOn(28_000)
        assertEquals(other.url, viewing.player().url)
        assertEquals(0, PacedPlayer.stood)
    }

    @Test fun oneTooLargeForTheNetworkIsNotEvenOpened() {
        files = listOf(playing, File(2, 2160, gb = 110), File(3, 2160, gb = 20))
        PacedPlayer.rates[files[1].url] = 4.0
        PacedPlayer.rates[files[2].url] = 4.0
        val viewing = watching()
        val source = androidx.media3.datasource.ByteArrayDataSource(ByteArray(1))
        // 48 Mb/s.
        repeat(30) {
            org.robolectric.shadows.ShadowSystemClock.advanceBy(Duration.ofMillis(100))
            openedPlayback!!.arrivals.onBytesTransferred(source, androidx.media3.datasource.DataSpec(android.net.Uri.EMPTY), true, 600_000)
        }
        PacedPlayer.of(viewing.player()).held = 30_000.0
        viewing.goesOn(12_000)
        assertFalse(files[1].url in tried)
        assertEquals(files[2].url, viewing.player().url)
        assertEquals(listOf("too_large", "better_picture"), said())
    }

    @Test fun sheLeavesWhileItGetsReady() {
        PacedPlayer.rates[fourK.url] = .9
        val viewing = watching()
        viewing.goesOn(3_000)
        viewing.finish()
        pass(5_000)
        assertFalse("better_picture" in said())
    }

    /** What the network brings by the better file, read with no rest: 2.4 MB/s for a film of 1.2 MB/s. */
    private fun learned(): Long? {
        val app = RuntimeEnvironment.getApplication()
        val networks = app.getSystemService(android.net.ConnectivityManager::class.java)
        shadowOf(networks).setLinkProperties(networks.activeNetwork, android.net.LinkProperties())
        PacedPlayer.rates[fourK.url] = 2.0
        val viewing = watching()
        viewing.goesOn(12_000)
        assertEquals(fourK.url, viewing.player().url)
        NetworkSpeeds(app).forget()
        PacedPlayer.second = 1_200_000
        viewing.goesOn(28_000)
        return NetworkSpeeds(app).usual(app.networkKey())
    }

    /** The app's engine opens every link of the debrid, which is still no torrent (#5505). */
    @Test fun aFileOfTheDebridSaysWhatTheNetworkBrings() {
        val brings = checkNotNull(learned()) { "Nothing was learned" }
        assertTrue("$brings", brings in 2_200_000L..2_500_000L)
    }

    /** Its host may be what is slow. */
    @Test fun aDirectLinkSaysNothingOfTheNetwork() {
        via = {}
        assertNull(learned())
    }
}
