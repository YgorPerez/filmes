package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.KeyEvent
import android.view.ViewGroup
import android.widget.Button
import android.widget.TextView
import androidx.core.view.allViews
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.ui.PlayerView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A play starts from the first good file, and the files of the addons that answer later join its list (#3239). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class LateSourcesTest {
    @get:Rule val screens = Screens()

    private fun file(n: Int) = "$n".repeat(64)
    private fun listing(vararg numbers: Int) = JSONObject().put("sources", JSONArray(numbers.toList()))
        .put("sourceDetails", JSONArray(numbers.map {
            JSONObject().put("next", it).put("fileId", file(it)).put("audio", JSONArray("[\"de\"]"))
        }))

    private fun playing(more: Boolean): LanguageOrderTest.Viewing {
        val viewing = screens.open(LanguageOrderTest.Viewing::class.java, Intent().putExtra("viewing",
            """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        viewing.answer(listing(1, 2).put("url", "https://fixture.test/1").put("next", 1).put("fileId", file(1))
            .put("audio", JSONArray("[\"de\"]")).put("remaining", 101).put("more", more))
        idle()
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
        return viewing
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun ViewingActivity.sources() = state().getJSONArray("sources").toString()
    private fun ViewingActivity.player() = findViewById<ViewGroup>(android.R.id.content).getChildAt(0)
        .let { it as ViewGroup }.allViews.filterIsInstance<PlayerView>().single().player!!

    @Test fun theLateFilesJoinTheListAndTheFilmPlaysOn() {
        val viewing = playing(more = true)
        val (request, answer) = viewing.beside.single()
        // The play's own question, for the list alone: the server numbers it alike.
        assertTrue(request.getBoolean("list"))
        assertEquals(viewing.asked.single().getString("attendees"), request.getString("attendees"))
        assertEquals(viewing.asked.single().getInt("maxResolution"), request.getInt("maxResolution"))
        assertEquals("[1,2]", viewing.sources())
        answer(listing(3, 1, 2))
        idle()
        assertEquals("[3,1,2]", viewing.sources())
        assertEquals("https://fixture.test/1", viewing.player().url)
        assertEquals(1, viewing.beside.size)
        assertEquals(1, viewing.asked.size)
    }

    @Test fun tvOffersTheSecondVoiceWhenItsFileJoinsTheList() {
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val viewing = playing(more = true)
        fun presets() = viewing.findViewById<ViewGroup>(android.R.id.content).allViews.filterIsInstance<Button>()
            .filter { it.isShown && it.contentDescription?.toString() in listOf("Alemão", "Inglês", "Outros") }
            .map { it.contentDescription.toString() }.toList()
        assertTrue(presets().isEmpty())
        val added = listing(3, 1, 2)
        added.getJSONArray("sourceDetails").getJSONObject(0).put("audio", JSONArray().put("en"))
        viewing.beside.single().second(added)
        idle()
        assertEquals(listOf("Alemão", "Inglês", "Outros"), presets())
    }

    @Test fun aFailedListLeavesThePlayAsItWas() {
        val viewing = playing(more = true)
        viewing.beside.single().second(JSONObject("""{"error":"network_error"}"""))
        idle()
        assertEquals("[1,2]", viewing.sources())
        assertEquals("https://fixture.test/1", viewing.player().url)
    }

    @Test fun aWholeListAsksNothingMore() = assertTrue(playing(more = false).beside.isEmpty())

    /** A play of torrents whose engine answers for each one only when the test says. */
    class Torrents : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
            FoundSubtitles(emptyList())
        override val store by lazy {
            FinderStore(this) { LanguageOrderTest.Viewing.key }.also { if (it.deviceToken() == null) it.pair("fixture") }
        }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override val torrentEngine by lazy { TorrentEngine(fake, okhttp3.OkHttpClient()) }
        val waiting = mutableListOf<Runnable>()
        override val torrentWorker = java.util.concurrent.Executor { waiting += it }
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            asked += JSONObject(body.toString())
            answer = done
        }
        /** The lists asked for beside the play, and the files the race asked the resolver to open. */
        val lists = mutableListOf<Pair<JSONObject, (JSONObject) -> Unit>>()
        val opened = mutableListOf<String>()
        override fun requestAlternative(body: JSONObject, cancel: RaceCancel?, done: (JSONObject) -> Unit) {
            if (body.optBoolean("list")) { lists += JSONObject(body.toString()) to done; return }
            val file = body.getString("expectedFile")
            opened += file
            done(detail(file.first()).put("sources", JSONArray("[1,2,3]")).put("remaining", 200).put("more", true))
        }
    }

    companion object {
        val fake = FakeEngine()
        private const val LETTERS = "abcd"
        private fun detail(letter: Char) = JSONObject().put("next", LETTERS.indexOf(letter) + 1)
            .put("fileId", letter.toString().repeat(64)).put("audio", JSONArray("[\"de\"]"))
            .put("torrent", JSONObject().put("infoHash", letter.toString().repeat(40)).put("fileIdx", 0).put("trackers", JSONArray()))
        private fun files(letters: String) = JSONObject()
            .put("sources", JSONArray(letters.map { LETTERS.indexOf(it) + 1 })).put("sourceDetails", JSONArray(letters.map(::detail)))
    }

    @After fun reset() {
        fake.dead = ""
        synchronized(fake.requests) { fake.requests.clear() }
    }

    /** The play's first answer, with the torrents of [first] and more to come. */
    private fun searching(first: String): Torrents {
        val viewing = screens.open(Torrents::class.java, Intent().putExtra("viewing",
            """{"film":"tt9000101","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"de","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")).get()
        viewing.waiting.clear()
        val answer = files(first)
        detail(first.first()).let { for (key in it.keys()) answer.put(key, it.get(key)) }
        viewing.answer(answer.put("remaining", 200).put("more", true))
        idle()
        return viewing
    }

    /** Runs what the engine was asked for from the number [from] on, and what follows from it. */
    private fun Torrents.engineAnswers(from: Int = 0) {
        while (waiting.size > from) {
            waiting.removeAt(from).run()
            idle()
        }
    }
    private fun Torrents.plays(letter: Char) =
        assertEquals(fake.url("/" + letter.toString().repeat(40) + "/0").toString(), player().url)
    private fun ended(action: String) = fake.paths().filter { it.endsWith("/$action") }.map { it.split("/")[1].first() }

    /** #3359: the first torrents have nobody, and a late one plays without waiting for them to give up. */
    @Test fun aLateFileIsTriedWhileTheFirstOnesStillAre() {
        for (first in listOf("ab", "a")) {
            reset()
            val viewing = searching(first)
            assertEquals(first.length, viewing.waiting.size)
            // The rest is asked for at once, not after a first picture.
            val (request, answer) = viewing.lists.single()
            assertEquals(viewing.asked.single().getString("play"), request.getString("play"))
            answer(files("c$first"))
            idle()
            // Nothing already on its way starts again.
            assertEquals(first.length + 1, viewing.waiting.size)
            viewing.engineAnswers(from = first.length)
            viewing.plays('c')
            assertEquals(listOf("c".repeat(64)), viewing.opened)
            assertEquals(1, viewing.asked.size)
            assertEquals(1, viewing.lists.size)
            PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
            idle()
            assertEquals(if (first == "ab") "[3,1,2]" else "[3,1]", viewing.sources())
            // The ones that lost: what the engine still had to do for them, it does not.
            viewing.engineAnswers()
            assertEquals(setOf('c'), ended("create").toSet())
            viewing.finish()
        }
    }

    @Test fun aLoserThatHadOpenedClosesItsTorrent() {
        val viewing = searching("ab")
        // The first opens and sends nothing yet; the second is still looked for.
        viewing.waiting.removeAt(0).run()
        idle()
        assertEquals(listOf("a".repeat(64)), viewing.opened)
        viewing.lists.single().second(files("abc"))
        idle()
        val late = viewing.waiting.removeAt(viewing.waiting.indices.last)
        late.run()
        idle()
        val preparing = viewing.waiting.removeAt(viewing.waiting.indices.last)
        preparing.run()
        idle()
        viewing.engineAnswers(from = viewing.waiting.size - 1)
        viewing.plays('c')
        screens.close(viewing)
        viewing.waiting.toList().forEach(Runnable::run)
        idle()
        assertEquals(ended("create").toSet(), ended("remove").toSet())
        assertTrue(ended("remove").contains('a'))
    }

    @Test fun oneReadyPlaysAtOnceWithoutTheLateFiles() {
        val viewing = searching("ab")
        viewing.engineAnswers()
        viewing.plays('a')
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
        assertEquals(1, viewing.lists.size)
        viewing.lists.single().second(files("cab"))
        idle()
        assertEquals("[3,1,2]", viewing.sources())
        viewing.plays('a')
    }

    @Test fun withoutTheLateFilesThePlayGoesOnAsItWas() {
        fake.dead = "ab"
        val viewing = searching("ab")
        viewing.lists.single().second(JSONObject("""{"error":"network_error"}"""))
        idle()
        repeat(2) { viewing.engineAnswers() }
        // None opened: the resolver's own step goes on, and waits for the late ones itself.
        assertEquals(2, viewing.asked.size)
        assertEquals(2, viewing.asked.last().getJSONArray("failedFiles").length())
    }
}
