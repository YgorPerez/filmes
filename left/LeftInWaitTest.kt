package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackGroup
import androidx.media3.common.Tracks
import androidx.media3.ui.PlayerView
import androidx.test.platform.app.InstrumentationRegistry
import java.time.Duration
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Throwaway: what becomes of a pick when the player leaves the film in play by itself. It prints, and asserts nothing. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [PausedTitle::class, PlayerEvents::class])
class LeftInWaitTest {
    @get:Rule val screens = Screens()

    private class File(val n: Int, val height: Int, val toFetch: Boolean = false) {
        val id = "$n".repeat(64)
        val url = "https://fixture.test/$n"
    }
    private val playing = File(1, 720)
    private val picked = File(2, 1080, toFetch = true)
    private val other = File(3, 480)
    private var files = listOf(playing, picked)

    private fun JSONObject.listing() = put("sources", JSONArray(files.map { it.n })).put("sourceDetails", JSONArray(files.map {
        JSONObject().put("next", it.n).put("fileId", it.id).put("resolution", it.height).put("audio", JSONArray().put("de"))
            .apply { if (it.toFetch) put("toFetch", true) }
    }))
    private fun source(file: File) = JSONObject().put("url", file.url).put("next", file.n).put("fileId", file.id)
        .put("audio", JSONArray().put("de")).listing()
    private fun preparing() = JSONObject().listing().put("advance", JSONObject().put("fileId", picked.id).put("next", picked.n)
        .put("reason", "preparing").put("remaining", 0))

