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

    fun episodeReady(create: () -> LivePlayer): LivePlayer? {
        if (prepared != null) {
            replay()
            return null
        }
        return create().also { prepared = it }
    }

    fun complete() {
        if (player == null) return
        save(true)
        prepared?.invalidate()
        completed = true
        report()
    }

    fun playPauseButton(context: Context, enabled: () -> Boolean = { true }) = Button(context).apply {
        text = "Reproduzir / pausar"
        isAllCaps = false
        setOnClickListener {
            if (!enabled()) return@setOnClickListener
            val current = prepared ?: return@setOnClickListener
            if (completed) {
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
