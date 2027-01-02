package cloud.temestudo.finder

import android.app.Activity
import android.content.Intent
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.SilenceMediaSource
import androidx.media3.exoplayer.source.SinglePeriodTimeline
import androidx.media3.exoplayer.source.WrappingMediaSource
import org.junit.rules.ExternalResource
import org.robolectric.Robolectric
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.annotation.RealObject
import org.robolectric.util.ReflectionHelpers
import org.robolectric.util.ReflectionHelpers.ClassParameter

/** Opens a test's screens and destroys them with it, as Android does. One left open stays whole in memory for the
 * rest of the run, held by the store's authorizations and by what its parked worker never ran (#3236). */
class Screens : ExternalResource() {
    private val opened = mutableListOf<ActivityController<*>>()
    /** `ready` gives the screen what it needs before it starts. */
    fun <T : Activity> open(type: Class<T>, intent: Intent, ready: (T) -> Unit = {}): ActivityController<T> =
        Robolectric.buildActivity(type, intent).also { opened += it; ready(it.get()) }.setup()
    /** Leaves a screen before the test ends. */
    fun close(screen: Activity) = opened.single { it.get() === screen }.close()
    fun closeAll() = opened.filterNot { it.get().isDestroyed }.forEach { it.close() }
    /** What a test changes for its film is for it alone: the next class in this JVM starts as the first one did. */
    override fun after() = try { closeAll() } finally {
        silenceUs = SILENCE_US
        ReflectionHelpers.setField(SecondPicture, "refusals", 0)
        ReflectionHelpers.setField(SecondPicture, "refusedUntil", 0L)
    }
}

/** The server's requests of a viewing that asks it nothing: none leaves the test. */
internal fun offline(store: FinderStore) = FinderRequests(okhttp3.OkHttpClient.Builder()
    .addInterceptor { throw java.io.IOException("No network in a test") }.build(), store)

/** The side-loaded subtitles the last title opened with. */
var openedSubtitles: List<ExternalSubtitle> = emptyList()
/** The playback of the last title opened. */
var openedPlayback: TitlePlayback? = null
/** Where its player was told to start. */
var openedAt: Long? = null

private const val SILENCE_US = 60_000_000L

/** How long the silence of a file is: a second decoder reads no further than it. [Screens] puts it back. */
internal var silenceUs = SILENCE_US

/** A minute of silence, or [silenceUs], that says it is [url]. */
internal fun silent(url: String): androidx.media3.exoplayer.source.MediaSource {
    val lastsUs = silenceUs
    val silence = SilenceMediaSource.Factory().setDurationUs(lastsUs).setTag(url).createMediaSource()
    // Tests can send READY before the playback thread publishes the silence's seekable timeline.
    return object : WrappingMediaSource(silence) {
        override fun getInitialTimeline() = SinglePeriodTimeline(lastsUs, true, false, false, null, silence.mediaItem)
    }
}

/** A minute of silence in place of the source, opened where the title would open it. */
private fun open(real: TitlePlayback, media: Player, url: String, subtitles: List<ExternalSubtitle> = emptyList()) {
    openedSubtitles = subtitles
    openedPlayback = real
    openedAt = real.positionMs
    // As the real one does: the playback goes on with this file.
    real.adopt(url, subtitles)
    (media as ExoPlayer).setMediaSource(silent(url), real.positionMs)
}

/** Opens without playing, so real Media3 callbacks can be drained without reaching the end. */
@Implements(TitlePlayback::class)
class PausedTitle {
    @RealObject lateinit var real: TitlePlayback
    @Implementation fun open(media: Player, url: String, subtitles: List<ExternalSubtitle>) =
        open(real, media, url, subtitles)
}

/** Opens with the title's own play intent. */
@Implements(TitlePlayback::class)
class SilentTitle {
    @RealObject lateinit var real: TitlePlayback
    @Implementation fun open(media: Player, url: String, subtitles: List<ExternalSubtitle>) {
        open(real, media, url, subtitles)
        media.playWhenReady = real.playWhenReady
    }
}

/**
 * Opens a title paused the first time, and with its own play intent after that.
 * The simulated audio track counts written silence as played, so in a playing title
 * the first frame the main looper draws can move the position to the end.
 */
@Implements(TitlePlayback::class)
class InitiallyPausedTitle {
    @RealObject lateinit var real: TitlePlayback
    @Implementation fun open(media: Player, url: String, subtitles: List<ExternalSubtitle>) {
        val first = openedPlayback !== real
        open(real, media, url, subtitles)
        media.playWhenReady = real.playWhenReady && !first
    }
}

