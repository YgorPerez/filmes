package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.os.Looper
import android.view.ViewGroup
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.crypto.KeyGenerator
import okhttp3.OkHttpClient
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** A Real-Debrid download host: [bytes], served in ranges. */
class FileHost(val bytes: ByteArray) {
    val http = MockWebServer().apply {
        dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val (from, to) = Regex("bytes=(\\d+)-(\\d+)").find(request.getHeader("Range").orEmpty())
                    ?.destructured?.let { (a, b) -> a.toInt() to minOf(b.toInt(), bytes.size - 1) } ?: return MockResponse().setResponseCode(200)
                return MockResponse().setResponseCode(206)
                    .setHeader("Content-Range", "bytes $from-$to/${bytes.size}")
                    .setBody(okio.Buffer().write(bytes.copyOfRange(from, to + 1)))
            }
        }
        start()
    }
    val link get() = http.url("/d/FILE/film.mkv").toString()

    /** The hash as OpenSubtitles defines it, over the whole file. */
    fun expected(): String {
        var hash = bytes.size.toLong()
        for (part in listOf(bytes.copyOfRange(0, 65536), bytes.copyOfRange(bytes.size - 65536, bytes.size))) {
            val words = ByteBuffer.wrap(part).order(ByteOrder.LITTLE_ENDIAN)
            while (words.remaining() >= 8) hash += words.long
        }
        return String.format("%016x", hash)
    }
}

private fun file(size: Int) = ByteArray(size) { ((it * 7 + (it shr 9)) and 255).toByte() }

/** A Matroska file whose header points at chapters further in it; [chapters] is what the server answers for them. */
fun chaptersFurtherIn(chapters: () -> MockResponse) = MockWebServer().apply {
    fun element(id: String, value: ByteArray): ByteArray =
        id.chunked(2).map { it.toInt(16).toByte() }.toByteArray() + (128 + value.size).toByte() + value
    val at = 100_000
    val seek = element("4dbb", element("53ab", byteArrayOf(0x10, 0x43, 0xa7.toByte(), 0x70)) +
        element("53ac", ByteBuffer.allocate(4).putInt(at).array()))
    // The segment goes on to the end of the file: 01 and seven bytes are its size.
    val head = element("1a45dfa3", byteArrayOf()) + byteArrayOf(0x18, 0x53, 0x80.toByte(), 0x67, 1, 0, 0, 0, 0, 4, 0, 0)
    val host = FileHost((head + element("114d9b74", seek)).copyOf(300_000))
    host.http.shutdown()
    dispatcher = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest) =
            if (request.getHeader("Range")!!.startsWith("bytes=${head.size + at}-")) chapters()
            else host.http.dispatcher.dispatch(request)
    }
    start()
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class, PlayerEvents::class])
class SubtitlesTest {
    companion object {
        val fake = FakeEngine()
        val host = FileHost(file(300_000))
    }

    private val plan = FinderPlaybackPlan(LanguageLists(listOf("en"), subtitles = listOf("pt-br")), true)

    @Test fun animeFollowsTheVoiceAndKeepsAnExceptionForOneShow() {
        val profile = JSONObject("""{"preferredAudioLanguage":"es","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":false,"animeAudio":"dubbed"}""")
        val context = RuntimeEnvironment.getApplication()
        val show = AnimeAudio(context, "bruno", "tt1")
        val dub = FinderPlaybackPlan.of(show.profile(profile))
        assertEquals(listOf("pt-BR", "es", "en"), dub.lists.audio)
        val signs = Caption("pt", label = "Signs & Songs")
        val dialogue = Caption("pt", label = "Full (Dialogue, Signs & Songs)")
        assertEquals(1, dub.subtitleIndex("por", listOf(dialogue, signs)))
        assertEquals(1, dub.subtitleIndex("jpn", listOf(signs, dialogue)))
        assertNull(dub.subtitleIndex("pt", listOf(dialogue)))
        assertNull(dub.subtitleIndex("ja", listOf(signs)))
        assertEquals(1, dub.subtitleIndex("pt", listOf(dialogue, Caption("pt", forced = true))))
        show.keep("ja")
        assertEquals("ja", AnimeAudio(context, "bruno", "tt1").profile(profile).getString("preferredAudioLanguage"))
        assertEquals("pt-BR", AnimeAudio(context, "bruno", "tt2").profile(profile).getString("preferredAudioLanguage"))
        assertEquals("pt-BR", AnimeAudio(context, "iara", "tt1").profile(profile).getString("preferredAudioLanguage"))
        assertEquals("es", profile.getString("preferredAudioLanguage"))
        profile.put("animeVoices", JSONObject().put("tt1", "en"))
        val next = AnimeAudio(context, "bruno", "tt1")
        assertEquals("en", next.profile(profile).getString("preferredAudioLanguage"))
        next.keep("pt")
        next.synced("pt")
        assertEquals("en", AnimeAudio(context, "bruno", "tt1").profile(profile).getString("preferredAudioLanguage"))
    }