    private fun idle(ms: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun LanguageOrderTest.Viewing.screen() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup
    private fun LanguageOrderTest.Viewing.player() = screen().allViews.filterIsInstance<PlayerView>().firstOrNull()?.player
    private fun LanguageOrderTest.Viewing.reads() = screen().allViews.filterIsInstance<TextView>()
        .filter { it.isShown && it.text.isNotBlank() }.map { "${it.text}" }.toList()
        .filter { it.contains("fonte") || it.contains("arquivo") || it.contains("Tocando") || it.contains("Mudando") || it.contains("Tentar") ||
            it.contains("Continua") || it.contains("abri") || it.contains("Procurando") || it.contains("Conectando") || it.contains("Cancelar") }
        .joinToString(" / ") { it.replace("\n", " ") }
    private fun LanguageOrderTest.Viewing.tap(what: (View) -> Boolean) {
        screen().allViews.first { it.isShown && what(it) }.performClick()
        idle()
    }
    private fun LanguageOrderTest.Viewing.quality(label: String) {
        screen().allViews.filterIsInstance<PlayerControls>().single().show()
        tap { it.contentDescription?.startsWith("Qualidade: ") == true }
        tap { it is Button && (it.tag as? String)?.startsWith("quality:") == true && it.text.lines().first().removePrefix("✓  ") == label }
    }
    private fun LanguageOrderTest.Viewing.answers(what: JSONObject) {
        answer(what)
        idle()
    }
    private fun ready() {
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
    }
    private fun url(player: Player?) = player?.currentMediaItem?.localConfiguration?.tag?.toString()
        ?: player?.currentMediaItem?.localConfiguration?.uri?.toString()

    /** The time of a film that plays: its frames, and its place unless it stands still. */
    private fun passes(ms: Long, frames: Int = 12, moves: Boolean = true, until: () -> Boolean = { false }) {
        repeat((ms / 500).toInt()) {
            if (until()) return
            PlayerEvents.drawn = (PlayerEvents.drawn ?: 0) + (if (frames > 0) frames else if (it % 2 == 0) 1 else 0)
            if (moves) PlayerEvents.at = (PlayerEvents.at ?: 0) + 500
            idle(500)
        }
    }

    private var film = 9_060_000
    private fun open(tv: Boolean): LanguageOrderTest.Viewing {
        if (tv) InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", tv)
        return screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing", """{"film":"tt${++film}",
            "household":"home","attendees":["bruno"],"playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt","maxResolution":2160,"subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium",
            "subtitleStyle":"white"}}""")).get()
    }

    private val undecoded = Tracks(listOf(Tracks.Group(TrackGroup(Format.Builder().setId("0").setSampleMimeType("video/theora").build()),
        false, intArrayOf(C.FORMAT_UNSUPPORTED_SUBTYPE), booleanArrayOf(false))))

    private fun row(tv: Boolean, plays: Boolean, atMs: Long, another: Boolean, stage: String, cause: String): String {
        files = listOfNotNull(playing, picked, other.takeIf { another })
        val viewing = open(tv)
        try {
            viewing.answers(source(playing))
            PlayerEvents.drawn = 0
            PlayerEvents.at = 0
            PlayerEvents.held = PlayerEvents.Held(8_000)
            val listener = PlayerEvents.listener
            ready()
            if (cause != "no picture") listener.onRenderedFirstFrame()
            val before = openedPlayback!!
            before.sounded = cause != "silence"
            before.askCaptions("off")
            viewing.player()!!.playWhenReady = plays
            PlayerEvents.at = atMs
            idle()
            viewing.quality("1080p")
            if (stage == "prepares") repeat(2) {
                viewing.answers(preparing())
                if (cause == "crawl" || cause == "break" || cause == "tracks") passes(10_000)
            }
            if (stage == "prepares") viewing.answers(preparing())
            if (stage == "beside") viewing.answers(source(picked))
            val told = viewing.reads()
            val asked = viewing.asked.size
            fun gone() = url(viewing.player()) != playing.url
            when (cause) {
                "crawl" -> passes(15_000, frames = 0, until = ::gone)
                "no picture" -> passes(8_000, until = ::gone)
                "silence" -> passes(6_000, until = ::gone)
                "stall" -> {
                    PlayerEvents.held = PlayerEvents.Held(0, loading = true, state = Player.STATE_BUFFERING)
                    passes(45_000, moves = false, until = ::gone)
                }
                "break" -> listener.onPlayerError(PlaybackException("unplayable", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
                "tracks" -> listener.onTracksChanged(undecoded)
            }
            idle()
            val place = PlayerEvents.at
            if (!gone()) return "STAYS | reads [${viewing.reads()}] | place $place"
            PlayerEvents.held = null
            PlayerEvents.drawn = null
            PlayerEvents.at = null
            val left = viewing.reads()
            if (stage == "prepares") repeat(2) { viewing.answers(preparing()); idle(10_000) }
            val meanwhile = viewing.reads()
            val looks = viewing.asked.size - asked
            if (stage != "beside") viewing.answers(source(picked)) else ready()
            val opened = url(viewing.player())
            val now = openedPlayback!!
            val from = now.positionMs
            val playsNow = now.playWhenReady
            ready()
            if (opened != null) PlayerEvents.listener.onRenderedFirstFrame()
            idle()
            var chain = ""
            if (stage == "chain") {
                PlayerEvents.held = PlayerEvents.Held(8_000); PlayerEvents.drawn = 0; PlayerEvents.at = from
                openedPlayback!!.sounded = true
                viewing.player()!!.playWhenReady = true
                val requests = viewing.asked.size
                passes(15_000, frames = 0) { url(viewing.player()) != picked.url }
                val at = PlayerEvents.at
                PlayerEvents.held = null; PlayerEvents.drawn = null; PlayerEvents.at = null
                idle()
                chain = " | THEN left at $at reads [${viewing.reads()}] asks ${viewing.asked.size - requests} beside ${viewing.beside.size}"
                if (viewing.asked.size > requests) {
                    viewing.answers(if (another) source(other) else JSONObject().put("error", "no_source"))
                    if (another) ready()
                    chain += " then opens ${url(viewing.player())?.takeLast(1)} from ${openedPlayback!!.positionMs} reads [${viewing.reads()}]"
                }
            }
            return "LEFT at $place | told [$told] | at once [$left] | meanwhile [$meanwhile] looks $looks | " +
                "opens ${opened?.takeLast(1) ?: "NOTHING"} from $from plays $playsNow same title ${now === before} captions ${now.subtitleChoice} | " +
                "after [${viewing.reads()}]" + chain +
                (if (opened == null) " | last asked failed ${viewing.asked.last().optJSONArray("failedFiles")?.length()} from ${viewing.asked.last().opt("from")}" else "")
        } finally {
            PlayerEvents.held = null
            PlayerEvents.at = null
            PlayerEvents.drawn = null
            screens.close(viewing)
        }
    }

    private fun table(tv: Boolean, causes: List<String>, stages: List<String>) {
        for (cause in causes) for (stage in stages) for (at in listOf(5_000L, 40_000L)) for (another in listOf(false, true)) {
            val said = runCatching { row(tv, true, at, another, stage, cause) }
                .getOrElse { "ERROR ${it.javaClass.simpleName} ${it.message?.take(200)} ${it.stackTrace.firstOrNull { at -> "LeftInWait" in at.className }}" }
            println("ROW|${if (tv) "tv" else "phone"}|$cause|$stage|playing|${at / 1000}s|${if (another) "another" else "none"}| $said")
        }
    }

    @Test fun phone() = table(false, listOf("crawl", "no picture", "tracks"), listOf("asked", "chain"))
    @Test fun tv() = table(true, listOf("crawl", "no picture", "tracks"), listOf("asked", "chain"))
}
