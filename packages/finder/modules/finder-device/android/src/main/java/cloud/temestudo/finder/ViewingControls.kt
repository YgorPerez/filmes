package cloud.temestudo.finder

import android.content.Context
import android.widget.Button
import org.json.JSONObject

internal class ViewingControls(private val save: (Boolean) -> Unit, private val report: () -> Unit) {
    // Keep the prepared media and its sample counter, but expose nothing while idle.
    private var completed = false
    var prepared: LivePlayer? = null
        set(value) {
            field = value
            completed = false
        }
    val player get() = prepared.takeUnless { completed }

    fun state() = player?.state() ?: JSONObject().put("type", "idle")

    fun replay() {
        if (!completed) return
        completed = false
        report()
    }

    fun titleReady(create: () -> LivePlayer): LivePlayer? {
        if (prepared != null) {
            replay()
            return null
        }
        return create().also { prepared = it }
    }

    fun complete(reportIdle: Boolean = true) {
        if (player == null) return
        save(true)
        prepared?.invalidate()
        completed = true
        if (reportIdle) report()
    }

    /** [changing] takes the press while no title is prepared, and gives whether it did. */
    fun playPauseButton(context: Context, onReplay: () -> Unit = {}, changing: () -> Boolean = { false }, enabled: () -> Boolean = { true }) = Button(context).apply {
        text = "Reproduzir / pausar"
        isAllCaps = false
        setOnClickListener {
            if (!enabled()) return@setOnClickListener
            val current = prepared ?: return@setOnClickListener run { changing() }
            if (completed) {
                onReplay()
                completed = false
                current.seekTo(0)
                current.start()
            } else if (current.isPlaying) {
                current.pause()
                save(false)
            } else current.start()
            report()
        }
    }

    fun receive(frame: JSONObject) {
        if (player?.applyCommand(frame) != true) return report()
        if (frame.optString("type") == "pause" && player?.isPlaying == false) save(false)
        report()
    }
}