    @Test fun theLookupSendsTheReleaseOfTheSourceThatPlays() {
        val release = "Estacao.Norte.The.Last.Train.Home.S01E02.DUAL.1080p.WEBRip.x265-CLARAO.mkv"
        val resolved = JSONObject().put("next", 2).put("sourceDetails", JSONArray()
            .put(JSONObject().put("next", 1).put("release", "Other.S01E02.720p.HDTV-NEBLINA"))
            .put(JSONObject().put("next", 2).put("release", release).put("inline", "selected")))
        val body = JSONObject().put("film", "tt9050703")

        assertEquals("selected", subtitleRequest(body, null, resolved).getString("inline"))
        assertEquals(release, subtitleRequest(body, null, resolved).getString("release"))
        // An older server, or a source it says nothing of, sends none: the subtitles keep the addon's order.
        assertFalse(subtitleRequest(body, null, JSONObject().put("next", 3)).has("release"))
        assertFalse(subtitleRequest(body, null).has("release"))
    }

    @Test fun inTheProfileLanguageTheFilesOwnThenByHashThenByTitleThenTranslated() {
        val all = listOf(
            Caption("pt-BR", SubtitleOrigin.TRANSLATED), Caption("pt-BR", SubtitleOrigin.IMDB),
            Caption("en"), Caption("pt-BR", SubtitleOrigin.HASH), Caption("pt-BR")
        )
        assertEquals(4, plan.subtitleIndex("en", all))
        val partial = listOf(Caption("pt"), Caption("pt-BR", label = "Signs"), Caption("pt-BR", forced = true))
        assertEquals(3, plan.subtitleIndex("en", partial + all[1]))
        assertEquals(0, plan.subtitleIndex("en", listOf(all[3]) + partial))
        assertEquals(3, plan.subtitleIndex("en", all.take(4)))
        assertEquals(1, plan.subtitleIndex("en", all.take(3)))
        assertEquals(0, plan.subtitleIndex("en", all.take(1)))
        assertNull(plan.subtitleIndex("en", listOf(Caption("en", SubtitleOrigin.HASH))))
    }

    @Test fun withDubbedAudioNoneOrOnlyForcedUnlessTheProfileAsksAlways() {
        val external = listOf(Caption("pt-BR", SubtitleOrigin.HASH), Caption("pt-BR", SubtitleOrigin.IMDB))
        assertNull(plan.subtitleIndex("pt-BR", external))
        assertEquals(1, plan.subtitleIndex("pt-BR", external.take(1) + Caption("pt", forced = true)))
        assertEquals(0, plan.copy(subtitlesOnlyWhenAudioDiffers = false).subtitleIndex("pt-BR", external))
    }

    @Test fun aTranslatedSubtitleSaysSoAndAnEnglishOneSaysWhenTranslationReturns() {
        val list = ExternalSubtitle.list(JSONArray("""[
            {"url":"/api/legendas/${"t".repeat(32)}.vtt","language":"pt-BR","match":"translated","note":"traduzida"},
            {"url":"/api/legendas/${"e".repeat(32)}.vtt","language":"en","match":"hash","note":"em inglês; a tradução volta em 18 de dez."},
            {"url":"/api/legendas/${"i".repeat(32)}.vtt","language":"pt-BR","match":"imdb"}]"""))
        assertEquals(listOf(SubtitleOrigin.TRANSLATED, SubtitleOrigin.HASH, SubtitleOrigin.IMDB), list.map { it.origin })
        assertEquals("traduzida · DeepL", list[0].label)
        assertEquals("deste arquivo · em inglês; a tradução volta em 18 de dez.", list[1].label)
        assertEquals("do título", list[2].label)
        assertEquals(SubtitleOrigin.TRANSLATED, ExternalSubtitle.origin("1:" + list[0].id))
    }

