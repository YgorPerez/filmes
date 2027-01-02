package cloud.temestudo.finder

import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import android.widget.*
import androidx.core.content.ContextCompat
import java.util.UUID

/**
 * The phone's stage: it holds the title's Media3 view and the floating window (picture in
 * picture). The controls over it are the same [PlayerControls] the TV uses.
 */
class PhoneVideo(
    private val host: Activity,
    private val allowed: () -> Boolean = { true }
) : FrameLayout(host) {
    internal var playback: () -> TitlePlayback? = { null }
    private val action = host.packageName + ".toggle." + UUID.randomUUID()
    private var floating = false
    /** Told when the floating window opens or closes. */
    var onFloating: (Boolean) -> Unit = {}
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (!floating || Build.VERSION.SDK_INT < 26) return
            if (!allowed()) return
            val media = view?.player ?: return
            media.requestPlay(playback(), !playingNow)
            refreshAction()
        }
    }

    /** The Media3 view of the title now on this stage. */
    var view: androidx.media3.ui.PlayerView? = null
        private set

    fun show(next: androidx.media3.ui.PlayerView) {
        view?.let { removeView(it) }
        view = next
        addView(next, 0, LayoutParams(-1, -1))
    }

    /** The view [next], already on this stage, is the title's now. The one before it stays until who took it away removes it. */
    fun turnTo(next: androidx.media3.ui.PlayerView) {
        view = next
    }

    fun clear() {
        view?.let { removeView(it) }
        view = null
    }

    /** Whether this phone offers the floating window. */
    val canFloat get() = Build.VERSION.SDK_INT >= 26 &&
        host.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    fun float() {
        if (Build.VERSION.SDK_INT < 26 || !runCatching { host.enterPictureInPictureMode(params()) }.getOrDefault(false))
            Toast.makeText(host, "Janela flutuante indisponível.", Toast.LENGTH_SHORT).show()
    }

    private val playingNow get() = view?.player?.wantsPlay(playback()) == true

    fun refreshAction() {
        if (allowed() && floating && Build.VERSION.SDK_INT >= 26) host.setPictureInPictureParams(params())
    }

    fun pictureMode(active: Boolean) {
        if (floating == active) return
        floating = active
        if (active) ContextCompat.registerReceiver(host, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
        else host.unregisterReceiver(receiver)
        onFloating(active)
    }

    override fun onDetachedFromWindow() {
        pictureMode(false)
        super.onDetachedFromWindow()
    }

    @androidx.annotation.RequiresApi(26)
    private fun params(): PictureInPictureParams {
        val icon = if (playingNow) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        val label = if (playingNow) "Pausar" else "Reproduzir"
        val toggle = PendingIntent.getBroadcast(host, 0, Intent(action).setPackage(host.packageName),
            PendingIntent.FLAG_IMMUTABLE)
        return PictureInPictureParams.Builder().setActions(listOf(
            RemoteAction(Icon.createWithResource(host, icon), label, label, toggle)
        )).build()
    }
}
