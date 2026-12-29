package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.DataReader
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.util.ParsableByteArray
import androidx.media3.extractor.DefaultExtractorInput
import androidx.media3.extractor.Extractor
import androidx.media3.extractor.ExtractorOutput
import androidx.media3.extractor.PositionHolder
import androidx.media3.extractor.SeekMap
import androidx.media3.extractor.TrackOutput
import androidx.media3.extractor.mkv.MatroskaExtractor
import androidx.media3.extractor.text.SubtitleParser
import androidx.media3.ui.PlayerView
import java.io.File
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * The clips that `frontend/e2e/device-cases.ts` gives a device (#4669), read as the player reads them, against the rules
 * by which it leaves a file or tells of one: a clip of one frame a second was left after 10 s of play.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class DeviceClipsTest {
    @get:Rule val screens = Screens()

    private class Clip(val format: Format, val lengthMs: Long, val framesMs: List<Long>, val voices: List<String?>)

    private fun read(name: String): Clip {
        val bytes = File("../../../../../frontend/e2e/$name.webm").readBytes()
        class Track(val type: Int) : TrackOutput {
            var format: Format? = null
            val times = mutableListOf<Long>()
            override fun format(format: Format) { this.format = format }
            override fun sampleData(input: DataReader, length: Int, allowEndOfInput: Boolean, sampleDataPart: Int) =
                input.read(ByteArray(length), 0, length)
            override fun sampleData(data: ParsableByteArray, length: Int, sampleDataPart: Int) = data.skipBytes(length)
            override fun sampleMetadata(timeUs: Long, flags: Int, size: Int, offset: Int, cryptoData: TrackOutput.CryptoData?) {
                times += timeUs / 1000
            }
        }
        val tracks = mutableListOf<Track>()
        var lengthMs = 0L
        val extractor = MatroskaExtractor(SubtitleParser.Factory.UNSUPPORTED)
        extractor.init(object : ExtractorOutput {
            override fun track(id: Int, type: Int) = Track(type).also(tracks::add)
            override fun endTracks() = Unit
            override fun seekMap(seekMap: SeekMap) { lengthMs = seekMap.durationUs / 1000 }
        })
        val seek = PositionHolder()
        var at = 0
        fun from(position: Int): DefaultExtractorInput {
            at = position
            return DefaultExtractorInput({ buffer, offset, length ->
                if (at == bytes.size) C.RESULT_END_OF_INPUT
                else minOf(length, bytes.size - at).also { bytes.copyInto(buffer, offset, at, at + it); at += it }
            }, position.toLong(), bytes.size.toLong())
        }
        var input = from(0)
        while (true) when (extractor.read(input, seek)) {
            Extractor.RESULT_SEEK -> input = from(seek.position.toInt())
            Extractor.RESULT_END_OF_INPUT -> break
        }
        val picture = tracks.single { it.type == C.TRACK_TYPE_VIDEO }
        return Clip(picture.format!!, lengthMs, picture.times.sorted(), tracks.filter { it.type == C.TRACK_TYPE_AUDIO }.map { it.format!!.language })
    }

    /** What the rules say of [frames] over the first [seconds] of play, looked at twice a second as the player does. */
    private fun judged(frames: List<Long>, seconds: Int): Pair<Boolean, List<String>> {
        val picture = PictureWatch().apply { shown = true }
        val told = mutableListOf<String>()
        val stutter = StutterWatch { code -> { told += code } }
        var left = false
        for (at in 0L..seconds * 1000L step 500) {
            val drawn = frames.count { it <= at }
            if (picture.crawling(1_000 + at, drawn) != null) left = true
            stutter.look(1_000 + at, at, held = seconds * 1000L - at, waiting = false, playing = true, drawn = drawn, late = 0)
        }
        stutter.end(1_000 + seconds * 1000L)
        return left to told
    }

    @Test fun theAppKeepsEveryClipToItsEndAndTellsOfNoStutter() {
        val clips = mapOf(
            "fixture-voices-1080" to listOf("pt", "en"), "fixture-voices-720" to listOf("pt", "en"),
            "fixture-voices-480" to listOf("pt", "en"), "fixture-english-480" to listOf("en")
        )
        for ((name, voices) in clips) {
            val clip = read(name)
            assertEquals(name, voices.map(::language), clip.voices.map { language(it!!) })
            assertFalse(name, notAsLongAs(durationLabel(1), clip.lengthMs))
            assertEquals(name, false to emptyList<String>(), judged(clip.framesMs, 59))
            assertTrue(name, clip.framesMs.zipWithNext { a, b -> b - a }.max() < 100)
        }
    }

    /** Sal e Ferrugem comes little by little: a file that ended within what [OpeningBytes] asks for first opened after 32 s. */
    @Test fun theClipThatComesLittleByLittleEndsPastWhatTheAppAsksForFirst() =
        assertTrue(File("../../../../../frontend/e2e/fixture-voices-1080.webm").length() > (2 * 1024 + 64) * 1024)

    /**
     * O Último Bonde (blocks B1 and B2 of the device steps): 1080p, picked at 0:04 over the film in 720p, is prepared for
     * 20 s of film, and then takes its place once, where the film is, and is kept in its turn.
     */
    @Test
    @Config(shadows = [PausedTitle::class, PlayerEvents::class])
    fun theFilmPlaysOnWhileAPickedQualityIsPreparedAndChangesOnceAtTheSamePoint() {
        val heights = mapOf(1 to 1080, 2 to 720)
        fun listing(more: JSONObject.() -> Unit) = JSONObject().put("sources", JSONArray(heights.keys))
            .put("sourceDetails", JSONArray(heights.map { (n, height) ->
                JSONObject().put("next", n).put("fileId", "$n".repeat(64)).put("resolution", height).put("audio", JSONArray(listOf("pt", "en")))
                    .put("toFetch", n == 1)
            })).apply(more)
        fun file(n: Int) = listing {
            put("url", "https://fixture.test/$n").put("next", n).put("fileId", "$n".repeat(64)).put("audio", JSONArray(listOf("pt", "en")))
        }
        val preparing = listing {
            put("advance", JSONObject().put("fileId", "1".repeat(64)).put("next", 1).put("reason", "preparing").put("remaining", 0))
        }
        fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
        fun ready() = PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY).also { idle() }
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt9000203",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
        fun views() = viewing.findViewById<ViewGroup>(android.R.id.content).allViews
        fun player() = views().filterIsInstance<PlayerView>().singleOrNull()?.player
        fun plays() = player()?.currentMediaItem?.localConfiguration?.let { it.tag?.toString() ?: it.uri.toString() }
        fun tap(what: (View) -> Boolean) { views().first { it.isShown && what(it) }.performClick(); idle() }
        fun answers(what: JSONObject) { viewing.answer(what); idle() }
        val opened = mutableListOf<String?>()
        // The player's clock and its count of frames go on as the clip has them.
        fun passes(clip: Clip, from: Long, to: Long) {
            for (at in from..to step 500) {
                PlayerEvents.at = at
                PlayerEvents.drawn = clip.framesMs.count { it in from..at }
                idle(500)
                if (plays() != opened.lastOrNull()) opened += plays()
            }
        }
        try {
            PlayerEvents.held = PlayerEvents.Held(20_000)
            PlayerEvents.at = 0
            PlayerEvents.drawn = 0
            answers(file(2))
            ready()
            PlayerEvents.listener.onRenderedFirstFrame()
            openedPlayback!!.sounded = true
            player()!!.playWhenReady = true
            val before = read("fixture-voices-720")
            passes(before, 0, 4_000)
            views().filterIsInstance<PlayerControls>().single().show()
            tap { it.contentDescription?.startsWith("Qualidade: ") == true }
            tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.startsWith("1080p") }
            answers(preparing)
            passes(before, 4_000, 24_000)
            assertEquals(listOf("https://fixture.test/2"), opened)

            answers(file(1))
            ready()
            ready()
            assertEquals("https://fixture.test/1", plays())
            assertEquals(24_000L, openedPlayback!!.positionMs)
            PlayerEvents.drawn = 0
            PlayerEvents.listener.onRenderedFirstFrame()
            openedPlayback!!.sounded = true
            player()!!.playWhenReady = true
            passes(read("fixture-voices-1080"), 24_000, 44_000)
            assertEquals(listOf("https://fixture.test/2", "https://fixture.test/1"), opened)
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
            PlayerEvents.drawn = null
            screens.close(viewing)
        }
    }

    /** The clips of before: the TCL left Noite de Estreia after some 11 s. */
    @Test fun aClipOfOneFrameASecondIsLeft() =
        assertEquals(true to listOf("picture_stutter"), judged(List(60) { it * 1000L }, 15))
}
