package cloud.temestudo.finder

import android.app.Application
import android.content.Intent
import android.media.MediaPlayer
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import androidx.core.view.allViews
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SourceTest {
    class Phone : ViewingActivity() {
        override val store by lazy {
            val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
            FinderStore(this) { key }.also { it.pair("fixture") }
        }
        lateinit var answer: (JSONObject?) -> Unit
        lateinit var request: JSONObject
        override fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
            request = body
            answer = done
        }
    }

    private fun source(n: Int) = JSONObject("""{"url":"https://fixture.test/$n","next":$n,"sources":[1,2]}""")
    private val intent = Intent().putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno"]}""")
    private val phone by lazy { Robolectric.buildActivity(Phone::class.java, intent).setup().get() }
    private val screen by lazy { phone.findViewById<ViewGroup>(android.R.id.content).getChildAt(0) as ViewGroup }
    private val video by lazy { screen.getChildAt(0) as PhoneVideo }
    private val button by lazy { screen.allViews.filterIsInstance<Button>().single { it.text.startsWith("Fonte") } }

    private fun start() {
        phone.answer(source(1))
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        video.seekTo(13000)
    }

    private fun switch() {
        button.performClick()
        ShadowAlertDialog.getLatestAlertDialog().listView.performItemClick(null, 0, 0)
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun error() {
        shadowOf(video).onErrorListener.onError(MediaPlayer(), 1, 0)
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun revocationStopsPlaybackAndInvalidatesPendingSourcesAndPhoneRollback() {
        start()
        phone.store.revokeIfRejected("fixture", 403)
        phone.store.revoke("old")
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(video.isPlaying)
        switch()
        phone.answer(source(2))
        val lateError = shadowOf(video).onErrorListener
        phone.store.revokeIfRejected("fixture", 410)
        shadowOf(Looper.getMainLooper()).idle()
        lateError.onError(MediaPlayer(), 1, 0)
        phone.answer(source(1))
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(video.isPlaying)
        assertTrue(phone.isFinishing)
        assertNull(shadowOf(phone).resultIntent)
    }

    @Test fun losingASecondViewerStopsTheWholeViewingBeforeALateResolution() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno","iara"]}""")
        start()
        switch()
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        phone.answer(source(2))
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(video.isPlaying)
        assertEquals("https://fixture.test/1", shadowOf(video).videoPath)
        assertTrue(phone.isFinishing)
        assertNull(shadowOf(phone).resultIntent)
    }

    @Test fun castKeepsTheTelevisionChooserAndViewers() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"films":[],"household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        phone.receive(phone.state().put("type", "start").put("film", "tt9000102")
            .put("chooser", "teo").put("attendees", org.json.JSONArray().put("teo")))
        assertEquals("tt9000102", phone.request.getString("film"))
        assertEquals("iara", phone.request.getString("chooser"))
        assertEquals("""["bruno","iara"]""", phone.request.getJSONArray("attendees").toString())
    }

    @Test fun castStartsAnEpisodeWithOnlyTheTelevisionGroup() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"films":[],"household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        val command = phone.state().put("type", "start").put("film", "tt9050703")
            .put("episodeId", "tt9050733").put("season", 2).put("episode", 1)
        phone.receive(command)
        assertEquals("tt9050733", phone.request.getString("episodeId"))
        assertEquals(2, phone.request.getInt("season"))
        assertEquals("iara", phone.request.getString("chooser"))
        assertEquals("""["bruno","iara"]""", phone.request.getJSONArray("attendees").toString())
    }

    @Test fun exhaustedCastAcceptsAnotherTitleButNeverTheOriginalInvitation() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        intent.putExtra("viewing", """{"films":[],"household":"home","attendees":["iara"]}""")
        val first = phone.state().put("type", "start").put("film", "tt9000102")
        phone.receive(first)
        phone.answer(null)
        val fresh = phone.state()
        assertEquals("ready", fresh.getString("type"))
        phone.receive(first.put("film", "tt9000103"))
        assertEquals("tt9000102", phone.request.getString("film"))
        phone.receive(fresh.put("type", "start").put("film", "tt9000101"))
        assertEquals("tt9000101", phone.request.getString("film"))
    }

    @Test fun revokedTelevisionStopsAndIgnoresThePendingFallback() {
        val app = org.robolectric.RuntimeEnvironment.getApplication()
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        phone.answer(source(1))
        val tv = screen.allViews.filterIsInstance<android.widget.VideoView>().single()
        assertTrue(tv.isPlaying)
        shadowOf(tv).onErrorListener.onError(MediaPlayer(), 1, 0)
        phone.store.revoke("fixture")
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse(tv.isPlaying)
        assertTrue(phone.isFinishing)
        assertEquals(0, phone.request.getInt("from"))
    }

    @org.robolectric.annotation.Implements(EpisodePlayback::class)
    class SilentEpisode {
        @org.robolectric.annotation.Implementation
        fun open(media: androidx.media3.common.Player, url: String) {
            (media as androidx.media3.exoplayer.ExoPlayer).setMediaSource(
                androidx.media3.exoplayer.source.SilenceMediaSource(60_000_000))
            media.play()
        }
    }

    @Config(shadows = [SilentEpisode::class])
    @Test fun remoteSourceAndTrackReportsFollowPreparedMedia() {
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","chooser":"iara","attendees":["bruno","iara"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        phone.answer(source(1).put("nextEpisode", JSONObject("""{"episode":"tt9050714","number":2,"season":2,"title":"Verão","code":"T2E2"}""")))
        val view = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single()
        val media = view.player as androidx.media3.exoplayer.ExoPlayer
        repeat(6) {
            val done = java.util.concurrent.CountDownLatch(1)
            android.os.Handler(media.playbackLooper).post { done.countDown() }
            assertTrue(done.await(5, java.util.concurrent.TimeUnit.SECONDS))
            shadowOf(Looper.getMainLooper()).idle()
        }
        val actual = phone.state()
        assertEquals("state", actual.getString("type"))
        assertEquals("tt9050713", actual.getString("episodeId"))
        assertTrue(actual.getBoolean("hasNext"))
        assertEquals("[1,2]", actual.getJSONArray("sources").toString())
        assertEquals(1, actual.getInt("selectedAudio"))
        phone.receive(actual.put("type","audio").put("value",1))
        assertTrue(media.trackSelectionParameters.overrides.isNotEmpty())
        phone.receive(phone.state().put("type","source").put("value",2))
        assertEquals(1, phone.request.getInt("from"))
        assertEquals(1, phone.state().getInt("source"))
        phone.answer(null)
        assertSame(media,view.player)
        assertEquals(1,phone.state().getInt("source"))
        phone.finish()
    }

    @Config(shadows = [SilentEpisode::class])
    @Test fun removingAnEpisodeViewerReleasesMedia3() {
        intent.putExtra("viewing", """{"film":"tt9050701","household":"home","chooser":"iara","attendees":["bruno","iara"],
            "episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"},
            "playbackProfile":{"preferredAudioLanguage":"pt","fallbackAudioLanguage":"en","subtitleLanguage":"pt",
            "subtitlesOnlyWhenAudioDiffers":false,"subtitleSize":"medium","subtitleStyle":"white"}}""")
        assertEquals("iara", phone.request.getString("chooser"))
        phone.answer(source(1))
        val view = screen.allViews.filterIsInstance<androidx.media3.ui.PlayerView>().single()
        assertTrue(view.player!!.playWhenReady)
        phone.store.rememberLocks("fixture", "fixture", JSONObject("""{"profiles":[{"person":"bruno"}]}"""))
        shadowOf(Looper.getMainLooper()).idle()
        assertNull(view.player)
        assertNull(view.parent)
        assertTrue(phone.isFinishing)
    }

    @Test fun qualityAndSourceShareTheCursorAndReturnTheLastPausedFilm() {
        intent.putExtra("viewing", """{"film":"tt9000101","household":"home","attendees":["bruno","iara"],"chooser":"iara"}""")
        assertEquals("iara", phone.request.getString("chooser"))
        fun clip(n: Int, height: Int) = source(n).put("resolution", height)
            .put("qualities", org.json.JSONArray("[1080,480]"))
        assertTrue(phone.request.getBoolean("sources"))
        assertTrue(phone.request.getBoolean("qualities"))
        phone.answer(clip(1, 1080))
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        val quality = screen.allViews.filterIsInstance<Button>().single { it.text.startsWith("Qualidade") }
        quality.performClick()
        ShadowAlertDialog.getLatestAlertDialog().listView.performItemClick(null, 1, 1)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(480, phone.request.getInt("resolution"))
        assertTrue(video.isPlaying)
        video.seekTo(17000)
        video.pause()
        phone.answer(clip(2, 480))
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        assertEquals("Fonte 2 · Trocar", button.text)
        assertEquals("Qualidade · 480p", quality.text)
        switch()
        assertEquals(0, phone.request.getInt("from"))
        assertFalse(phone.request.has("resolution"))
        phone.answer(clip(1, 1080))
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        assertEquals("Qualidade · 1080p", quality.text)
        assertFalse(video.isPlaying)
        phone.finish()
        val result = JSONObject(shadowOf(phone).resultIntent.getStringExtra("playback")!!)
        assertEquals("iara", result.getString("person"))
        assertEquals(17000, result.getInt("position"))
        assertEquals(1080, result.getInt("resolution"))
    }

    @Test fun completingDuringASwitchDiscardsTheLateSource() {
        start()
        switch()
        shadowOf(video).onCompletionListener.onCompletion(null)
        phone.answer(source(2))
        assertEquals("https://fixture.test/1", shadowOf(video).videoPath)
        assertEquals("idle", phone.state().getString("type"))
        assertEquals(View.VISIBLE, button.visibility)
    }

    @Test fun unavailableOrMalformedResolutionKeepsThePreparedSource() {
        start()
        for (response in listOf(null, source(2).put("url", "invalid"), JSONObject())) {
            switch()
            phone.answer(response)
            assertTrue(video.isPlaying)
            assertEquals(13000, video.currentPosition)
            assertEquals("Fonte 1 · Trocar", button.text)
            assertEquals(View.VISIBLE, button.visibility)
        }
    }

    @Test fun unplayableReplacementRestoresThePreviousSourceAtTheLatestPause() {
        start()
        switch()
        video.seekTo(17000)
        video.pause()
        phone.answer(source(2))
        error()
        assertEquals("https://fixture.test/1", shadowOf(video).videoPath)
        assertFalse(video.isPlaying)
        assertEquals(17000, video.currentPosition)
    }

    @Test fun replacementThatFailsBeforeItsFirstFrameRestoresThePausedSource() {
        start()
        switch()
        video.seekTo(17000)
        video.pause()
        phone.answer(source(2))
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        error()
        assertEquals("https://fixture.test/1", shadowOf(video).videoPath)
        assertFalse(video.isPlaying)
        assertEquals(17000, video.currentPosition)
        shadowOf(video).onPreparedListener.onPrepared(MediaPlayer())
        assertEquals("Fonte 1 · Trocar", button.text)
        assertEquals(View.VISIBLE, button.visibility)
    }

    @Test fun renderedReplacementUsesNormalFallbackInsteadOfReopeningTheOldSource() {
        start()
        switch()
        phone.answer(source(2))
        val media = MediaPlayer()
        shadowOf(video).onPreparedListener.onPrepared(media)
        shadowOf(media).invokeInfoListener(MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START, 0)
        error()
        phone.answer(source(3).put("sources", org.json.JSONArray("[1,2,3]")))
        assertEquals("https://fixture.test/3", shadowOf(video).videoPath)
        media.release()
    }

    @Test fun failureImmediatelyAfterPauseKeepsThePauseDuringFallback() {
        start()
        video.pause()
        error()
        phone.answer(source(2))
        assertEquals("https://fixture.test/2", shadowOf(video).videoPath)
        assertFalse(video.isPlaying)
        assertEquals(13000, video.currentPosition)
    }

    @Test fun remotePauseBeforeTheNextSampleSurvivesAnImmediateError() {
        val path = "file:///fixture.mp4"
        ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(path), ShadowMediaPlayer.MediaInfo(60000, 0))
        val media = MediaPlayer()
        media.setDataSource(path)
        media.prepare()
        phone.answer(source(1))
        shadowOf(video).onPreparedListener.onPrepared(media)
        media.start()
        media.seekTo(13000)
        shadowOf(media).invokeSeekCompleteListener()
        phone.receive(phone.state().put("type", "pause"))
        assertFalse(media.isPlaying)
        error()
        phone.answer(source(2))
        assertFalse(video.isPlaying)
        assertEquals(13000, video.currentPosition)
        media.release()
    }
}
