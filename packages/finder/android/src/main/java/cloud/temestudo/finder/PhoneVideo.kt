package cloud.temestudo.finder

import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.os.Build
import android.view.Gravity
import android.view.MotionEvent
import android.widget.*
import androidx.core.content.ContextCompat
import java.util.UUID

class PhoneVideo(private val host: Activity) : VideoView(host) {
    private val transport = MediaController(host)
    private val bar = LinearLayout(host)
    private val quality = Button(host)
    private val action = host.packageName + ".toggle." + UUID.randomUUID()
    private var floating = false
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (!floating || Build.VERSION.SDK_INT < 26) return
            if (isPlaying) pause() else start()
            host.setPictureInPictureParams(params())
        }
    }

    init { setMediaController(transport) }

    fun screen(select: (Int) -> Unit) = FrameLayout(host).apply {
        setBackgroundColor(android.graphics.Color.BLACK)
        addView(this@PhoneVideo, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        addView(bar, FrameLayout.LayoutParams(-2, -2, Gravity.TOP or Gravity.END))
        quality.visibility = GONE
        quality.isAllCaps = false
        bar.addView(quality)
        quality.setOnClickListener {
            AlertDialog.Builder(host).setTitle("Qualidade")
                .setItems(choices.map { "${it}p" }.toTypedArray()) { _, i -> select(choices[i]) }.show()
        }
        if (Build.VERSION.SDK_INT >= 26 &&
            host.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
            bar.addView(Button(host).apply {
                text = "Janela flutuante"
                isAllCaps = false
                setOnClickListener {
                    transport.hide()
                    if (!runCatching { host.enterPictureInPictureMode(params()) }.getOrDefault(false))
                        Toast.makeText(host, "Janela flutuante indisponível.", Toast.LENGTH_SHORT).show()
                }
            })
        }
    }

    private val hideBar = Runnable { if (isPlaying) bar.visibility = GONE }

    private fun showBar() {
        if (floating) return
        bar.visibility = VISIBLE
        bar.removeCallbacks(hideBar)
        bar.postDelayed(hideBar, 4000)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.action == MotionEvent.ACTION_DOWN) showBar()
        return super.onTouchEvent(event)
    }

    private var choices = emptyList<Int>()
    fun qualities(options: List<Int>, resolution: Int) {
        showBar()
        choices = options
        quality.text = if (resolution > 0) "Qualidade · ${resolution}p" else "Qualidade"
        quality.visibility = if (options.any { it != resolution }) VISIBLE else GONE
    }

    fun replaceSource(url: String, position: Int = currentPosition, playing: Boolean = isPlaying) {
        stopPlayback()
        setVideoPath(url)
        if (position > 0) seekTo(position)
        if (playing) start()
    }

    fun pictureMode(active: Boolean) {
        if (floating == active) return
        floating = active
        bar.visibility = if (active) GONE else VISIBLE
        setMediaController(if (active) null else transport)
        if (active) ContextCompat.registerReceiver(host, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
        else {
            host.unregisterReceiver(receiver)
            showBar()
        }
    }

    override fun onDetachedFromWindow() {
        pictureMode(false)
        bar.removeCallbacks(hideBar)
        super.onDetachedFromWindow()
    }

    @androidx.annotation.RequiresApi(26)
    private fun params(): PictureInPictureParams {
        val icon = if (isPlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        val label = if (isPlaying) "Pausar" else "Reproduzir"
        val toggle = PendingIntent.getBroadcast(host, 0, Intent(action).setPackage(host.packageName),
            PendingIntent.FLAG_IMMUTABLE)
        return PictureInPictureParams.Builder().setActions(listOf(
            RemoteAction(Icon.createWithResource(host, icon), label, label, toggle)
        )).build()
    }
}
