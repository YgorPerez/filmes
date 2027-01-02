package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.common.C
import androidx.media3.common.Tracks
import androidx.media3.common.TrackGroup
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Format
import androidx.media3.exoplayer.source.SilenceMediaSource
import androidx.media3.ui.PlayerView
import org.robolectric.Shadows.shadowOf
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import androidx.media3.exoplayer.ExoPlayer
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
        // MainActivity's filter for it is generated from app.config.ts (app-config.test.ts, #2754).
    }

    private fun withEpisode(check: (PlayerView, ExoPlayer) -> Unit) {
        val view = PlayerView(RuntimeEnvironment.getApplication())
        val media = view.createTitlePlayer()
        try {
            // Keep the synthetic stream active until the test explicitly pauses or stops it.
            media.repeatMode = Player.REPEAT_MODE_ONE
            media.setMediaSource(SilenceMediaSource(60_000_000))
            media.play()
            media.prepare()
            check(view, media)
        } finally {
            view.player = null
            media.release()
        }
    }

    private fun ExoPlayer.drainPlayback() {
        val done = CountDownLatch(1)
        Handler(playbackLooper).post { done.countDown() }
        assertTrue(done.await(5, TimeUnit.SECONDS))
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun episodeScreenStaysAwakeOnlyWhilePlayingOrBuffering() = withEpisode { view, media ->
        fun checkScreen(expected: Boolean) {
            media.drainPlayback()
            assertEquals(expected, view.keepScreenOn)
        }
        checkScreen(true)
        media.pause()
        checkScreen(false)
        media.play()
        checkScreen(true)
        media.stop()
        checkScreen(false)
    }

    @Test fun episodeAudioYieldsToAnInterruptionAndResumesOnGain() = withEpisode { view, media ->
        val audio = shadowOf(view.context.getSystemService(AudioManager::class.java))
        media.drainPlayback()
        val focus = requireNotNull(audio.lastAudioFocusRequest).listener
        focus.onAudioFocusChange(AudioManager.AUDIOFOCUS_LOSS_TRANSIENT)
        media.drainPlayback()
        assertEquals(Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS, media.playbackSuppressionReason)
        assertFalse(view.keepScreenOn)
        focus.onAudioFocusChange(AudioManager.AUDIOFOCUS_GAIN)
        media.drainPlayback()
        assertEquals(Player.PLAYBACK_SUPPRESSION_REASON_NONE, media.playbackSuppressionReason)
        assertTrue(view.keepScreenOn)
    }

    @Test fun keepsTheChoosersLanguageAndSubtitlePreferences() {
        val plan = FinderPlaybackPlan.of(JSONObject("""{
            "preferredAudioLanguage":"pt-BR", "fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR", "subtitlesOnlyWhenAudioDiffers":true,
            "subtitleSize":"large", "subtitleStyle":"yellow"
        }"""))
        assertEquals(listOf("pt-BR", "en"), plan.lists.audio)
        assertEquals(listOf("pt-BR"), plan.lists.subtitles)
        assertTrue(plan.subtitlesOnlyWhenAudioDiffers)
        assertEquals(SubtitleAppearance(scale = 125f, color = "#FFEB3B"), plan.appearance)
        assertEquals(1, plan.audioIndex(listOf("eng", "por")))
        assertEquals(0, plan.audioIndex(listOf("eng", "fra")))
        assertEquals(1, plan.subtitleIndex("eng", listOf(Caption("eng"), Caption("por"))))
        assertNull(plan.subtitleIndex("por", listOf(Caption("pt"))))
        assertEquals(0, plan.subtitleIndex("por", listOf(Caption("pt", forced = true))))
    }

    @Test fun theOriginalAudioIsTheTitlesOwnLanguageBeforeTheFallback() {
        val plan = FinderPlaybackPlan.of(JSONObject("""{
            "preferredAudioLanguage":"original", "fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR", "subtitlesOnlyWhenAudioDiffers":true
        }"""))
        assertEquals(1, plan.audioIndex(listOf("eng", "ger"), listOf("de")))
        // Nobody knows the original, or the file lacks it: the fallback, as before.
        assertEquals(0, plan.audioIndex(listOf("eng", "ger")))
        assertEquals(1, plan.audioIndex(listOf("fra", "eng"), listOf("de")))
    }

    @Test fun theTrackThatStartsFollowsHerWholeList() {
        val plan = FinderPlaybackPlan.of(JSONObject("""{
            "audioLanguages":["pt-BR","original","en"], "preferredAudioLanguage":"pt-BR", "fallbackAudioLanguage":"en",
            "subtitleLanguage":"pt-BR", "subtitlesOnlyWhenAudioDiffers":true
        }"""))
        assertEquals(1, plan.audioIndex(listOf("eng", "jpn"), listOf("ja")))
        assertEquals(2, plan.audioIndex(listOf("eng", "jpn", "por"), listOf("ja")))
        assertEquals(0, plan.audioIndex(listOf("eng", "fra"), listOf("ja")))
    }

    @Test fun theOneTrackThatSaysNoLanguageIsTheOneTheSourcePromised() = withEpisode { _, media ->
        fun playback(first: String) = TitlePlayback(FinderPlaybackPlan.of(JSONObject("""{
            "preferredAudioLanguage":"$first","fallbackAudioLanguage":"pt-BR","subtitleLanguage":"pt-BR",
            "subtitlesOnlyWhenAudioDiffers":true}""")))
        val both = SaidAudio(null, listOf("pt-BR", "en"))
        fun starts(said: SaidAudio?, vararg languages: String?, first: String = "en", roles: Int = 0, asked: String? = null): Int? {
            val group = TrackGroup(*languages.map {
                Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(it).setRoleFlags(if (it == null) roles else 0).build()
            }.toTypedArray())
            val audio = Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length))
            playback(first).apply { speak(asked) }.selectTracks(media, Tracks(listOf(audio)), said)
            return media.trackSelectionParameters.overrides[group]?.trackIndices?.single()
        }
        assertEquals(1, starts(both, "pt", null))
        assertEquals(1, starts(both, "pt", "und"))
        assertEquals(1, starts(both, "pt", null, first = "pt-BR", asked = "en"))
        // The source promised none, or not hers; two say nothing; one says hers; it is a commentary.
        assertEquals(0, starts(null, "pt", null))
        assertEquals(0, starts(SaidAudio(null, listOf("pt-BR", "es")), "pt", null))
        assertEquals(0, starts(both, "pt", null, "und"))
        assertEquals(2, starts(both, "pt", null, "eng"))
        assertEquals(0, starts(both, "pt", "mul", null))
        assertEquals(0, starts(both, "pt", null, roles = C.ROLE_FLAG_COMMENTARY))
    }

    private class Voice(val language: String?, val main: Boolean = false, val roles: Int = 0, val name: String? = null)

    /** The voice of a file that starts, by its place; null leaves it to Media3. */
    private fun starts(media: Player, voices: List<Voice>, original: List<String> = emptyList(), guessed: List<String>? = null,
                       hers: List<String> = listOf("original", "pt-BR"), only: Boolean = false, asked: String? = null,
                       promised: List<String>? = null, picked: Pair<List<Voice>, Int>? = null): Int? {
        val audio = tracksOf(voices)
        val plan = JSONObject().put("audioLanguages", org.json.JSONArray(hers)).put("preferredAudioLanguage", hers.first())
            .put("fallbackAudioLanguage", hers.last()).put("onlyAudioLanguages", only)
            .put("subtitleLanguage", "pt-BR").put("subtitlesOnlyWhenAudioDiffers", true)
        TitlePlayback(FinderPlaybackPlan.of(plan)).apply {
            originalAudio = original
            guessedOriginal = guessed
            speak(asked)
            // By hand, in the file before.
            picked?.let { (before, at) ->
                val file = tracksOf(before)
                selectTracks(media, Tracks(listOf(file)))
                media.trackSelectionParameters = media.trackSelectionParameters.buildUpon()
                    .setOverrideForType(TrackSelectionOverride(file.mediaTrackGroup, at)).build()
                remember(LivePlayer(media, "tt9050701", 1))
            }
        }.selectTracks(media, Tracks(listOf(audio)), promised?.let { SaidAudio(null, it) })
        return media.trackSelectionParameters.overrides[audio.mediaTrackGroup]?.trackIndices?.single()
    }

    private fun tracksOf(voices: List<Voice>): Tracks.Group {
        val group = TrackGroup(*voices.map {
            Format.Builder().setSampleMimeType("audio/mp4a-latm").setLanguage(it.language).setLabel(it.name).setRoleFlags(it.roles)
                .setSelectionFlags(if (it.main) C.SELECTION_FLAG_DEFAULT else 0).build()
        }.toTypedArray())
        return Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length))
    }

    /** #6141: nobody knows the original, and the file's own default may be a dub. */
    @Test fun withAnUnknownOriginalTheVoiceOfItsCountryStarts() = withEpisode { _, media ->
        val file = listOf(Voice("ru", main = true), Voice("por"), Voice("eng"))
        assertEquals(2, starts(media, file, guessed = listOf("en")))
        // A country speaks several: the file's main voice goes first when it is in one of them.
        assertEquals(1, starts(media, listOf(Voice("eng"), Voice("hin", main = true)), guessed = listOf("en", "hi")))
        assertEquals(1, starts(media, listOf(Voice("ru", main = true), Voice("hin"), Voice("eng")), guessed = listOf("hi", "en")))
        // The file has none of them, or nobody knows the country: its main voice, before her next language.
        assertEquals(0, starts(media, file, guessed = listOf("ja")))
        assertEquals(0, starts(media, file, guessed = emptyList()))
        assertEquals(1, starts(media, listOf(Voice("eng", roles = C.ROLE_FLAG_COMMENTARY, main = true), Voice("ru")), guessed = emptyList()))
    }

    /** No voice is flagged as main: her next language, as on the web, and a file with none of hers is left to Media3. */
    @Test fun withNoMainVoiceTheGuessGoesOnToHerNextLanguage() = withEpisode { _, media ->
        assertEquals(1, starts(media, listOf(Voice("ru"), Voice("por")), guessed = listOf("ja")))
        assertNull(starts(media, listOf(Voice("ru"), Voice("fra")), guessed = listOf("ja")))
    }

    private val commentary = Voice("eng", name = "Director's Commentary")

    @Test fun aCommentaryIsNotTheLanguageAFileWasToHave() {
        fun lacks(vararg voices: Voice) = Tracks(listOf(tracksOf(voices.toList()))).lackAudio(listOf("en"))
        assertTrue(lacks(commentary, Voice("por")))
        assertFalse(lacks(commentary, Voice("eng")))
        assertFalse(lacks(commentary, Voice(null)))
        // It is all that the file has.
        assertFalse(lacks(commentary))
    }

    @Test fun aCommentaryDoesNotNameTheVoiceThatSaysNoLanguage() = withEpisode { _, media ->
        val unnamed = Voice("und")
        for (file in listOf(listOf(commentary, unnamed, Voice("por")), listOf(commentary, unnamed), listOf(unnamed, commentary)))
            assertEquals(file.indexOf(unnamed), starts(media, file, original = listOf("en"), promised = listOf("en")))
    }

    @Test fun aVoiceShePickedIsMatchedAmongTheVoicesAndACommentaryAmongAll() = withEpisode { _, media ->
        val next = listOf(commentary, Voice("eng", name = "Surround"))
        val before = listOf(Voice("eng", name = "Stereo"), commentary)
        assertEquals(1, starts(media, next, picked = before to 0))
        assertEquals(0, starts(media, next, picked = before to 1))
    }

    /** What she turned to by hand is a commentary, and not its language: a dub in it is not hers. */
    @Test fun aCommentaryShePickedDoesNotAskForADubInItsLanguage() = withEpisode { _, media ->
        val japanese = Voice("jpn")
        val dub = Voice("eng", name = "Surround")
        for (aside in listOf(commentary, Voice("eng", roles = C.ROLE_FLAG_COMMENTARY))) {
            fun next(vararg voices: Voice) = starts(media, voices.toList(), original = listOf("ja"), picked = listOf(japanese, aside) to 1)
            assertEquals(1, next(dub, japanese))
            assertEquals(1, next(dub, japanese, Voice("eng", name = "Writer's Commentary")))
            assertEquals(1, next(Voice("eng", name = "English AD"), japanese))
            // The same one goes on.
            assertEquals(2, next(dub, japanese, aside))
        }
    }

    @Test fun withNoneOfHersACommentaryDoesNotStart() = withEpisode { _, media ->
        val french = Voice("fra", main = true, roles = C.ROLE_FLAG_COMMENTARY)
        assertEquals(1, starts(media, listOf(french, Voice("jpn"))))
        assertEquals(2, starts(media, listOf(french, Voice("jpn"), Voice("kor", main = true))))
        assertNull(starts(media, listOf(Voice("fra", main = true), Voice("jpn"))))
    }

    @Test fun theVersionOfHerCountryGoesBeforeTheMainVoice() = withEpisode { _, media ->
        val file = listOf(Voice("pt-BR"), Voice("pt-PT", main = true))
        assertEquals(0, starts(media, file, asked = "pt-BR"))
        assertEquals(1, starts(media, file, asked = "pt"))
    }

    @Test fun theGuessGivesWayToWhatIsKnown() = withEpisode { _, media ->
        val file = listOf(Voice("ru", main = true), Voice("por"), Voice("eng"))
        assertEquals(0, starts(media, file, original = listOf("ru"), guessed = listOf("en")))
        assertEquals(1, starts(media, file, guessed = listOf("en"), hers = listOf("pt-BR", "original")))
        assertEquals(1, starts(media, file, guessed = listOf("en"), asked = "pt-BR"))
        // "Só estes" lets no guess in.
        assertEquals(1, starts(media, file, guessed = listOf("en"), only = true))
        // An older server says nothing: as before.
        assertEquals(1, starts(media, file))
    }

    @Test fun ofTwoVoicesOfALanguageTheDialogueStartsAndThenTheMainOne() = withEpisode { _, media ->
        val original = listOf("en")
        for (aside in listOf(Voice("eng", roles = C.ROLE_FLAG_COMMENTARY), Voice("eng", roles = C.ROLE_FLAG_DESCRIBES_VIDEO),
            Voice("eng", name = "Director's Commentary"), Voice("eng", main = true, name = "English AD"))) {
            assertEquals(1, starts(media, listOf(aside, Voice("eng")), original))
            assertEquals(1, starts(media, listOf(aside, Voice("eng")), guessed = original))
            assertEquals(1, starts(media, listOf(aside, Voice("eng")), asked = "en"))
            // With no other voice it plays.
            assertEquals(0, starts(media, listOf(aside), original))
        }
        assertEquals(1, starts(media, listOf(Voice("eng"), Voice("eng", main = true)), original))
    }

    /** The source promised one language and the file has one voice: a commentary beside it takes nothing from that. */
    @Test fun aCommentaryBesideTheOnlyVoiceDoesNotHideWhatItSpeaks() = withEpisode { _, media ->
        fun captions(vararg voices: Voice): Int? {
            val text = TrackGroup(*listOf(0, C.SELECTION_FLAG_FORCED).map {
                Format.Builder().setSampleMimeType("text/vtt").setLanguage("por").setSelectionFlags(it).build()
            }.toTypedArray())
            val group = Tracks.Group(text, false, IntArray(2) { C.FORMAT_HANDLED }, BooleanArray(2))
            TitlePlayback(FinderPlaybackPlan.of(JSONObject("""{"audioLanguages":["original"],"preferredAudioLanguage":"original",
                "fallbackAudioLanguage":"original","subtitleLanguage":"pt-BR","subtitlesOnlyWhenAudioDiffers":true}"""))).apply {
                originalAudio = listOf("pt")
            }.selectTracks(media, Tracks(listOf(tracksOf(voices.toList()), group)), SaidAudio("pt", listOf("pt")))
            return media.trackSelectionParameters.overrides[text]?.trackIndices?.single()
        }
        assertEquals(1, captions(Voice("und")))
        assertEquals(1, captions(Voice("und"), commentary))
    }

    @Test fun manualLanguagesAndDisabledCaptionsSurviveReorderedSources() = withEpisode { _, media ->
        val playback = TitlePlayback(FinderPlaybackPlan.of(JSONObject("""{
            "preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}""")))
        fun tracks(mime: String, vararg languages: String): Tracks.Group {
            val group = TrackGroup(*languages.map { Format.Builder().setSampleMimeType(mime).setLanguage(it).build() }.toTypedArray())
            return Tracks.Group(group, false, IntArray(group.length) { C.FORMAT_HANDLED }, BooleanArray(group.length))
        }
        val audio = tracks("audio/mp4a-latm", "pt", "en")
        val text = tracks("text/vtt", "pt", "fr")
        playback.selectTracks(media, Tracks(listOf(audio, text)))
        media.trackSelectionParameters = media.trackSelectionParameters.buildUpon()
            .setOverrideForType(TrackSelectionOverride(audio.mediaTrackGroup, 1))
            .setOverrideForType(TrackSelectionOverride(text.mediaTrackGroup, 1)).build()
        val current = LivePlayer(media, "tt9050701", 1)
        playback.remember(current)
        val french = tracks("text/vtt", "fr", "pt")
        val english = tracks("audio/mp4a-latm", "en", "pt")
        playback.selectTracks(media, Tracks(listOf(english, french)))
        fun selected(group: Tracks.Group) = media.trackSelectionParameters.overrides[group.mediaTrackGroup]?.trackIndices
        assertEquals(listOf(0), selected(english))
        assertEquals(listOf(0), selected(french))
        media.trackSelectionParameters = media.trackSelectionParameters.buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_TEXT).setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build()
        playback.remember(current)
        val fallback = tracks("audio/mp4a-latm","es","pt")
        playback.selectTracks(media, Tracks(listOf(fallback, text)))
        assertEquals(listOf(1), selected(fallback))
        assertTrue(C.TRACK_TYPE_TEXT in media.trackSelectionParameters.disabledTrackTypes)
    }

    @Test fun fallbackRestoresPositionAndPlayIntentBeforePreparation() {
        val playback = TitlePlayback(null)
        playback.restore(23000)
        fun player() = ExoPlayer.Builder(RuntimeEnvironment.getApplication()).build()
        for ((attempt, playing) in listOf(true, false, true).withIndex()) {
            val media = player()
            try {
                playback.open(media, "file:///fixture.mp4")
                assertEquals(playing, media.playWhenReady)
                assertEquals(if (attempt == 0) 23000L else 12345L, media.currentPosition)
                media.seekTo(12345L)
                val current = LivePlayer(media, "tt9050701", attempt + 1, source = attempt + 2)
                val frame = current.state()
                assertEquals(attempt + 2, frame.getInt("source"))
                current.applyCommand(frame.put("type", if (playing) "pause" else "play"))
                playback.remember(current)
            } finally {
                media.release()
            }
        }
    }

    @Test fun fallbackKeepsTheEpisodeAndReportsItOnceToTheSelectedViewers() {
        val session = JSONObject("""{"household":"casa-do-bruno","film":"tt9050701",
            "attendees":["iara","bruno"],"episode":{"episode":"tt9050713","season":2,"number":1}}""")
        val playback = EpisodePlayback(session)
        val retry = playback.resolve(3)
        assertEquals("tt9050701", retry.getString("film"))
        assertEquals(2, retry.getInt("season"))
        assertEquals(1, retry.getInt("episode"))
        assertEquals(3, retry.getInt("from"))
        assertEquals("tt9050713", retry.getString("episodeId"))
        val checkpoint = PlaybackCheckpoint(JSONObject("""{"position":0,"revisions":[1,4]}"""))
        val sent = mutableListOf<JSONObject>()
        fun send(body: JSONObject): JSONObject {
            sent.add(JSONObject(body.toString()))
            if (sent.size == 1) throw java.io.IOException()
            return JSONObject().put("position", body.getInt("position")).put("revisions", org.json.JSONArray(listOf(sent.size, sent.size + 3)))
        }
        assertFalse(checkpoint.save(playback.sample(1000), false, ::send))
        assertTrue(checkpoint.save(playback.sample(23456), false, ::send))
        assertEquals(3, sent.size)
        assertTrue(checkpoint.save(playback.sample(60000), true, ::send))
        assertEquals(4, sent.size)
        assertTrue(checkpoint.save(playback.sample(60000), true, ::send))

        assertEquals(listOf(1000, 1000, 23456, 0), sent.map { it.getInt("position") })
        assertEquals(listOf(false, false, false, true), sent.map { it.getBoolean("completed") })
        assertEquals(listOf("[1,4]", "[1,4]", "[2,5]", "[3,6]"), sent.map { it.getJSONArray("revisions").toString() })
        assertEquals(sent[0].toString(), sent[1].toString())
        assertEquals(3, sent.map { it.getString("checkpoint") }.distinct().size)
        for (body in sent) {
            assertEquals("tt9050713", body.getString("episodeId"))
            assertEquals("""["iara","bruno"]""", body.getJSONArray("attendees").toString())
        }
        assertEquals(0, checkpoint.position)
    }
}
