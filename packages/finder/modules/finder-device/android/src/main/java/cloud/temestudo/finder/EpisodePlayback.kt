package cloud.temestudo.finder

import org.json.JSONObject

/** What the server needs to know about an episode. Only the resolver uses ordinal numbers. */
class EpisodePlayback(private val session: JSONObject) {
    private val episode = session.getJSONObject("episode")
    val id: String get() = episode.getString("episode")
    val code get() = episode.getString("code")
    val title get() = listOf(code, episode.getString("title")).filter { it.isNotBlank() }.joinToString(" · ")

    fun resolve(from: Int) = JSONObject()
        .put("household", session.getString("household"))
        .put("attendees", session.getJSONArray("attendees"))
        .put("film", session.getString("film"))
        .put("episodeId", episode.getString("episode"))
        .put("season", episode.getInt("season"))
        .put("episode", episode.getInt("number"))
        .put("from", from)

    fun report(frame: JSONObject) {
        frame.put("episodeId", episode.getString("episode")).put("season", episode.getInt("season"))
            .put("episode", episode.getInt("number"))
    }

    fun sample(position: Int) = resolve(0).put("position", position)
}
