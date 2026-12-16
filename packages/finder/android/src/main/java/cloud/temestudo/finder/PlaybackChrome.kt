package cloud.temestudo.finder

import android.app.AlertDialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.widget.*
import java.util.Locale
import kotlin.math.roundToInt

private val rose = 0xffff6388.toInt()
private val velvet = 0xffcd204e.toInt()
private val ink = 0xff170f14.toInt()

internal fun View.dp(value: Int) = (value * resources.displayMetrics.density).roundToInt()
internal fun View.cinemaFont(name: String) = Typeface.createFromAsset(context.assets, "fonts/$name.ttf")
internal fun shade(bottom: Boolean) = GradientDrawable(
    if (bottom) GradientDrawable.Orientation.BOTTOM_TOP else GradientDrawable.Orientation.TOP_BOTTOM,
    intArrayOf(0xf0080608.toInt(), 0xbd090709.toInt(), 0x70090709, Color.TRANSPARENT)
)

private fun pill(fill: Int, radius: Int) = GradientDrawable().apply {
    cornerRadius = radius.toFloat()
    setColor(fill)
}

private val focus = intArrayOf(android.R.attr.state_focused)
private val press = intArrayOf(android.R.attr.state_pressed)
private val normal = intArrayOf()

internal fun Button.cinemaStyle(primary: Boolean = false) {
    minWidth = 0
    minimumWidth = 0
    minHeight = 0
    minimumHeight = 0
    isAllCaps = false
    elevation = 0f
    stateListAnimator = null
    backgroundTintList = null
    background = StateListDrawable().apply {
        addState(press, pill(velvet, dp(30)))
        addState(focus, pill(Color.WHITE, dp(30)))
        addState(normal, pill(if (primary) velvet else 0x40ffffff, dp(30)))
    }
    setTextColor(ColorStateList(arrayOf(press, focus, normal), intArrayOf(-1, ink, -1)))
    typeface = cinemaFont("archivo-latin-650")
    textSize = 15f
    setSingleLine()
    setPadding(dp(15), 0, dp(15), 0)
    layoutParams = LinearLayout.LayoutParams(-2, dp(48)).apply { marginStart = dp(8) }
}

internal fun Button.skipButton(forward: Boolean) {
    cinemaStyle()
    contentDescription = if (forward) "Avançar 10 segundos" else "Voltar 10 segundos"
    text = if (forward) "+10 s" else "−10 s"
    layoutParams = LinearLayout.LayoutParams(dp(66), dp(48))
    setPadding(0, 0, 0, 0)
}

internal fun AlertDialog.cinemaDialog() = apply {
    window?.let { it.setBackgroundDrawable(pill(0xfa21181f.toInt(), it.decorView.dp(18))) }
    findViewById<TextView>(android.R.id.message)?.apply {
        typeface = cinemaFont("archivo-latin-500")
        setTextColor(Color.WHITE)
        textSize = 17f
    }
    for (which in listOf(AlertDialog.BUTTON_POSITIVE, AlertDialog.BUTTON_NEGATIVE)) {
        getButton(which)?.apply {
            isAllCaps = false
            minimumHeight = dp(48)
            typeface = cinemaFont("archivo-latin-650")
            setTextColor(if (which == AlertDialog.BUTTON_POSITIVE) rose else Color.WHITE)
        }
    }
}

internal fun AlertDialog.styleOptions() {
    cinemaDialog()
    listView.apply {
        divider = null
        setPadding(dp(8), dp(4), dp(8), dp(12))
        selector = pill(velvet, dp(12))
        setOnHierarchyChangeListener(object : android.view.ViewGroup.OnHierarchyChangeListener {
            override fun onChildViewAdded(parent: View, child: View) {
                (child as? TextView)?.apply {
                    typeface = cinemaFont("archivo-latin-650")
                    setTextColor(Color.WHITE)
                }
            }
            override fun onChildViewRemoved(parent: View, child: View) = Unit
        })
    }
}

internal class PlaybackChrome(context: Context, title: TextView, seek: (Int) -> Unit) : LinearLayout(context) {
    val tools = LinearLayout(context)
    val actions = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
    private val clock = TextView(context).apply {
        typeface = cinemaFont("archivo-latin-500")
        textSize = 17f
        setTextColor(Color.WHITE)
        setPadding(dp(16), 0, 0, 0)
        fontFeatureSettings = "tnum"
    }
    private val bar = SeekBar(context)
    private lateinit var toggle: Button

