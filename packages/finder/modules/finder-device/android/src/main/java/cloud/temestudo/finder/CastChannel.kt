package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/** One Cast title. Player and panel counters start over on every Activity, so give each its own wire samples. */
internal class CastChannel(private val send: (JSONObject) -> Unit) {
    var previousCode: String? = null

    /** The sender owns the profile. This guest never writes into the TV's Casa. */
    fun started(code: String) {
        val previous = previousCode ?: return
        previousCode = code
        send(JSONObject().put("type", "playback-code").put("previous", previous).put("code", code))
    }

    var receive: (JSONObject) -> Unit = {}
    private var offset = kotlin.random.Random.nextLong(1L shl 40, 1L shl 50)
    private var latest: JSONObject? = null

    /** A previous connection's commands cannot answer the new report, even
     * when playback is paused and the player's own sample did not change. */
    fun reconnect() {
        offset += 1L shl 32
        latest = null
    }

    fun report(said: JSONObject) {
        // A sender has the player's own controls and none of the loading screen's buttons.
        val frame = said.optJSONObject("loading")?.optJSONObject("held") ?: said
        frame.remove("controller")
        if (frame.optString("type") == "state") {
            frame.remove("audio")
            frame.remove("audioNames")
            frame.remove("selectedAudio")
        }
        if (frame.optString("type") == "ready") frame.put("type", "idle")
        if (frame.has("sample")) frame.put("sample", offset + frame.getLong("sample"))
        if (frame.optString("type") != "panel") latest = frame.takeIf { it.optString("type") == "state" }
        send(frame)
    }

    /** Platform transport buttons have no wire sample. Answer the latest actual report. */
    fun transport(type: String, position: Long? = null) {
        val state = latest ?: return
        command(JSONObject().put("type", type).put("position", position?.coerceIn(0, Int.MAX_VALUE.toLong()))
            .put("generation", state.getInt("generation")).put("sample", state.getLong("sample")))
    }

    fun command(frame: JSONObject) {
        val type = frame.optString("type")
        val take = JSONObject(frame.toString())
        when (type) {
            "panel" -> {
                if (frame.optString("name") !in panels || frame.optInt("by") !in -100..100) return
                if (frame.has("value") && frame.opt("value") !is Number) return
                take.put("controller", "site")
                if (frame.optString("do") in setOf("open", "close")) return receive(take)
            }
            "seek" -> if (frame.optInt("position", -1) < 0) return
            "play", "pause", "next", "cancel", "subtitles", "source" -> Unit
            else -> return
        }
        val sample = frame.optLong("sample") - offset
        if (sample !in 1..Int.MAX_VALUE.toLong()) return
        receive(take.put("sample", sample))
    }

    companion object {
        private val panels = listOf("subtitles", "quality")
        fun options() = JSONObject().put("type", "open").put("accepts", JSONArray(panels))
    }
}
