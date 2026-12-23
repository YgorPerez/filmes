package cloud.temestudo.finder

import android.app.Activity
import android.app.AlertDialog
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import cloud.temestudo.finder.device.R
import org.json.JSONObject

/**
 * Opções › Conectar celular (#3035): the QR over the player, with its code behind "Não consigo ler o QR". It asks for
 * a new code when one expires, and closes when its own is spent: a phone that comes back leaves it open.
 */
internal class ConnectPhone(private val activity: Activity, private val ask: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val expired = Runnable(::renew)
    private val picture = ImageView(activity).apply { contentDescription = "QR para conectar o celular" }
    private val help = text("Pedindo o código…")
    private val code = text("").apply {
        visibility = View.GONE
        typeface = cinemaFont("archivo-strong")
        textToken(R.dimen.finder_text_title_m)
        // On one line at any font scale: it shrinks to the width. Before Android 8 it wraps.
        if (Build.VERSION.SDK_INT >= 26) {
            maxLines = 1
            setAutoSizeTextTypeUniformWithConfiguration(dp(12), textSize.toInt(), 1, TypedValue.COMPLEX_UNIT_PX)
        }
    }
    private val steps = text(
        "No app do celular, abra Você › Controlar TV. No computador, abra a Casa no site e, em Ajustes técnicos › Aparelhos, " +
            "escolha Controlar TV. Digite este código.",
    ).apply { visibility = View.GONE }
    private val reveal = Button(activity).apply {
        cinemaStyle()
        text = "Não consigo ler o QR"
        // It wraps beside the QR, and grows with the font.
        setSingleLine(false)
        minHeight = dp(48)
        setPadding(dp(15), dp(8), dp(15), dp(8))
        layoutParams = LinearLayout.LayoutParams(-2, -2).apply {
            topMargin = dp(8)
            bottomMargin = dp(8)
        }
        setOnClickListener { showCode(code.visibility == View.GONE) }
    }
    private val words = LinearLayout(activity).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER_VERTICAL
        setPadding(dp(24), 0, 0, 0)
        addView(help)
        addView(reveal)
        addView(code)
        addView(steps)
    }
    /** As tall as the QR: the D-pad scrolls what does not fit. */
    private val scroll = ScrollView(activity).apply {
        isFillViewport = true
        addView(words)
    }
    private var shown: String? = null
    private val dialog: AlertDialog

    init {
        // With the code hidden the link comes last: [help] may push it down, and it stays in view.
        words.addOnLayoutChangeListener { view, _, _, _, _, _, _, _, _ ->
            if (code.visibility == View.GONE) scroll.scrollTo(0, view.height)
        }
        val size = picture.dp(280)
        val content = LinearLayout(activity).apply {
            setPadding(dp(24), dp(16), dp(24), 0)
            addView(picture, LinearLayout.LayoutParams(size, size))
            addView(scroll, LinearLayout.LayoutParams(0, -1, 1f))
        }
        dialog = AlertDialog.Builder(activity).setTitle("Conectar celular").setView(content)
            .setNegativeButton("Fechar", null)
            .setOnDismissListener { main.removeCallbacks(expired) }
            .show().cinemaDialog()
        // Once the window is up: before its first layout the ScrollView keeps the focus for itself.
        reveal.post { reveal.requestFocus() }
        ask()
    }

    private fun text(value: String) = TextView(activity).apply {
        text = value
        typeface = cinemaFont("archivo-regular")
        setTextColor(token(R.color.finder_fg))
        textToken(R.dimen.finder_text_body_l)
    }

    /** The code goes right under its link, so [help] moves below it while it shows. */
    private fun showCode(open: Boolean) {
        code.visibility = if (open) View.VISIBLE else View.GONE
        steps.visibility = code.visibility
        words.removeView(help)
        words.addView(help, if (open) -1 else 0)
        scroll.scrollTo(0, 0)
    }

    /** The server's answer to [ask], with the QR [controlInvite] drew. */
    fun show(invite: JSONObject) {
        if (!dialog.isShowing) return
        val image = Base64.decode(invite.getString("qr").substringAfter(','), Base64.DEFAULT)
        picture.setImageBitmap(BitmapFactory.decodeByteArray(image, 0, image.size))
        help.text = "Leia o QR com o celular que tem o app Finder na mesma Casa. Ele vale por poucos minutos e conecta um celular."
        shown = invite.getString("code")
        code.text = shown
        main.removeCallbacks(expired)
        main.postDelayed(expired, invite.getLong("expiresIn") * 1000)
    }

    /** Whether the code on the screen is the one someone spent. */
    fun spent(code: String) = dialog.isShowing && code == shown

    fun renew() {
        if (dialog.isShowing) ask()
    }

    fun close() = dialog.dismiss()
}
