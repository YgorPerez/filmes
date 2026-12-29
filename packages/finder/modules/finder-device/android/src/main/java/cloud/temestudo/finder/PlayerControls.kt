package cloud.temestudo.finder

import cloud.temestudo.finder.device.R
import cloud.temestudo.finder.device.BuildConfig

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Outline
import android.graphics.Rect
import android.text.TextUtils
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.TextView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Our own player controls (#1941), the same on phone and TV, over the title's Media3 view
 * (which shows no controls of its own). The web player (#1972) mirrors the same three bands:
 *
 * - top, over a gradient: Voltar and the ⓘ of Detalhes;
 * - centre, on the phone: −10 s, play or pause, +10 s;
 * - bottom, over a gradient: the seek bar between the elapsed and the remaining time, and under
 *   it one row of [actions] (#2053): at the left the transport on TV, or mute and the level on the
 *   phone (#3649), then the title, then the icons that open the one [panel], Opções among them.
 *
 * Everything fades after 5 s without input and comes back on a touch or a key. Paused, 5 s after
 * the last input, the pause screen shows (#2050, #2057): what is on, as the web's, over a gradient
 * from the left that keeps the frame in sight. The ⓘ opens Detalhes ([onDetails]). On TV the bands
 * keep inside the overscan safe area.
 *
 * On TV the left and right arrows move the title on the bar ([move]), also with the controls away (#3554).
 * On the phone two taps at a side do ([SideTaps]), and a drag on the bar when she lets go ([TitleBar]).
 */
internal class PlayerControls(context: Context, private val television: Boolean) : FrameLayout(context) {
    var onSeek: (Int) -> Unit = {}
    /** Where the arrows or the taps at a side leave the title, once they stop. */
    var onJump: (Int) -> Unit = { onSeek(it) }
    var onBack: () -> Unit = {}
    /** Called when the controls hide or show, so the phone can hide the system bars again. */
    var onShown: (Boolean) -> Unit = {}
    /** The ⓘ of the top bar: Detalhes. */
    var onDetails: () -> Unit = {}
    /** Called when the panel opens or closes. */
    var onPanel: (Boolean) -> Unit = {}
    /** Takes the focus while play is not on the screen: the loading screen's. */
    var onUnfocused: () -> Unit = {}
    /**
     * The title is on its way (#3466): the ⓘ and the buttons that open the panel show over the loading
     * screen, where they stay once the title plays; the seek bar and play wait for it.
     */
    var opening = false
        set(value) {
            if (field == value) return
            field = value
            bands()
        }
    /** Saved frames around a point of the title. The phone requests only the centre. */
    var thumbnails: (Long, Int) -> List<Bitmap?> = { _, _ -> emptyList() }
    /** The frame and its time come and go over the bar, where the subtitle is. */
    var onPreview: (Boolean) -> Unit = {}

    /** The pause screen's gradient, as the web's `[data-pause-screen]`: dark at the left, clear at the right. */
    private val dim = View(context).apply {
        val canvas = token(R.color.finder_canvas)
        background = android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.LEFT_RIGHT,
            intArrayOf(canvas.seenThrough(.9f), canvas.seenThrough(.6f), canvas.seenThrough(0f)))
        visibility = GONE
    }
    /** A light tint over the frame while the controls show, so the white icons read on a bright scene. */
    private val chrome = FrameLayout(context).apply { setBackgroundColor(token(R.color.finder_canvas).seenThrough(.22f)) }
    private val top = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        background = shade(false)
    }
    /** What is on, in the middle of the bottom row: the title and the episode. */
    private val heading = text(R.dimen.finder_text_title_s, R.color.finder_fg, "archivo-strong").apply {
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        gravity = if (television) Gravity.CENTER else Gravity.START or Gravity.CENTER_VERTICAL
        setPadding(dp(12), 0, dp(12), 0)
    }

    /** Detalhes: the top bar's button that needs a title on screen. */
    private val topActions = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }

    /** The pause screen: what is on, over the dimmed frame. */
    private val pauseInfo = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        visibility = GONE
    }
    private val pauseOverline = text(R.dimen.finder_text_overline, R.color.finder_fg2, "archivo-strong").apply {
        text = "Você está assistindo"
        isAllCaps = true
        letterSpacing = .08f
    }
    private val pauseTitle = text(R.dimen.finder_text_display_wide, R.color.finder_fg, "archivo-title").apply {
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
    }
    private val pauseEpisode = text(R.dimen.finder_text_title_m, R.color.finder_brand_ink, "archivo-strong")
    private val pauseFacts = text(R.dimen.finder_text_body_m, R.color.finder_fg2, "archivo-regular")
    private val pauseSeal = text(R.dimen.finder_text_body_m, R.color.finder_fg, "archivo-title").apply { sealStyle() }
    private val pauseGenres = text(R.dimen.finder_text_body_m, R.color.finder_fg2, "archivo-regular")
    private val pauseScore = text(R.dimen.finder_text_body_m, R.color.finder_fg, "archivo-regular")
    private val pauseSynopsis = text(R.dimen.finder_text_body_m, R.color.finder_fg2, "archivo-regular").apply {
        maxLines = 3
        ellipsize = TextUtils.TruncateAt.END
    }
    /** Her strongest Evidência for the film (#2052), under the synopsis. */
    private val pauseEvidence = text(R.dimen.finder_text_body_m, R.color.finder_fg, "archivo-regular").apply {
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
    }
    private val pauseDirectors = text(R.dimen.finder_text_body_m, R.color.finder_fg2, "archivo-regular")
    private val pauseCast = text(R.dimen.finder_text_body_m, R.color.finder_fg2, "archivo-regular")

    private val transport = Row(context).apply { gravity = Gravity.CENTER }
    private val bottom = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        background = shade(true)
    }
    private val elapsed = clockText()
    private val remaining = clockText()
    private val bar: TitleBar = TitleBar(context, { at, from ->
        show()
        preview(at, from)
    }) { to ->
        hidePreview.run()
        if (to != null) onSeek(to)
    }
    /** The bar's first line: the seek bar between its times. */
    private val seekRow = LinearLayout(context)
    private val radius = if (television) 2 else 0
    private val previewFrames = (-radius..radius).map { offset ->
        ImageView(context).apply {
            if (offset == 0) tag = "seek-thumbnail"
            scaleType = ImageView.ScaleType.CENTER_CROP
            setBackgroundColor(token(R.color.finder_canvas))
            outlineProvider = object : ViewOutlineProvider() {
                override fun getOutline(view: View, outline: Outline) =
                    outline.setRoundRect(0, 0, view.width, view.height, dp(6).toFloat())
            }
            clipToOutline = true
            visibility = INVISIBLE
        }
    }
    private val strip = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        previewFrames.forEachIndexed { index, image ->
            val width = when {
                !television -> 160
                index == radius -> 224
                else -> 128
            }
            addView(image, LinearLayout.LayoutParams(dp(width), dp(width * 9 / 16)).apply {
                if (index > 0) leftMargin = dp(6)
            })
        }
    }
    private val previewTime = clockText()
    /** Empty slots keep the landing frame over its time, even at either end of the title. */
    private val preview = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_HORIZONTAL
        visibility = GONE
        addView(strip, LinearLayout.LayoutParams(-2, -2))
        addView(previewTime, LinearLayout.LayoutParams(-2, -2).apply { topMargin = dp(4) })
    }
    /** The phone's volume in percent, from each change of it until a second later (#3943). [level] says it to TalkBack. */
    private val percent = clockText().apply {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        visibility = GONE
    }
    private val hidePercent = Runnable(::restPercent)
    /** The volume shown last, and its level. */
    private var told: Pair<TitleVolume, Int>? = null
    /** The centre row steps aside while the preview shows, which would cover it on a TV. */
    private val hidePreview = Runnable {
        preview.visibility = GONE
        bar.mark = null
        transport.alpha = 1f
        onPreview(false)
    }
    /**
     * The bottom row, as the web's (#2043): on TV −10 s, play and +10 s at the left; the title in
     * the middle; then Volume, Qualidade, Voz, Legenda, Episódios, Próximo episódio and Opções at the right ([PlayerOptions.bar]). On the
     * phone, as on a touch screen on the web, the transport stays in the middle of the picture.
     */
    val actions: LinearLayout = Row(context, fits = true).apply { gravity = Gravity.CENTER_VERTICAL }
    /** Mute and the level on the phone (#3649), and the film's volume they move. */
    private var volume: () -> TitleVolume? = { null }
    private val mute = Button(context)
    private var quality: Button? = null
    private var voice: Button? = null
    private val presets = Row(context).apply { visibility = GONE }

    fun showPresets(choices: List<PanelChoice>, others: () -> Unit) {
        val buttons = if (choices.isEmpty()) emptyList() else choices + PanelChoice("Outros", choices.none { it.selected }, pick = others)
        if (presets.hasFocus() && buttons.isEmpty()) focusToggle()
        while (presets.childCount > buttons.size) presets.removeViewAt(presets.childCount - 1)
        buttons.forEachIndexed { i, choice ->
            val button = presets.getChildAt(i) as? Button ?: Button(context).also { presets.addView(it) }
            button.apply {
                cinemaStyle()
                setSingleLine(false)
                maxLines = 2
                textToken(R.dimen.finder_text_control_s)
                layoutParams = LinearLayout.LayoutParams(0, dp(48), if (i == buttons.lastIndex) .6f else 1f).apply { marginStart = dp(6) }
                text = if (choice.selected) "✓  ${choice.label}" else choice.label
                isSelected = choice.selected
                contentDescription = choice.label
                setOnClickListener { if (prepared) choice.pick() }
            }
        }
        presets.visibility = if (prepared && buttons.isNotEmpty()) VISIBLE else GONE
    }

    private val level = LevelBar(context, { to -> volume()?.move(to); show() }, ::explainVolume)
    /** Why they do nothing while the sound goes undecoded, over the seek bar until the controls hide. */
    private val volumeNote = text(R.dimen.finder_text_body_m, R.color.finder_fg, "archivo-regular").apply {
        text = TitleVolume.UNDECODED
        setPadding(dp(14), dp(10), dp(14), dp(10))
        background = pill(token(R.color.finder_raised), dp(12))
        accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
        visibility = GONE
        setOnClickListener { visibility = GONE }
    }
    /** What is said of a pick over the film (#3915), with the controls away too. */
    private val pickNotice = PickNotice(context)
    /** Which way the taps at a side take the title, and how far, over that side. */
    private val jump = text(R.dimen.finder_text_control_m, R.color.finder_fg, "archivo-strong").apply {
        gravity = Gravity.CENTER
        fontFeatureSettings = "tnum"
        compoundDrawablePadding = dp(2)
        setPadding(dp(8), dp(14), dp(8), 0)
        background = android.graphics.drawable.GradientDrawable().apply {
            shape = android.graphics.drawable.GradientDrawable.OVAL
            setColor(token(R.color.finder_canvas).seenThrough(.6f))
        }
        visibility = GONE
    }
    private val hideJump = Runnable { jump.visibility = GONE }
    /** Where the title was before the taps. */
    private var jumpFrom = 0
    private val taps = SideTaps(this, ::sideAt, ::onControl, { performClick() }, ::jumpTo, ::settle)
    lateinit var toggle: Button
        private set
    /** −10 s, play and +10 s, which on TV stand in [actions]. */
    private var moves = emptyList<View>()
    val panel = PlayerPanel(context, television) {
        onPanel(false)
        show()
        opener?.takeIf { it.isShown }?.requestFocus() ?: focusToggle()
        opener = null
    }
    /** The control that opened the panel, which takes the focus back when it closes. */
    private var opener: View? = null
    private var playing = false
    private var prepared = false
    /** When she hides the controls herself, leave the paused frame clear for a moment. */
    private var rested = false
    private val rest = Runnable {
        rested = true
        bands()
    }
    var floating = false
        private set
    /** "Relatar problema" is open: the pause screen would cover the picture she may send. */
    var reporting = false
        set(value) {
            field = value
            bands()
        }

    // The TV keeps its bands inside the 5% overscan margin.
    private val side = if (television) dp(48) else dp(20)
    private val edge = if (television) dp(27) else dp(10)
    private var camera = Insets.NONE

    /**
     * Where an open [panel] leaves the film on a screen [width] by [height], whole and clear of the camera (#3648):
     * beside it, or over it on a phone that is upright. With no panel, the whole screen.
     */
    fun filmRoom(width: Int, height: Int): Rect = when {
        !panel.isOpen -> Rect(0, 0, width, height)
        upright(width, height) -> Rect(camera.left, camera.top, width - camera.right, height - sheetHeight(width, height))
        else -> Rect(camera.left, camera.top, width - sideWidth(width), height - camera.bottom)
    }

    private fun upright(width: Int, height: Int) = !television && height > width

    /** The side panel's rows clear the camera, and its background goes under it. */
    private fun sideWidth(width: Int) =
        dp(panelWidthDp((width / resources.displayMetrics.density).toInt(), television)) + camera.right

    /** Under a film of 16:9, or under as much as the controls need to stand clear of play. */
    private fun sheetHeight(width: Int, height: Int) =
        height - minOf(maxOf(width * 9 / 16, dp(CONTROLS_DP)) + camera.top, height / 2)

    /**
     * The panel where [filmRoom] ends, and the controls in what it leaves, play in the middle of the film. Only what
     * she reads and touches clears the camera: the bands' gradients reach the edges (#3184).
     */
    private fun arrange(width: Int, height: Int) {
        val upright = upright(width, height)
        val beside = panel.isOpen && !upright
        val room = filmRoom(width, height)
        (panel.layoutParams as LayoutParams).apply {
            this.width = if (upright) -1 else sideWidth(width)
            this.height = if (upright) sheetHeight(width, height) else -1
            gravity = if (upright) Gravity.BOTTOM else Gravity.END
        }
        panel.setPadding(if (upright) camera.left else 0, 0, camera.right, camera.bottom)
        level.wanted = !upright && !beside
        val end = if (beside) room.right else width
        (chrome.layoutParams as LayoutParams).setMargins(0, 0, width - end, height - room.bottom)
        // Over the film, under the top bar.
        (pickNotice.layoutParams as LayoutParams).setMargins(camera.left + dp(20), camera.top + edge + dp(56),
            width - room.right + dp(20), 0)
        // Beside the panel there is no edge of the screen to keep off.
        val right = if (beside) dp(20) else side + camera.right
        top.setPadding(side - dp(6) + camera.left, edge + camera.top, right, dp(44))
        bottom.setPadding(side + camera.left, dp(56), right, edge)
        // Centred between its margins: its parent moves it by the whole of each.
        pickNotice.translationX = (pickNotice.layoutParams as LayoutParams).run { rightMargin - leftMargin } / 2f
        transport.translationX = room.exactCenterX() - end / 2f
        transport.translationY = room.exactCenterY() - room.bottom / 2f
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        arrange(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    init {
        isClickable = true
        isFocusable = false
        setOnClickListener {
            when {
                panel.isOpen -> panel.close()
                shown -> hide()
                else -> show()
            }
        }
        addView(dim, LayoutParams(-1, -1))
        addView(chrome, LayoutParams(-1, -1))
        top.addView(Button(context).apply {
            iconStyle(R.drawable.player_back, dp(48), "Voltar")
            setOnClickListener { onBack() }
        })
        top.addView(topActions.apply {
            addView(Button(context).apply {
                iconStyle(R.drawable.player_details, dp(48), "Detalhes")
                setOnClickListener { onDetails() }
            })
        }, LinearLayout.LayoutParams(0, -2, 1f))
        chrome.addView(top, LayoutParams(-1, -2, Gravity.TOP))

        chrome.addView(transport, LayoutParams(-2, -2, Gravity.CENTER))

        pauseInfo.setPadding(side, 0, side, 0)
        pauseInfo.addView(pauseOverline)
        pauseInfo.addView(pauseTitle, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
        pauseInfo.addView(pauseEpisode, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4) })
        pauseInfo.addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(pauseFacts)
            addView(pauseSeal, LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(8) })
        }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
        for (line in listOf(pauseGenres, pauseScore, pauseSynopsis, pauseEvidence, pauseDirectors, pauseCast))
            pauseInfo.addView(line, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4) })
        addView(pauseInfo, LayoutParams(minOf(dp(640), (resources.displayMetrics.widthPixels * .62f).toInt()), -2,
            Gravity.START or Gravity.CENTER_VERTICAL))

        bar.apply {
            contentDescription = "Posição de reprodução"
            setPadding(dp(10), 0, dp(10), 0)
            trackStyle()
            if (television) setOnKeyListener { _, code, event -> barKey(code, event) }
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onStartTrackingTouch(bar: SeekBar) = Unit
                override fun onStopTrackingTouch(bar: SeekBar) = Unit
                // A key on the phone, or the screen reader.
                override fun onProgressChanged(bar: SeekBar, value: Int, user: Boolean) {
                    if (user) {
                        onSeek(value)
                        show()
                        preview(value)
                    }
                }
            })
        }
        bottom.addView(volumeNote, LinearLayout.LayoutParams(-2, -2).apply { bottomMargin = dp(4) })
        bottom.addView(seekRow.apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(elapsed)
            addView(bar, LinearLayout.LayoutParams(0, dp(40), 1f))
            addView(remaining)
        })
        if (television) bottom.addView(presets, LinearLayout.LayoutParams(-1, -2))
        actions.addView(heading, LinearLayout.LayoutParams(0, -2, 1f))
        bottom.addView(actions, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(4) })
        chrome.addView(bottom, LayoutParams(-1, -2, Gravity.BOTTOM))
        chrome.addView(preview, LayoutParams(-2, -2, Gravity.TOP or Gravity.START))
        chrome.addView(percent, LayoutParams(-2, -2, Gravity.TOP or Gravity.START))
        addView(jump, LayoutParams(dp(96), dp(96), Gravity.CENTER))
        addView(pickNotice, LayoutParams(-2, -2, Gravity.TOP or Gravity.CENTER_HORIZONTAL))
        addView(panel, LayoutParams(-1, -1))
        if (!television) ViewCompat.setOnApplyWindowInsetsListener(this) { _, insets ->
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            camera = cut
            requestLayout()
            pauseInfo.translationX = cut.left.toFloat()
            insets
        }
        reset()
    }

    /** The look of a slider of the controls, which keeps them up while it has the focus. */
    private fun SeekBar.trackStyle() {
        val accent = token(R.color.finder_brand)
        val fg = token(R.color.finder_fg)
        progressTintList = ColorStateList.valueOf(accent)
        progressBackgroundTintList = ColorStateList.valueOf(fg.seenThrough(.32f))
        secondaryProgressTintList = ColorStateList.valueOf(fg.seenThrough(.5f))
        thumb = android.graphics.drawable.GradientDrawable().apply {
            cornerRadius = dp(10).toFloat()
            setColor(fg)
            setSize(dp(14), dp(14))
        }
        thumbTintList = ColorStateList.valueOf(accent)
        setOnFocusChangeListener { _, focused ->
            progressTintList = ColorStateList.valueOf(if (focused) fg else accent)
            thumbTintList = ColorStateList.valueOf(if (focused) fg else accent)
            if (focused) show()
        }
    }

    private fun text(size: Int, color: Int, font: String) = TextView(context).apply {
        typeface = cinemaFont(font)
        textToken(size)
        setTextColor(token(color))
    }

    private fun clockText() = text(R.dimen.finder_text_control_s, R.color.finder_fg, "archivo-strong").apply {
        fontFeatureSettings = "tnum"
        minWidth = dp(44)
        gravity = Gravity.CENTER
    }

    /** −10 s, the play toggle, +10 s: at the left of the bottom row on TV, in the middle of the picture on the phone. */
    fun attachTransport(back: Button, toggle: Button, forward: Button) {
        this.toggle = toggle
        toggle.tag = "toggle"
        moves = listOf(back, toggle, forward)
        if (television) {
            listOf(back to R.drawable.player_replay, toggle to R.drawable.player_play, forward to R.drawable.player_forward)
                .forEachIndexed { index, (button, icon) ->
                    button.iconStyle(icon, dp(48), "", if (button === toggle) null else "10", disc = dp(48))
                    actions.addView(button, index)
                }
            back.contentDescription = "Voltar 10 segundos"
            forward.contentDescription = "Avançar 10 segundos"
        } else {
            back.iconStyle(R.drawable.player_replay, dp(60), "Voltar 10 segundos", "10", disc = dp(48))
            forward.iconStyle(R.drawable.player_forward, dp(60), "Avançar 10 segundos", "10", disc = dp(48))
            toggle.iconStyle(R.drawable.player_play, dp(84), "Reproduzir", disc = dp(PLAY_DISC_DP))
            (toggle.layoutParams as LinearLayout.LayoutParams).apply { marginStart = dp(36); marginEnd = dp(36) }
            transport.addView(back)
            transport.addView(toggle)
            transport.addView(forward)
        }
        displayAction(false)
    }

    /** Mute and the level at the left of the phone's bottom row, for the volume of the title on screen. */
    fun attachVolume(of: () -> TitleVolume?) {
        volume = of
        mute.iconStyle(R.drawable.player_volume, dp(48), TitleVolume.LABEL)
        mute.setOnClickListener {
            val now = volume() ?: return@setOnClickListener
            if (now.undecoded) explainVolume() else now.toggleMute()
            show()
        }
        level.trackStyle()
        level.setPadding(dp(12), 0, dp(12), 0)
        actions.addView(mute, 0)
        actions.addView(level, 1, LinearLayout.LayoutParams(0, dp(48)))
        showVolume()
    }

    /** The volume changed, or is another title's. */
    fun showVolume() {
        val now = volume() ?: return
        mute.volumeIcon(now.silent)
        level.show(now)
        for (view in listOf(mute, level)) view.alpha = if (now.undecoded) .4f else 1f
        if (!now.undecoded) volumeNote.visibility = GONE
        val moved = told?.let { (volume, level) -> volume === now && level != now.level } == true
        told = now to now.level
        if (moved && level.isShown) showPercent(now.level)
    }

    /** Over the seek bar, where her finger on the level does not cover it. */
    private fun showPercent(now: Int) {
        percent.text = "$now%"
        percent.visibility = VISIBLE
        overBar(percent, level, level.progress)
        removeCallbacks(hidePercent)
        postDelayed(hidePercent, PERCENT_MS)
    }

    /** It stays while her finger is on the level. */
    private fun restPercent() {
        if (level.isPressed) postDelayed(hidePercent, PERCENT_MS)
        else percent.visibility = GONE
    }

    private fun explainVolume() {
        volumeNote.visibility = VISIBLE
        show()
    }

    /** A button at the right of the bottom row: its [icon], named [label] for TalkBack. */
    fun action(label: String, icon: Int, click: () -> Unit) = Button(context).apply {
        iconStyle(icon, dp(48), label)
        setOnClickListener { click() }
        actions.addView(this)
        if (label == VOICE) voice = this
    }

    /** The button that says the quality playing now, or the one asked for ([showQuality]), and opens Qualidade (#3653). */
    fun attachQuality(click: () -> Unit) {
        quality = Button(context).apply {
            wordStyle(dp(48))
            setOnClickListener { click() }
            actions.addView(this)
        }
    }

    /** [changing]: its file is still on its way. */
    fun showQuality(now: String, changing: Boolean = false) {
        val button = quality ?: return
        if (button.text.toString() != now) button.text = now
        button.changing(PlayerOptions.QUALITY + ": " + now, changing)
    }

    /** The voice asked for, while its file is on its way; none otherwise. */
    fun showVoice(asked: String?) = voice?.changing(listOfNotNull(VOICE, asked).joinToString(": "), asked != null)

    private fun Button.changing(label: String, on: Boolean) {
        val said = if (on) "$label, mudando" else label
        if (contentDescription?.toString() != said) contentDescription = said
        if (on != (foreground is ChangingMark)) foreground = if (on) ChangingMark(context) else null
    }

    /** What the player says of a pick over the film (#3915), null when there is nothing more to say. */
    fun tellPick(notice: String?, stays: Boolean = false) = pickNotice.say(notice, stays)
    /** The words of a pick keep the screen on, or let it go, until they change (#4669). */
    fun holdScreen(on: Boolean) {
        pickNotice.keepScreenOn = on && telling
    }
    /** A pick has its words over the film. */
    val telling get() = pickNotice.text.isNotEmpty()

    /** What is on: the bar's title, and the pause screen as the web's `PauseScreen`. */
    fun describe(film: FilmFacts, episode: String?) {
        heading.text = listOfNotNull(film.title, episode?.takeIf { it.isNotBlank() }).joinToString(" · ")
        pauseTitle.text = film.title
        fun TextView.put(value: CharSequence?) {
            text = value ?: ""
            visibility = if (value.isNullOrBlank()) GONE else VISIBLE
        }
        pauseEpisode.put(episode)
        pauseFacts.put(film.facts)
        pauseSeal.put(film.ageRating)
        pauseSeal.contentDescription = film.ageRating?.let(::ageRatingLabel)
        pauseGenres.put(film.genres.joinToString(", ").ifBlank { null })
        pauseScore.put(film.score?.let { score ->
            val line = android.text.SpannableString(score.line)
            val at = line.indexOf(": ") + 2
            line.setSpan(android.text.style.StyleSpan(android.graphics.Typeface.BOLD), at, line.length, 0)
            // A Nota prevista in the mark's ink (#2052).
            if (score.predicted) line.setSpan(android.text.style.ForegroundColorSpan(token(R.color.finder_mark_ink)), at, line.length, 0)
            line
        })
        pauseSynopsis.put(film.synopsis)
        pauseEvidence.put(film.evidence)
        pauseDirectors.put(film.directors.takeIf { it.isNotEmpty() }?.let { "Direção: " + it.joinToString(", ") })
        pauseCast.put(film.cast.takeIf { it.isNotEmpty() }?.let { "Elenco: " + it.take(3).joinToString(", ") })
    }

    private fun displayAction(playing: Boolean) {
        val label = if (playing) "Pausar" else "Reproduzir"
        if (toggle.contentDescription == label) return
        toggle.contentDescription = label
        toggle.setIcon(if (playing) R.drawable.player_pause else R.drawable.player_play)
    }

    fun reset() {
        elapsed.text = ""
        remaining.text = ""
        bar.isEnabled = false
        bar.progress = 0
        bar.secondaryProgress = 0
        prepared = false
        if (::toggle.isInitialized) update(0, 0, false, false)
        else bands()
    }

    /** The state of the title on screen; [active] is false while idle or replacing. */
    fun update(position: Int, duration: Int, playing: Boolean, active: Boolean, buffered: Int = 0) {
        val at = position.coerceAtLeast(0)
        val was = this.playing
        val appeared = active && !prepared
        this.playing = playing && active
        prepared = active
        if (!active) {
            stay()
            taps.drop()
        }
        finished = active && !playing && duration > 0 && at >= duration - END_MS
        displayAction(this.playing)
        bar.isEnabled = duration > 0 && active
        if (bar.max != duration) {
            bar.max = duration
            bar.keyProgressIncrement = STEP_MS
        }
        // The arrows' point stays on the bar until the title goes there.
        if (aim == null) {
            if (!bar.touching) bar.progress = at
            clock(at)
        }
        bar.secondaryProgress = buffered
        bands()
        if (appeared && shown) settleFocus()
        if (this.playing != was && shown) scheduleHide()
    }

    /** What play says while the picture changes, when nothing else here does (#3916). */
    fun shows(playing: Boolean) {
        if (this.playing == playing) return
        this.playing = playing
        displayAction(playing)
        bands()
        if (shown) scheduleHide()
    }

    private fun clock(at: Int) {
        elapsed.text = barClock(at)
        remaining.text = if (bar.max > 0) "−" + barClock((bar.max - at).coerceAtLeast(0)) else ""
    }

    /** Where the arrows or the taps are taking the title, until they stop and [onJump] goes there, once. */
    private var aim: Int? = null
    /** Where the title was before the arrows. */
    private var moveFrom = 0
    private val settleLater = Runnable(::settle)

    /** Whether the arrows can move the title: it is on a TV's screen, with a known length and no panel over it. */
    val movable get() = television && prepared && bar.isEnabled && !panel.isOpen && !floating
    /** The focus is on the bar, where the arrows move and OK plays or pauses. */
    val onBar get() = shown && bar.hasFocus()

    /**
     * An arrow of the remote, pressed, held or let go: 10 s for each press, and more the longer she holds it. The
     * bar, the time and the frame follow at once, and the title goes there when the presses stop.
     */
    fun move(event: KeyEvent) {
        show(onBar = true)
        removeCallbacks(settleLater)
        if (event.action == KeyEvent.ACTION_UP) {
            if (aim != null) postDelayed(settleLater, SETTLE_MS)
            return
        }
        val held = if (event.repeatCount == 0) 0 else event.eventTime - event.downTime
        val step = when {
            held < 1000 -> STEP_MS
            held < 2500 -> 2 * STEP_MS
            // A long title in seconds, and a short one not in a blink.
            else -> maxOf(3 * STEP_MS, bar.max / 100)
        }
        if (aim == null) moveFrom = bar.progress
        val at = ((aim ?: bar.progress) + if (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT) -step else step).coerceIn(0, bar.max)
        // Over, there is nothing further on, and ending twice would count twice.
        if (finished && at >= bar.max - END_MS) return stay()
        aim = at
        bar.progress = at
        clock(at)
        preview(at, moveFrom)
        // Letting go settles it. A key that never comes up does too.
        postDelayed(settleLater, LOST_KEY_MS)
    }

    /** Takes the title now to where the arrows left the bar. */
    fun settle() {
        val at = aim ?: return
        stay()
        onJump(at)
    }

    /** The side of a tap, a third of the player each, while there is a title to move. */
    private fun sideAt(x: Float) = when {
        television || floating || !bar.isEnabled -> 0
        x < width / 3f -> -1
        x >= width * 2 / 3f -> 1
        else -> 0
    }

    /** Between two buttons too, where she missed one. The bands' gradients are the picture's. */
    private fun onControl(x: Float, y: Float): Boolean {
        val at = IntArray(2)
        getLocationInWindow(at)
        val left = at[0]
        val above = at[1]
        fun View.holds(over: Int = 0, under: Int = 0): Boolean {
            getLocationInWindow(at)
            return x + left >= at[0] && x + left < at[0] + width && y + above >= at[1] + over && y + above < at[1] + height - under
        }
        return shown && (transport.holds() || top.holds(under = top.paddingBottom) || bottom.holds(over = bottom.paddingTop))
    }

    /** The controls the first tap brought up go softly, and leave the circle of the jump alone. */
    private fun fade() {
        if (!shown || fading) return
        fading = true
        chrome.animate().alpha(0f).setDuration(FADE_MS).withEndAction { hide() }
    }

    private var fading = false

    private fun endFade() {
        if (!fading) return
        fading = false
        chrome.animate().cancel()
        chrome.alpha = 1f
    }

    /** One more tap at a [side]: the bar, the time and the words follow at once, and the title goes there when they stop. */
    private fun jumpTo(side: Int) {
        val from = aim ?: bar.progress.also { jumpFrom = it }
        val at = (from + side * STEP_MS).coerceIn(0, bar.max)
        // Over, there is nothing further on, and ending twice would count twice.
        if (!finished || side < 0) {
            aim = at
            bar.progress = at
            clock(at)
        }
        jump.text = when (at) {
            0 -> "Início"
            bar.max -> "Fim"
            else -> (if (at < jumpFrom) "−" else "+") + "${kotlin.math.abs(at - jumpFrom) / 1000} s"
        }
        val icon = requireNotNull(context.getDrawable(if (side < 0) R.drawable.player_replay else R.drawable.player_forward))
        icon.setBounds(0, 0, dp(32), dp(32))
        jump.setCompoundDrawables(null, icon, null, null)
        jump.translationX = side * width / 3f
        jump.visibility = VISIBLE
        fade()
        removeCallbacks(hideJump)
        postDelayed(hideJump, 1000)
    }

    /** After each touch down in the player, wherever it was. */
    fun touched(down: MotionEvent) = taps.after(down)

    /** Forgets where the arrows or the taps were going: the title stays where it is. */
    private fun stay() {
        removeCallbacks(settleLater)
        aim = null
    }

    private fun barKey(code: Int, event: KeyEvent): Boolean = when (code) {
        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> movable.also { if (it) move(event) }
        KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                settle()
                toggle.performClick()
            }
            true
        }
        else -> false
    }

    /** At the title's end the controls stay, for play watches it again: it is over, not paused. */
    private var finished = false
    private val paused get() = prepared && !playing && !finished

    /** The transport and the seek bar need a title, the other buttons one on its way; the pause screen shows once
     * the controls fade. */
    private fun bands() {
        val ready = if (prepared) VISIBLE else INVISIBLE
        val usable = if (prepared || opening) VISIBLE else INVISIBLE
        transport.visibility = ready
        seekRow.visibility = ready
        presets.visibility = if (prepared && presets.childCount > 0) VISIBLE else GONE
        // The loading screen says the title.
        heading.visibility = ready
        moves.forEach { it.visibility = ready }
        bottom.visibility = usable
        topActions.visibility = usable
        chrome.background.alpha = if (prepared) 255 else 0
        val on = paused && rested && !reporting && !floating && !shown && pauseTitle.text.isNotBlank()
        dim.visibility = if (on) VISIBLE else GONE
        pauseInfo.visibility = if (on) VISIBLE else GONE
    }

    // Leave the video and live captions unobscured while choosing their appearance.
    fun previewCaptions(editing: Boolean) {
        chrome.alpha = if (editing) 0f else 1f
        chrome.importantForAccessibility = if (editing) IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else IMPORTANT_FOR_ACCESSIBILITY_AUTO
    }

    /**
     * What the controls leave of [picture] to the subtitle (#3184), measured on the controls and not
     * on their gradients; null while they are hidden. The picture of a wide film is shorter than the
     * screen, so each edge is taken to its own height.
     */
    fun captionRoom(picture: View): CaptionRoom? {
        if (!shown || height == 0 || picture.height == 0) return null
        val at = IntArray(2)
        fun View.windowTop() = getLocationInWindow(at).let { at[1] }
        val start = picture.windowTop()
        val tall = picture.height.toFloat()
        return CaptionRoom(
            top = (top.windowTop() + top.height - top.paddingBottom - start) / tall,
            bottom = (start + tall - seekRow.windowTop()) / tall,
            // The lines keep off the circle of play, which is smaller than what takes the touch.
            ceiling = if (television) null
                else (start + tall - toggle.windowTop() - (toggle.height + dp(PLAY_DISC_DP)) / 2 - dp(4)) / tall
        )
    }
    val shown get() = chrome.visibility == VISIBLE

    private val hideLater = Runnable { if (prepared && !panel.isOpen && !finished && !level.isPressed && !bar.touching) hide(idle = true) }

    private fun scheduleHide() {
        removeCallbacks(hideLater)
        postDelayed(hideLater, BuildConfig.CONTROLS_IDLE_MS)
    }

    /** Before the first frame only the buttons are ours: the rest of the screen is the loading screen's. */
    override fun onTouchEvent(event: MotionEvent) = when {
        panel.isOpen -> super.onTouchEvent(event)
        !prepared -> false
        else -> taps.touch(event) || super.onTouchEvent(event)
    }

    /**
     * With the panel open, a tap anywhere outside it only closes it, over a button too. The second tap at a side is
     * the pair's, over whatever control the first one brought up there (#3650).
     */
    override fun onInterceptTouchEvent(event: MotionEvent) =
        if (panel.isOpen) event.x < panel.left || event.y < panel.top
        else prepared && event.actionMasked == MotionEvent.ACTION_DOWN && taps.goesOn(event)

    /** A touch on the bar or a button keeps the controls up for another while. */
    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (shown) scheduleHide()
        return super.dispatchTouchEvent(event)
    }

    /** Shows the controls, on TV with the focus on play or, for the arrows that move the title, on the bar. */
    fun show(onBar: Boolean = false) {
        if (floating) return
        val was = shown
        endFade()
        rested = false
        removeCallbacks(rest)
        chrome.visibility = VISIBLE
        bands()
        scheduleHide()
        if (!was) {
            if (!onBar || !bar.requestFocus()) restFocus()
            onShown(true)
        }
    }

    /**
     * On TV the controls appear with the focus on play, never on Voltar, where OK would leave. An
     * open panel and a choice over the player (the next episode, the language) keep theirs.
     */
    fun restFocus() {
        if (!television || panel.isOpen) return
        val held = rootView.findFocus()
        if (held == null || findFocus() != null) focusToggle()
    }

    /** As the title starts, a button she is on, which was there before it, keeps the focus. */
    fun settleFocus() {
        val held = findFocus()
        val hers = generateSequence(held?.parent) { it.parent }.any { it === actions || it === topActions }
        if (!hers || held?.isShown != true) restFocus()
    }

    /** The remote's way from the loading screen to the ⓘ, and to Voz, Legenda and Opções. */
    fun focusTop() = opening && shown && topActions.requestFocus()
    fun focusBar() = opening && shown && actions.requestFocus()

    /**
     * Shows the frame and the time at [at] over that point of the bar; with keys, until they stop. With [from], where
     * the title was, the mark there too.
     */
    private fun preview(at: Int, from: Int? = null) {
        bar.mark = from
        val frames = thumbnails(at.toLong(), radius)
        previewFrames.forEachIndexed { index, image ->
            val frame = frames.getOrNull(index)
            image.setImageBitmap(frame)
            image.visibility = if (frame != null) VISIBLE else INVISIBLE
        }
        strip.visibility = if (frames.any { it != null }) VISIBLE else GONE
        previewTime.text = barClock(at)
        preview.visibility = VISIBLE
        transport.alpha = 0f
        onPreview(true)
        removeCallbacks(hidePreview)
        if (!bar.touching) postDelayed(hidePreview, 1200)
        overBar(preview, bar, at)
    }

    /** Puts [view] over the seek bar, above the point [at] of [slider]. */
    private fun overBar(view: View, slider: SeekBar, at: Int) {
        view.measure(MeasureSpec.UNSPECIFIED, MeasureSpec.UNSPECIFIED)
        fun place(of: View) = Rect(0, 0, of.width, of.height).also { chrome.offsetDescendantRectToMyCoords(of, it) }
        val track = slider.width - slider.paddingLeft - slider.paddingRight
        val point = place(slider).left + slider.paddingLeft + (track.toLong() * at / slider.max.coerceAtLeast(1)).toInt()
        val last = (chrome.width - camera.right - view.measuredWidth).coerceAtLeast(camera.left)
        view.translationX = (point - view.measuredWidth / 2).coerceIn(camera.left, last).toFloat()
        view.translationY = (place(bar).top - view.measuredHeight - dp(4)).toFloat()
    }

    fun hide(idle: Boolean = false) {
        if (panel.isOpen) return
        bar.drop()
        hidePreview.run()
        val was = shown
        chrome.visibility = INVISIBLE
        volumeNote.visibility = GONE
        percent.visibility = GONE
        endFade()
        rested = idle
        removeCallbacks(rest)
        if (!idle) postDelayed(rest, 2000)
        bands()
        removeCallbacks(hideLater)
        if (was) onShown(false)
    }

    fun focusToggle() {
        if (!::toggle.isInitialized) return
        if (toggle.isShown) toggle.requestFocus() else onUnfocused()
    }

    /** Opens the panel under [title] on [section]. */
    fun openPanel(title: String, content: () -> List<PanelSection>, section: String? = null) {
        beforePanel()
        panel.open(title, content, section)
    }

    /** Opens the panel as the menu of [rows], Opções, or on the list of its [row]. */
    fun openMenu(title: String, row: String? = null, rows: () -> List<MenuRow>) {
        beforePanel()
        panel.openMenu(title, row, rows)
    }

    private fun beforePanel() {
        taps.end()
        show()
        removeCallbacks(hideLater)
        if (!panel.isOpen) opener = findFocus()
        onPanel(true)
    }

    /** Back: closes the panel, then leaves Detalhes, then hides the controls on TV. False lets Back leave the player. */
    fun back(): Boolean {
        if (panel.isOpen) {
            panel.back()
            return true
        }
        if (television && shown && playing) {
            hide()
            return true
        }
        return false
    }

    /** Picture-in-picture shows only the frame. */
    fun pictureMode(active: Boolean) {
        floating = active
        pickNotice.visibility = if (active) GONE else VISIBLE
        if (active) {
            taps.end()
            hideJump.run()
            panel.close()
            hide()
        } else show()
    }

    override fun onDetachedFromWindow() {
        removeCallbacks(hideLater)
        removeCallbacks(hidePreview)
        removeCallbacks(hidePercent)
        removeCallbacks(rest)
        removeCallbacks(hideJump)
        taps.drop()
        stay()
        super.onDetachedFromWindow()
    }

    companion object {
        private const val VOICE = "Voz"
        /** One press of an arrow. */
        const val STEP_MS = 10_000
        /** How wide the circle behind play is on the phone. */
        private const val PLAY_DISC_DP = 64
        /** How tall the film's room is at least on an upright phone: play in its middle clears the bars. */
        private const val CONTROLS_DP = 288
        private const val FADE_MS = 200L
        private const val PERCENT_MS = 1000L
        /** How near the end counts as the end: the last frame may stop a moment short. */
        private const val END_MS = 500
        /** How long after the last arrow the title goes to its point: presses closer than this are one jump. */
        private const val SETTLE_MS = 500L
        /** Longer than the wait before a held key repeats. */
        private const val LOST_KEY_MS = 1000L
    }
}

