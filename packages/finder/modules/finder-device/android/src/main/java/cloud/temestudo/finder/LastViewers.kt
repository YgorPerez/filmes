package cloud.temestudo.finder

import android.content.Context
import org.json.JSONObject

/** Who watched last on this device, so "Quem está assistindo?" opens on it.
 * Only the last Casa's choice is kept; signing out or leaving the profile
 * forgets it. */
class LastViewers(context: Context) {
    private val prefs = context.getSharedPreferences("finder_last_viewers", Context.MODE_PRIVATE)

    fun read(household: String): JSONObject? =
        prefs.getString(CHOICE, null)
            ?.let { runCatching { JSONObject(it) }.getOrNull() }
            ?.takeIf { it.optString("household") == household }

    fun save(body: String) {
        val choice = JSONObject(body)
        // "Trocar perfil": nobody is in now, and the picker still starts on who was.
        if (choice.optBoolean("switching")) return
        require(choice.getString("household").isNotEmpty())
        // No one: "Sair do perfil" (#2149), so the next launch asks.
        if (choice.getJSONArray("people").length() == 0) return clear()
        prefs.edit().putString(CHOICE, choice.toString()).apply()
    }

    fun clear() = prefs.edit().clear().apply()

    private companion object {
        const val CHOICE = "choice"
    }
}
