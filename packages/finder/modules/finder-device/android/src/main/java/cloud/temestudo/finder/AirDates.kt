package cloud.temestudo.finder

import org.json.JSONObject

/** Whether the site's [answer] says that [episode] is still to air: `stillToAir` of dates.ts. Both days are the site's. */
internal fun stillToAir(episode: String, answer: JSONObject): Boolean {
    val rows = answer.optJSONArray("allEpisodes") ?: return false
    for (index in 0 until rows.length()) {
        val row = rows.getJSONObject(index)
        if (row.optString("episode") != episode) continue
        val today = row.optString("today")
        return today.isNotEmpty() && row.optString("airDate") > today
    }
    return false
}