/**
 * A row of the controls where left and right stay inside it: on TV, left from the first button
 * of the bottom row would otherwise reach the back arrow, and one more select would leave.
 * One that [fits] narrows its buttons together where a narrow phone has no room for all of them, and
 * gives the level of the volume what they leave.
 */
private class Row(context: Context, private val fits: Boolean = false) : LinearLayout(context) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        if (fits) fit(MeasureSpec.getSize(widthMeasureSpec))
        super.onMeasure(widthMeasureSpec, heightMeasureSpec)
    }

    private fun fit(width: Int) {
        val buttons = (0 until childCount).map(::getChildAt).filterIsInstance<Button>().filter { it.visibility != GONE }
        for (button in buttons) {
            val side = minOf(button.layoutParams.height, width / buttons.size)
            if (button.layoutParams.width == side) continue
            button.layoutParams.width = side
            button.setPadding((side - (button.compoundDrawables[0]?.bounds?.width() ?: side)) / 2, 0, 0, 0)
        }
        val level = (0 until childCount).map(::getChildAt).firstOrNull { it is LevelBar } as? LevelBar ?: return
        level.fit(width, taken = buttons.sumOf { it.layoutParams.width })
    }

    override fun focusSearch(focused: View?, direction: Int): View? {
        val next = super.focusSearch(focused, direction)
        val sideways = direction == View.FOCUS_LEFT || direction == View.FOCUS_RIGHT
        return if (sideways && focused != null && next != null && next.parent !== this) focused else next
    }
}

/** ClassInd's seal, in the room's own colours as the title cards draw it. */
internal fun TextView.sealStyle() {
    gravity = Gravity.CENTER
    minWidth = dp(26)
    setPadding(dp(4), 0, dp(4), 0)
    background = android.graphics.drawable.GradientDrawable().apply {
        cornerRadius = dp(4).toFloat()
        setColor(token(R.color.finder_raised))
        setStroke(dp(2), token(R.color.finder_fg2))
    }
}
