package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.AlertDialog
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.BitmapDrawable
import android.text.InputType
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.util.concurrent.Executor
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

/** A temporary chooser belongs to the phone that sent it and never changes the shell's selection. */
internal class CastHandoff(
    private val tv: ViewingActivity,
    private val token: String,
    private val original: JSONObject,
    val frame: JSONObject,
    /** Where it asks the site. */
    private val executor: Executor = tv.worker,
) {
    val controller = frame.getString("controller")
    val person = frame.getString("chooser")
    val audience = JSONArray(original.getJSONArray("attendees").toString()).apply {
        if ((0 until length()).none { getString(it) == person }) put(person)
    }
    lateinit var profile: JSONObject
    /** The title as the server names it. */
    lateinit var entry: JSONObject
        private set
    var proof: String? = null
        private set
    private var dialog: AlertDialog? = null
    private var avatar: BitmapDrawable? = null

    private fun loadAvatar() {
        val id = profile.optJSONObject("avatar")?.optString("id") ?: return
        if (!id.matches(Regex("[a-z0-9-]+(/[a-z0-9-]+)*"))) return
        val request = Request.Builder().url("$ORIGIN/avatares/$id.png").build()
        runCatching {
            LiveSocket.http.newCall(request).execute().use { response ->
                if (response.isSuccessful) response.body?.byteStream()?.let {
                    BitmapFactory.decodeStream(it)?.let { image -> avatar = BitmapDrawable(tv.resources, image) }
                }
            }
        }
    }

    private fun initials(name: String): BitmapDrawable {
        val image = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        val canvas = Canvas(image)
        paint.color = tv.token(R.color.finder_brand)
        canvas.drawCircle(48f, 48f, 48f, paint)
        paint.color = tv.token(R.color.finder_canvas)
        paint.textAlign = Paint.Align.CENTER
        paint.textSize = 54f
        val initial = profile.optJSONObject("avatar")?.optString("initial") ?: name.take(1)
        canvas.drawText(initial, 48f, 48f - (paint.ascent() + paint.descent()) / 2, paint)
        return BitmapDrawable(tv.resources, image)
    }

    private var declined: () -> Unit = {}
    private var cancelled = false
    private val household = original.getString("household")
    private val film = frame.getString("film")

    fun cancel() {
        cancelled = true
        dialog?.dismiss()
    }

    private fun title(viewers: JSONArray, unlock: String?) = tv.requests.castTitle(token,
        JSONObject().put("household", household).put("attendees", viewers)
            .put("film", film).put("episodeId", frame.opt("episodeId")), unlock)

    /** [refused]: the PIN was not taken, and the question stays for another. */
    private fun <T> checkAccess(work: () -> T, refused: (PinRefused) -> Unit = {}, done: (T) -> Unit) {
        executor.execute {
            val answer = runCatching(work)
            tv.runOnUiThread {
                if (cancelled || tv.isFinishing || tv.isDestroyed) return@runOnUiThread
                answer.fold(done) {
                    if (it is PinRefused) return@fold refused(it)
                    Toast.makeText(tv, "Não foi possível confirmar o perfil ou liberar o título nesta Casa.", Toast.LENGTH_LONG).show()
                    cancel()
                    declined()
                }
            }
        }
    }

    /** [confirmed]: its sender said yes to replacing what is on (#4921), so only a PIN is asked for here. [asking]: the
     * question is on the TV. */
    fun ask(current: String, confirmed: Boolean, asking: () -> Unit, decline: () -> Unit, accept: () -> Unit) {
        declined = decline
        checkAccess({
            val roster = tv.requests.castRoster(token)
            check(roster.getString("household") == household)
            val people = roster.getJSONArray("profiles")
            fun find(id: String) = (0 until people.length()).map { people.getJSONObject(it) }.first { it.getString("person") == id }
            profile = find(person)
            loadAvatar()
            entry = title(original.getJSONArray("attendees"), null)
            val item = entry.optJSONObject("item")
            val label = listOfNotNull(entry.getString("title"), item?.getString("code"), item?.getString("title")).joinToString(" · ")
            if (confirmed && !profile.optBoolean("locked")) title(audience, null)
            find(current).getString("name") to label
        }) { (previous, label) ->
            if (confirmed && !profile.optBoolean("locked")) return@checkAccess accept()
            asking()
            val name = profile.getString("name")
            val pin = if (profile.optBoolean("locked")) EditText(tv).apply {
                hint = "PIN de $name"
                imeOptions = EditorInfo.IME_ACTION_DONE
                inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
            } else null
            val wrong = TextView(tv).apply {
                setTextColor(tv.token(R.color.finder_error))
                accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
                visibility = View.GONE
            }
            val question = AlertDialog.Builder(tv).setIcon(avatar ?: initials(name)).setTitle("Assistir nesta TV como $name?")
                .setMessage("$label\nPerfil atual da TV · $previous\nUsar a posição, as preferências e o histórico de $name até sair.")
                .apply {
                    if (pin != null) setView(LinearLayout(tv).apply {
                        orientation = LinearLayout.VERTICAL
                        setPadding(dp(20), 0, dp(20), 0)
                        addView(pin)
                        addView(wrong)
                    })
                }
                .setNegativeButton("Recusar") { _, _ -> cancel(); declined() }
                .setOnCancelListener { cancel(); declined() }
                .setPositiveButton("Assistir como $name", null).show().cinemaDialog()
            dialog = question
            val watch = question.getButton(AlertDialog.BUTTON_POSITIVE)
            var checking = false
            // The dialog's own listener would close it before the PIN is checked.
            watch.setOnClickListener {
                if (checking) return@setOnClickListener
                checking = true
                val digits = pin?.text?.toString()
                checkAccess({
                    proof = digits?.let { tv.requests.castPin(token, person, it) }
                    title(audience, proof)
                }, refused = {
                    checking = false
                    wrong.text = pinRefusalWords(it)
                    wrong.visibility = View.VISIBLE
                    pin?.text?.clear()
                    pin?.requestFocus()
                }) {
                    question.dismiss()
                    accept()
                }
            }
            // Enviar on the phone, or the keyboard's Enter: the next OK accepts.
            pin?.setOnEditorActionListener { _, _, _ ->
                tv.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(pin.windowToken, 0)
                watch.requestFocusFromTouch()
                true
            }
        }
    }
}
