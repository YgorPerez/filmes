package cloud.temestudo.finder

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Log
import cloud.temestudo.finder.device.BuildConfig
import com.google.android.gms.cast.tv.*
import org.json.JSONObject
import java.util.concurrent.Executors

private const val CHANNEL = "urn:x-cast:cloud.temestudo.finder"
private const val LAUNCH = "com.google.android.gms.cast.tv.action.LAUNCH"

class CastOptionsProvider : ReceiverOptionsProvider {
    override fun getOptions(context: Context): CastReceiverOptions = CastReceiverOptions.Builder(context)
        .setCastAppId(BuildConfig.CAST_ID).setCustomNamespaces(listOf(CHANNEL)).build()
}

/** Optional TV debug entry point. The launch intent never supplies media, credentials or a local profile. */
class CastLaunchActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private var cast: CastReceiverContext? = null
    private var session: MediaSessionCompat? = null
    private val idle: Runnable = Runnable { if (!receiver.playing) finish() }
    private val receiver: CastReceiver = CastReceiver(LiveSocket.http, worker, ::send, {
        main.removeCallbacks(idle)
        startActivity(it.intent(this))
    }, ::finish)
    private val events = object : CastReceiverContext.EventCallback() {
        override fun onSenderConnected(senderInfo: SenderInfo) {
            if (senderInfo.senderId == receiver.sender) receiver.hello()
        }
        override fun onSenderDisconnected(event: SenderDisconnectedEventInfo) {
            // Closing the tab leaves playback running. A new sender asks for the current state.
            if (!receiver.playing) waitForTitle()
        }
        override fun onStopApplication() = finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (intent.action != LAUNCH || !supportsCastConnect() || active != null) return finish()
        active = this
        runCatching {
            CastReceiverContext.initInstance(applicationContext)
            val context = CastReceiverContext.getInstance()
            cast = context
            context.registerEventCallback(events)
            context.setMessageReceivedListener(CHANNEL) { _, id, message ->
                if (!id.isNullOrBlank() && context.getSender(id) != null) receiver.hear(id, message)
            }
            session = MediaSessionCompat(this, "FinderCast").apply {
                setCallback(object : MediaSessionCompat.Callback() {
                    override fun onPlay() { receiver.transport("play") }
                    override fun onPause() { receiver.transport("pause") }
                    override fun onSeekTo(pos: Long) { receiver.transport("seek", pos) }
                    override fun onStop() = finish()
                })
                isActive = true
                context.mediaManager.setSessionCompatToken(sessionToken)
            }
            context.start()
            waitForTitle()
        }.onFailure {
            Log.w("FinderCast", "Start: ${it.kind()}")
            finish()
        }
    }

    private fun waitForTitle() {
        main.removeCallbacks(idle)
        main.postDelayed(idle, 300_000)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == LAUNCH) receiver.hello()
    }

    private fun send(frame: JSONObject) {
        val context = cast ?: return
        val type = frame.getString("type")
        if (type == "state" || type == "idle") {
            val state = when {
                type == "idle" -> PlaybackStateCompat.STATE_NONE
                frame.optBoolean("buffering") -> PlaybackStateCompat.STATE_BUFFERING
                frame.optBoolean("playing") -> PlaybackStateCompat.STATE_PLAYING
                else -> PlaybackStateCompat.STATE_PAUSED
            }
            session?.setMetadata(MediaMetadataCompat.Builder()
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, frame.optLong("duration")).build())
            session?.setPlaybackState(PlaybackStateCompat.Builder()
                .setActions(PlaybackStateCompat.ACTION_PLAY or PlaybackStateCompat.ACTION_PAUSE or
                    PlaybackStateCompat.ACTION_SEEK_TO or PlaybackStateCompat.ACTION_STOP)
                .setState(state, frame.optLong("position"), if (state == PlaybackStateCompat.STATE_PLAYING) 1f else 0f)
                .build())
        }
        val sender = receiver.sender ?: return
        runCatching { context.sendMessage(CHANNEL, sender, frame.toString()) }
            .onFailure { Log.w("FinderCast", "Send: ${it.kind()}") }
    }

    override fun onStop() {
        super.onStop()
        // The child player finishes itself on background. Its last checkpoint must precede the grant's end.
        if (!receiver.playing) finish()
    }

    override fun finish() {
        receiver.stop()
        super.finish()
    }

    override fun onDestroy() {
        main.removeCallbacks(idle)
        receiver.stop()
        cast?.apply {
            unregisterEventCallback(events)
            removeMessageReceivedListener(CHANNEL)
            mediaManager.setSessionCompatToken(null)
            stop()
        }
        cast = null
        session?.release()
        if (active === this) active = null
        super.onDestroy()
    }

    private companion object {
        var active: CastLaunchActivity? = null
        val worker = Executors.newSingleThreadExecutor()
    }
}