    @Test fun aRealDebridLinkRelayedByTheEngineGivesTheHashOfItsBytes() {
        val engine = TorrentEngine(fake, OkHttpClient())
        val (url, key) = engine.relay(host.link)
        assertTrue(url.startsWith(fake.url("/proxy/stream").toString()))
        assertEquals(host.expected() to 300_000L, fileHash(OkHttpClient(), url))
        assertEquals(fileHash(OkHttpClient(), host.link), fileHash(OkHttpClient(), url))
        val stops = fake.stops
        engine.close(key)
        assertEquals(stops + 1, fake.stops)
        assertTrue(fake.paths().none { it.endsWith("/remove") })
    }

    @Test fun onlyPrivateFinderSubtitlesCarryTheCurrentPairing() {
        val key = KeyGenerator.getInstance("AES").generateKey()
        val store = FinderStore(RuntimeEnvironment.getApplication()) { key }
        store.pair("fixture.grant")
        val headers = mutableListOf<String?>()
        val cues = "WEBVTT\n\n00:01.000 --> 00:03.000\nAté amanhã!"
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            headers += request.header("Authorization")
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK")
                .body(cues.toResponseBody()).build()
        }.build()
        val requests = FinderRequests(client, store)
        val path = "/api/legendas/i-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.vtt"
        for (url in listOf(ORIGIN + path, "$ORIGIN/api/legendas/a.vtt", "https://elsewhere.example$path")) {
            assertEquals(cues, requests.webVtt(url, RaceCancel()).decodeToString())
        }
        assertEquals(listOf("Bearer fixture.grant", null, null), headers)
        store.signOut()
    }

    @Test fun theServerIsAskedByTheHashAndItsSubtitlesComeBackToSideLoad() {
        val key = KeyGenerator.getInstance("AES").generateKey()
        val store = FinderStore(RuntimeEnvironment.getApplication()) { key }
        store.pair("fixture.grant")
        val asked = mutableListOf<JSONObject>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            assertEquals("/api/tv/legendas", request.url.encodedPath)
            val buffer = okio.Buffer().also { request.body!!.writeTo(it) }
            asked += JSONObject(buffer.readUtf8())
            val body = """{"subtitles":[{"id":"a","url":"/api/legendas/${"a".repeat(32)}.vtt","language":"pt-BR","match":"hash"},
                {"id":"b","url":"https://elsewhere/x.vtt","language":"pt-BR","match":"imdb"},
                {"id":"c","url":"/api/legendas/${"c".repeat(32)}.vtt","language":"pt-BR","match":"imdb"}]}"""
            okhttp3.Response.Builder().request(request).protocol(okhttp3.Protocol.HTTP_1_1).code(200).message("OK")
                .body(body.toResponseBody()).build()
        }.build()
        val playback = JSONObject().put("film", "tt9000102").put("household", "home")
            .put("attendees", JSONArray().put("bruno"))

        val found = findSubtitles(FinderRequests(client, store), OkHttpClient(), "fixture.grant", playback,
            host.link, "pt-BR")

        assertTrue(asked.single().getBoolean("privateSubtitles"))
        assertEquals(host.expected(), asked.single().getString("hash"))
        assertEquals(300_000, asked.single().getInt("size"))
        assertEquals("pt-BR", asked.single().getString("language"))
        assertEquals(listOf(SubtitleOrigin.HASH, SubtitleOrigin.IMDB), found.subtitles.map { it.origin })
        assertEquals("$ORIGIN/api/legendas/${"a".repeat(32)}.vtt", found.subtitles.first().url)
        assertEquals(SubtitleOrigin.HASH, ExternalSubtitle.origin("1:" + found.subtitles.first().id))
        // The server keeps no delay for this file yet: nothing to restore, nowhere to save it.
        assertNull(found.file)
        store.signOut()
    }

    @Test fun chaptersThatTakeTooLongLeaveTheHashOfTheFileAndSayItWasTheNetwork() {
        val server = chaptersFurtherIn { MockResponse().setHeadersDelay(3, java.util.concurrent.TimeUnit.SECONDS).setResponseCode(206) }
        val key = KeyGenerator.getInstance("AES").generateKey()
        val store = FinderStore(RuntimeEnvironment.getApplication()) { key }.also { it.pair("fixture.grant") }
        val asked = mutableListOf<JSONObject>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            asked += JSONObject(okio.Buffer().also { chain.request().body!!.writeTo(it) }.readUtf8())
            throw java.io.IOException("No network in a test")
        }.build()
        val failed = mutableListOf<Exception>()
        findSubtitles(FinderRequests(client, store), OkHttpClient(), "fixture.grant", JSONObject().put("film", "tt9000102"),
            server.url("/film.mkv").toString(), "pt-BR", budgetMs = 2_000) { failed += it }
        server.shutdown()
        assertTrue("$failed", failed.single() is java.io.InterruptedIOException)
        assertEquals(300_000, asked.first().getInt("size"))
        store.signOut()
    }

    class RealDebridPhone : ViewingActivity() {
        override val requests by lazy { offline(store) }
        override val store by lazy {
            val key = KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        override val worker = org.robolectric.android.util.concurrent.PausedExecutorService()
        override val torrentEngine by lazy { TorrentEngine(fake, OkHttpClient()) }
        override val torrentWorker = java.util.concurrent.Executor { it.run() }
        val read = mutableListOf<String>()
        val asked = mutableListOf<JSONObject>()
        lateinit var answer: (JSONObject?) -> Unit
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            answer = done
        }
        override fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?): FoundSubtitles {
            read += url
            asked += body
            assertEquals("pt-BR", language)
            return FoundSubtitles(listOf(ExternalSubtitle("finder-imdb-0", "$ORIGIN/api/legendas/x.vtt", "pt-BR", SubtitleOrigin.IMDB,
                provider = "OpenSubtitles", release = "Farol.1080p", synced = true, raw = "$ORIGIN/api/legendas/y.vtt")))
        }
    }

    @After fun clear() = synchronized(fake.requests) { fake.requests.clear() }

    @Test fun aRealDebridFilmPlaysThroughTheEngineWithItsSubtitlesAndFallsBackToTheLink() {
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(RealDebridPhone::class.java, intent).setup()
        val phone = controller.get()
        val video = (phone.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup).getChildAt(0) as PhoneVideo
        val idle = { shadowOf(Looper.getMainLooper()).idle() }

        phone.answer(JSONObject().put("url", host.link).put("next", 1).put("sources", JSONArray().put(1)))
        idle()

        val relayed = video.view!!.player!!.url!!
        assertTrue(relayed.startsWith(fake.url("/proxy/stream").toString()))
        // The subtitles are looked up on the bytes the player reads.
        assertEquals(listOf(relayed), phone.read)
        // The server's description and its Sincronização automática reach the player whole.
        assertEquals(listOf("finder-imdb-0"), openedPlayback!!.subtitles.map { it.id })
        assertEquals("do título · OpenSubtitles · Farol.1080p", openedPlayback!!.subtitles.single().label)
        assertEquals("$ORIGIN/api/legendas/y.vtt", openedPlayback!!.subtitles.single().raw)
        // A profile without the toggle keeps the server's default: aligned.
        assertTrue(phone.asked.single().getBoolean("autosync"))

        PlayerEvents.listener.onPlayerError(PlaybackException("relay", null, PlaybackException.ERROR_CODE_IO_UNSPECIFIED))
        idle()
        assertEquals(host.link, video.view!!.player!!.url)
        assertEquals(listOf("finder-imdb-0"), openedPlayback!!.subtitles.map { it.id })
        PlayerEvents.listener.onPlaybackStateChanged(Player.STATE_READY)
        idle()
        controller.pause().stop().destroy()
    }

    @Test fun theLookupSendsHerOtherLanguagesAndHerAutosyncToggle() {
        val intent = Intent().putExtra("viewing", """{"film":"tt9000102","household":"home","attendees":["bruno"],
            "playbackProfile":{"preferredAudioLanguage":"en","fallbackAudioLanguage":"en","subtitleLanguage":"pt-BR",
            "subtitleFallbacks":["es","en"],"subtitleAutosync":false,
            "subtitlesOnlyWhenAudioDiffers":true,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        val controller = Robolectric.buildActivity(RealDebridPhone::class.java, intent).setup()
        val phone = controller.get()
        phone.answer(JSONObject().put("url", host.link).put("next", 1).put("sources", JSONArray().put(1)))
        shadowOf(Looper.getMainLooper()).idle()
        val asked = phone.asked.single()
        assertEquals(listOf("es", "en"), asked.getJSONArray("subtitleFallbacks").let { list -> List(list.length()) { list.getString(it) } })
        assertFalse(asked.getBoolean("autosync"))
        assertEquals("tt9000102", asked.getString("film"))
        controller.pause().stop().destroy()
    }
}