    init {
        orientation = VERTICAL
        background = shade(true)
        setPadding(dp(44), dp(80), dp(44), dp(26))
        title.apply {
            typeface = cinemaFont("archivo-condensed-latin-800")
            textSize = 31f
            setTextColor(Color.WHITE)
            maxLines = 2
            ellipsize = TextUtils.TruncateAt.END
        }
        addView(LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(title, LayoutParams(0, -2, 1f))
            addView(clock)
            addView(tools)
        })
        bar.apply {
            contentDescription = "Posição de reprodução"
            setPadding(dp(6), 0, dp(6), 0)
            progressTintList = ColorStateList.valueOf(rose)
            progressBackgroundTintList = ColorStateList.valueOf(0x70ffffff)
            thumb = pill(Color.WHITE, dp(10)).apply { setSize(dp(12), dp(12)) }
            setOnFocusChangeListener { _, focused ->
                progressTintList = ColorStateList.valueOf(if (focused) Color.WHITE else rose)
                thumbTintList = ColorStateList.valueOf(if (focused) rose else Color.WHITE)
            }
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onStartTrackingTouch(bar: SeekBar) = Unit
                override fun onStopTrackingTouch(bar: SeekBar) = Unit
                override fun onProgressChanged(bar: SeekBar, value: Int, user: Boolean) {
                    if (user) seek(value)
                }
            })
        }
        addView(bar, LayoutParams(-1, dp(48)))
        addView(actions)
        reset()
    }

    fun attachToggle(button: Button) {
        toggle = button
        button.cinemaStyle(true)
        button.tag = "toggle"
        button.layoutParams = LayoutParams(dp(56), dp(56)).apply { marginStart = dp(12); marginEnd = dp(12) }
        button.setPadding(0, 0, 0, 0)
        button.text = ""
        displayAction(false)
    }

    private fun displayAction(playing: Boolean) {
        val label = if (playing) "Pausar" else "Reproduzir"
        if (toggle.contentDescription == label) return
        toggle.contentDescription = label
        val icon = if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        toggle.setCompoundDrawablesWithIntrinsicBounds(icon, 0, 0, 0)
        toggle.compoundDrawableTintList = toggle.textColors
        val inset = (dp(56) - toggle.compoundDrawables[0].intrinsicWidth) / 2
        toggle.setPadding(inset, 0, 0, 0)
    }

    fun reset() {
        clock.text = ""
        bar.isEnabled = false
        bar.progress = 0
    }

    fun update(player: LivePlayer, active: Boolean) {
        val duration = player.duration
        val position = player.currentPosition.coerceAtLeast(0)
        displayAction(active && player.isPlaying)
        bar.isEnabled = duration > 0 && active
        if (bar.max != duration) {
            bar.max = duration
            bar.keyProgressIncrement = 10000
        }
        if (!bar.isPressed) bar.progress = position
        clock.text = if (duration > 0) time(position) + "   /   " + time(duration) else time(position)
    }

    private fun time(ms: Int): String {
        val s = ms / 1000
        return if (s < 3600) String.format(Locale.ROOT, "%d:%02d", s / 60, s % 60)
        else String.format(Locale.ROOT, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
    }
}

internal fun LinearLayout.playbackTools(audio: () -> Unit, details: () -> Unit) {
    fun action(label: String, click: () -> Unit) {
        addView(Button(context).apply {
            cinemaStyle()
            text = label
            setOnClickListener { click() }
        })
    }
    action("Áudio e legendas", audio)
    action("Detalhes", details)
}

internal fun android.app.Activity.detailsPanel(title: String, facts: String, subtitle: String?, description: String?): android.app.Dialog {
    val dialog = android.app.Dialog(this, android.R.style.Theme_Material_NoActionBar)
    val body = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(24), dp(24), dp(24), dp(32))
        fun line(value: String?, size: Float, color: Int = Color.WHITE) {
            if (value.isNullOrBlank()) return
            addView(TextView(context).apply {
                text = value
                textSize = size
                setTextColor(color)
                typeface = cinemaFont(if (size > 24) "archivo-condensed-latin-800" else "archivo-latin-500")
                setPadding(0, 0, 0, dp(14))
            })
        }
        addView(Button(context).apply {
            cinemaStyle()
            text = "Fechar"
            setOnClickListener { dialog.dismiss() }
            (layoutParams as LinearLayout.LayoutParams).apply { gravity = Gravity.END; bottomMargin = dp(20) }
        })
        line(title, 32f)
        line(subtitle, 20f, rose)
        line(facts, 16f, 0xffdfd4da.toInt())
        line(description, 17f)
    }
    dialog.setContentView(ScrollView(this).apply {
        setBackgroundColor(0xff19141b.toInt())
        addView(body)
    })
    dialog.setCanceledOnTouchOutside(true)
    dialog.show()
    dialog.window?.apply {
        setGravity(Gravity.END)
        setDimAmount(0.35f)
        setLayout(minOf(body.dp(420), (resources.displayMetrics.widthPixels * .92f).toInt()), -1)
    }
    body.getChildAt(0).requestFocus()
    return dialog
}