/** Drive the activity's Media3 listener without waiting for a decoder or a wall clock. */
@Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
class PlayerEvents {
    companion object {
        lateinit var listener: Player.Listener
        /** What the player says it holds, in place of what the simulated source gave it. */
        var held: Held? = null
        /** Where it says the film is, in place of the simulated sound's clock, which may run a playing film to its end. */
        var at: Long? = null
        /** How many frames it says the screen got, of a file whose format gives no frame rate. */
        var drawn: Int? = null
        /** The seeks of every player, while a test keeps them. No listener hears of them: this shadow keeps the last one
         * added, and calls none. */
        var seeks: MutableList<Pair<ExoPlayer, Long>>? = null
        /** By URL ([url]), the tracks a file has, in place of the ones of the simulated source. */
        var tracks: Map<String, androidx.media3.common.Tracks> = emptyMap()
    }
    class Held(val aheadMs: Long, val loading: Boolean = true, val state: Int = Player.STATE_READY)
    @RealObject lateinit var real: ExoPlayer
    @Implementation fun addListener(value: Player.Listener) { listener = value }
    @Implementation fun seekTo(item: Int, positionMs: Long, command: Int, repeats: Boolean) {
        seeks?.add(real to positionMs)
        org.robolectric.shadow.api.Shadow.directlyOn<Any?>(real, "androidx.media3.exoplayer.ExoPlayerImpl", "seekTo",
            ClassParameter.from(Int::class.javaPrimitiveType!!, item), ClassParameter.from(Long::class.javaPrimitiveType!!, positionMs),
            ClassParameter.from(Int::class.javaPrimitiveType!!, command), ClassParameter.from(Boolean::class.javaPrimitiveType!!, repeats))
    }
    @Implementation fun getTotalBufferedDuration(): Long = held?.aheadMs ?: itself("getTotalBufferedDuration")
    @Implementation fun getBufferedPosition(): Long =
        held?.let { real.currentPosition + it.aheadMs } ?: itself("getBufferedPosition")
    @Implementation fun isLoading(): Boolean = held?.loading ?: itself("isLoading")
    @Implementation fun getCurrentPosition(): Long = at ?: itself("getCurrentPosition")
    @Implementation fun getVideoFormat(): androidx.media3.common.Format? =
        drawn?.let { androidx.media3.common.Format.Builder().build() } ?: itself("getVideoFormat")
    @Implementation fun getVideoDecoderCounters(): androidx.media3.exoplayer.DecoderCounters? =
        drawn?.let { androidx.media3.exoplayer.DecoderCounters().apply { renderedOutputBufferCount = it } } ?: itself("getVideoDecoderCounters")
    @Implementation fun getPlaybackState(): Int = held?.state ?: itself("getPlaybackState")
    @Implementation fun getCurrentTracks(): androidx.media3.common.Tracks {
        val file = if (tracks.isEmpty()) null else real.url
        return tracks[file] ?: itself("getCurrentTracks")
    }
    private fun <T> itself(method: String): T =
        org.robolectric.shadow.api.Shadow.directlyOn(real, "androidx.media3.exoplayer.ExoPlayerImpl", method)
}

/** Reports the end when told to: the simulated audio decides when a playing title reaches its own. */
@Implements(className = "androidx.media3.exoplayer.ExoPlayerImpl", isInAndroidSdk = false)
class PlayerEnd {
    companion object { var ended = false }
    @RealObject lateinit var real: ExoPlayer
    @Implementation fun getPlaybackState(): Int = if (ended) Player.STATE_ENDED else
        org.robolectric.shadow.api.Shadow.directlyOn(real, "androidx.media3.exoplayer.ExoPlayerImpl", "getPlaybackState")
}

/** The source URL the player opened. */
val Player.url get() = currentMediaItem?.localConfiguration?.tag as String?

/** Let the real player reach the state its source allows. */
fun Player.settle() {
    val media = this as ExoPlayer
    repeat(6) {
        val done = java.util.concurrent.CountDownLatch(1)
        android.os.Handler(media.playbackLooper).post { done.countDown() }
        org.junit.Assert.assertTrue(done.await(5, java.util.concurrent.TimeUnit.SECONDS))
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
    }
}

/** Pause the settled player and tell the activity's listener, as Media3 would. */
fun Player.Listener.pause(player: Player) {
    player.settle()
    player.pause()
    onEvents(player, Player.Events(androidx.media3.common.FlagSet.Builder().add(Player.EVENT_PLAY_WHEN_READY_CHANGED).build()))
}
