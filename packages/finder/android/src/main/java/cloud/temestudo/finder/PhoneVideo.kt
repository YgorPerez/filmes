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
import org.json.JSONObject

class PhoneVideo(
    private val host: Activity,
    private val episode: () -> androidx.media3.ui.PlayerView? = { null },
    private val allowed: () -> Boolean = { true },
    private val changed: (PhoneVideo) -> Unit = {},
    private val save: (Boolean) -> Unit = {}
) : VideoView(host) {
    private val transport = MediaController(host)
    val title = TextView(host).apply {
        typeface = cinemaFont("archivo-condensed-latin-800")
        textToken(R.dimen.finder_text_title_m)
        setTextColor(token(R.color.finder_fg))
        maxLines = 2
        ellipsize = android.text.TextUtils.TruncateAt.END
    }
    private val bar = LinearLayout(host)
    private val settings = LinearLayout(host)
    private val quality = Button(host)
    var showTracks: () -> Unit = {}
    var showDetails: () -> Unit = {}
    private val action = host.packageName + ".toggle." + UUID.randomUUID()
    private var floating = false
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (!floating || Build.VERSION.SDK_INT < 26) return
            if (!allowed()) return
            val media = episode()?.player
            if (media != null) media.playWhenReady = !media.playWhenReady
            else if (isPlaying) pause() else start()
            refreshAction()
        }
    }

    init { setMediaController(transport) }

    fun screen(online: Boolean = true, select: (Int) -> Unit) = FrameLayout(host).apply {
        setBackgroundColor(token(R.color.finder_canvas))
        addView(this@PhoneVideo, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER))
        bar.gravity = Gravity.CENTER_VERTICAL
        bar.setPadding(dp(18), dp(12), dp(12), dp(32))
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(bar) { view, insets ->
            val safe = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.displayCutout())
            view.setPadding(dp(18) + safe.left, dp(12), dp(12) + safe.right, dp(32) + safe.bottom)
            insets
        }
        bar.background = shade(false)
        bar.orientation = LinearLayout.VERTICAL
        bar.addView(title, LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) })
        val tools = LinearLayout(host)
        bar.addView(HorizontalScrollView(host).apply {
            isHorizontalScrollBarEnabled = false
            addView(tools)
        }, LinearLayout.LayoutParams(-1, -2))
        tools.playbackTools(showTracks, showDetails)
        addView(bar, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
        quality.visibility = GONE
        quality.isAllCaps = false
        tools.addView(Button(host).apply {
            cinemaStyle()
            text = "Opções"
            isAllCaps = false
            setOnClickListener {
                val options = mutableListOf<Pair<String, () -> Unit>>()
                for (i in 0 until settings.childCount) {
                    val button = settings.getChildAt(i) as Button
                    if (button.visibility == VISIBLE) options.add(button.text.toString() to { button.performClick() })
                }
                if (options.isEmpty()) Toast.makeText(host, "Sem outras opções nesta fonte.", Toast.LENGTH_SHORT).show()
                else AlertDialog.Builder(host).setTitle("Opções de reprodução")
                    .setItems(options.map { it.first }.toTypedArray()) { _, index -> options[index].second() }.show().styleOptions()
            }
        })
        settings.visibility = GONE
        bar.addView(settings)
        settings.addView(quality)
        quality.setOnClickListener {
            AlertDialog.Builder(host).setTitle("Qualidade")
                .setItems(choices.map { "${it}p" }.toTypedArray()) { _, i -> select(choices[i]) }.show().styleOptions()
        }
        if (online && Build.VERSION.SDK_INT >= 26 &&
            host.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
            tools.addView(Button(host).apply {
                cinemaStyle()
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

    fun addSourceButton(button: Button) {
        settings.addView(button, 0)
    }

    private val playingNow get() = episode()?.player?.playWhenReady ?: isPlaying
    private val hideBar = Runnable { if (playingNow) bar.visibility = GONE }

    fun showBar() {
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

    private data class Playback(val source: JSONObject, val position: Int, val playing: Boolean)

    private var prepared: JSONObject? = null
    private var previous: Playback? = null
    private var restoringPosition: Int? = null
    private var completed = false
    private var playbackVersion = 0
    val switchTarget: Int? get() = playbackVersion.takeIf { canSwitch }

    override fun pause() {
        if (!allowed()) return
        super.pause()
        if (!isPlaying && !completed) save(false)
        changed(this)
    }

    override fun start() {
        if (!allowed()) return
        super.start()
        changed(this)
        if (completed) {
            completed = false
            playbackVersion++
        }
    }

    val resolution: Int get() = (prepared ?: previous?.source)?.optInt("resolution") ?: 0
    val canSwitch: Boolean get() = prepared != null && !completed
    val resultPosition: Int?
        get() = when {
            prepared == null -> previous?.position
            completed -> 0
            else -> restoringPosition ?: currentPosition.coerceAtLeast(0)
        }

    fun prepare(
        source: JSONObject, resume: Int, playing: Boolean = true,
        ready: (JSONObject, android.media.MediaPlayer) -> Unit = { _, _ -> },
        complete: () -> Unit = { save(true) }, restoring: () -> Unit = {}, failed: () -> Unit
    ) {
        previous = prepared?.takeUnless { completed }?.let { Playback(it, requireNotNull(resultPosition), isPlaying) }
        prepared = null
        val last = previous
        fun load(playback: Playback, fallback: Playback? = null) {
            val source = playback.source
            setOnErrorListener { _, _, _ ->
                if (!allowed()) return@setOnErrorListener true
                prepared = null
                if (fallback != null && previous != null) {
                    restoring()
                    Toast.makeText(host, "Fonte indisponível.", Toast.LENGTH_SHORT).show()
                    load(fallback)
                } else {
                    showBar()
                    failed()
                }
                true
            }
            setOnPreparedListener {
                if (!allowed()) return@setOnPreparedListener
                playbackVersion++
                prepared = source
                restoringPosition = playback.position.takeIf { it > 0 }
                it.setOnSeekCompleteListener {
                    if (!allowed() || prepared !== source) return@setOnSeekCompleteListener
                    restoringPosition = null
                    if (!isPlaying && !completed) save(false)
                }
                it.setOnInfoListener { _, what, _ ->
                    if (allowed() && what == android.media.MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) previous = null
                    false
                }
                ready(source, it)
                completed = false
                qualities(source)
                // VideoView applies its pending start after this listener returns.
                post { refreshAction() }
            }
            setOnCompletionListener {
                if (!allowed()) return@setOnCompletionListener
                restoringPosition = null
                completed = true
                showBar()
                complete()
                refreshAction()
            }
            replaceSource(source.getString("url"), playback.position, playback.playing)
        }
        load(Playback(source, last?.position ?: resume, last?.playing ?: playing), last)
    }

    fun qualities(source: JSONObject) {
        val options = source.optJSONArray("qualities")?.let { values ->
            List(values.length()) { values.getInt(it) }
        }.orEmpty()
        qualities(options, source.optInt("resolution"))
    }

    fun refreshAction() {
        if (allowed() && floating && Build.VERSION.SDK_INT >= 26) host.setPictureInPictureParams(params())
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
        episode()?.useController = !active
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
        val icon = if (playingNow) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        val label = if (playingNow) "Pausar" else "Reproduzir"
        val toggle = PendingIntent.getBroadcast(host, 0, Intent(action).setPackage(host.packageName),
            PendingIntent.FLAG_IMMUTABLE)
        return PictureInPictureParams.Builder().setActions(listOf(
            RemoteAction(Icon.createWithResource(host, icon), label, label, toggle)
        )).build()
    }
}
