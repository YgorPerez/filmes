package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import com.facebook.react.bridge.BaseActivityEventListener
import org.json.JSONObject

// Usar arquivo ou link próprio on the phone (#2581, spec #2567), as the web's packages/finder/supplied-media.ts: a
// video file picked on this phone or an authorized https link plays in a Media3 player of its own. That player has no
// device token, no request to the Finder, no outcome report (#2594), no position, no subtitle lookup and no cache: the
// link and the file stay on the phone. The file's read grant is the picker's one-time grant, never made persistable,
// and the URI is held only by the intents below, so the access ends with the player.

/** Her text as a link the player may open: https only, with a host and no user or password in it. */
internal fun suppliedLink(text: String): Uri? {
    val uri = runCatching { java.net.URI(text.trim()) }.getOrNull() ?: return null
    if (!uri.scheme.equals("https", ignoreCase = true) || uri.host.isNullOrEmpty() || uri.rawUserInfo != null) return null
    return Uri.parse(uri.toString())
}

/** What a failure to open says, in the web's words: `denied`, `expired`, `unreachable`, or null for a format the
 * phone does not play. */
internal fun suppliedProblem(error: PlaybackException): String? {
    var cause: Throwable? = error
    while (cause != null) {
        if (cause is HttpDataSource.InvalidResponseCodeException) return when (cause.responseCode) {
            401, 403 -> "denied"
            404, 410 -> "expired"
            else -> "unreachable"
        }
        if (cause is HttpDataSource.HttpDataSourceException) return "unreachable"
        cause = cause.cause
    }
    return when (error.errorCode) {
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
        PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT -> "unreachable"
        else -> null
    }
}

/** The check the web's `SuppliedCheck` carries. The app reads every byte it is allowed to: no CORS here. */
internal fun suppliedCheck(kind: String, opened: Boolean, seekable: Boolean, problem: String?): JSONObject =
    JSONObject().put("kind", kind).put("opened", opened).put("readable", true).put("seekable", seekable)
        .apply { if (problem != null) put("problem", problem) }

/**
 * Opens the picker or the player from the title page and answers once: the check after the player closed, or null
 * when she closed the picker without a file or left while the media still opened. One choice at a time.
 */
internal class SuppliedLauncher : BaseActivityEventListener() {
    private var pending: ((String?) -> Unit)? = null

    /** A link already accepted by [suppliedLink], or null for a file of this phone. */
    fun open(activity: Activity, link: Uri?, done: (String?) -> Unit) = activity.runOnUiThread {
        if (pending != null || activity.isFinishing || activity.isDestroyed || activity.isTelevision())
            return@runOnUiThread done(null)
        pending = done
        if (link != null) return@runOnUiThread play(activity, link, "link")
        val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("video/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("video/*", "application/x-matroska"))
        try {
            activity.startActivityForResult(pick, PICK)
        } catch (_: RuntimeException) {
            answer(suppliedCheck("file", false, false, null).toString())
        }
    }

    private fun play(activity: Activity, media: Uri, kind: String) {
        val intent = Intent(activity, SuppliedActivity::class.java).setData(media).putExtra("kind", kind)
        if (kind == "file") intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try {
            activity.startActivityForResult(intent, PLAY)
        } catch (_: RuntimeException) {
            answer(suppliedCheck(kind, false, false, null).toString())
        }
    }

    private fun answer(check: String?) {
        val done = pending ?: return
        pending = null
        done(check)
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        when (requestCode) {
            PICK -> {
                val file = data?.data
                if (resultCode != Activity.RESULT_OK || file == null) return answer(null)
                if (file.scheme != "content") return answer(suppliedCheck("file", false, false, null).toString())
                play(activity, file, "file")
            }
            // She left before the player opened it or it failed: a cancel, with no check.
            PLAY -> answer(data?.getStringExtra("supplied"))
        }
    }

    companion object {
        const val PICK = 2581
        const val PLAY = 2582
    }
}

/** The phone's player for her own file or link: Media3 with its own controls, and nothing else of the Finder. */
open class SuppliedActivity : Activity() {
    private var player: ExoPlayer? = null
    private val kind by lazy { if (intent.getStringExtra("kind") == "link") "link" else "file" }
    /** Media3 read the media and is ready to play it. */
    internal var opened = false
        private set
    private var failed = false
    private var seekable = false
    private var problem: String? = null

    /** Bytes come straight from the link or the file: no cookie, no cache, no redirect to http. */
    internal open fun dataSource() = DefaultDataSource.Factory(this,
        DefaultHttpDataSource.Factory().setUserAgent("Finder").setAllowCrossProtocolRedirects(false))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val media = intent.data ?: return finish()
        AppCrashes.own(this, true)
        val view = PlayerView(this).apply {
            setShowBuffering(PlayerView.SHOW_BUFFERING_ALWAYS)
            setBackgroundColor(token(R.color.finder_canvas))
        }
        setContentView(view)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        val exo = ExoPlayer.Builder(this, TitleRenderers(this, null))
            .setLoadControl(VideoAhead(this))
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource()))
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .build()
        player = exo
        view.player = exo
        fun broken(error: PlaybackException) {
            failed = true
            if (!opened) problem = suppliedProblem(error)
            finish()
        }
        exo.addListener(object : Player.Listener {
            override fun onTracksChanged(tracks: Tracks) {
                noPicture(tracks)?.let(::broken)
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (state != Player.STATE_READY || failed) return
                opened = true
                seekable = exo.isCurrentMediaItemSeekable
                view.keepScreenOn = true
            }

            override fun onPlayerError(error: PlaybackException) = broken(error)
        })
        exo.setMediaItem(MediaItem.fromUri(media))
        exo.playWhenReady = true
        exo.prepare()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        tellWindowWhatViewsAsked()
    }

    override fun onStop() {
        super.onStop()
        player?.pause()
    }

    override fun finish() {
        if (opened || failed) setResult(RESULT_OK, Intent().putExtra("supplied", suppliedCheck(kind, opened, seekable, problem).toString()))
        super.finish()
    }

    override fun onDestroy() {
        player?.release()
        player = null
        AppCrashes.own(this, false)
        super.onDestroy()
    }
}
