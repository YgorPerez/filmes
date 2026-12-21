package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/**
 * The audio language one play asks the resolver for (#2607), in the web's order (`preferredFirst`, #2578).
 * An automatic play asks for the profile's language first; once its files run out, and only if one of
 * them was tried, the list is refreshed once for it; then any language plays, with the profile's still
 * the one the resolver ranks first. A Perfil that asks for the original asks for no language.
 */
internal class PlaybackLanguage(profile: JSONObject?) {
    /** The profile's audio language, sent on every resolve so the resolver ranks by it. */
    val profile: String? = profile?.optString("preferredAudioLanguage")?.takeIf { it.isNotBlank() }
    /** The language an automatic play looks for first: the profile's, unless it is the original. */
    val preferred: String? = this.profile?.takeIf { it != "original" }

    private enum class Step { PREFERRED, REFRESHED, ANY }
    private var step = if (preferred == null) Step.ANY else Step.PREFERRED
    private var tried = false

    /** The language the next automatic request asks for; none once it ran out. */
    val requested: String? get() = preferred?.takeIf { step != Step.ANY }

    /**
     * Puts the languages on a resolver request. With [asking] false (a source she picks herself, or
     * the file that played last) the request asks for no language.
     */
    fun write(body: JSONObject, asking: Boolean): JSONObject {
        profile?.let { body.put("audio", it) }
        if (asking) requested?.let { body.put("requestedAudio", it) }
        return body
    }

    /** A file was offered to the device: one the request [asked] in the language, or one whose [audio] speaks it. */
    fun offered(asked: Boolean, audio: JSONArray?) {
        if (step != Step.PREFERRED) return
        if (asked || speaks(audio)) tried = true
    }

    /**
     * The requested language has no file left. True when the list is to be refreshed once for it:
     * a file in it was tried and it was not refreshed yet. Otherwise any language plays from now on.
     */
    fun ranOut(): Boolean {
        if (step == Step.PREFERRED && tried) {
            step = Step.REFRESHED
            return true
        }
        step = Step.ANY
        return false
    }

    /** The refreshed list, read: with no new file in the language, any language plays. */
    fun refreshed(details: JSONArray?, excluded: Set<String>) {
        if (preferred == null) return
        val unseen = details != null && (0 until details.length()).any { i ->
            val detail = details.optJSONObject(i) ?: return@any false
            val file = detail.optString("fileId")
            file.isNotBlank() && file !in excluded && speaks(detail.optJSONArray("audio"))
        }
        if (!unseen) step = Step.ANY
    }

    private fun speaks(audio: JSONArray?): Boolean {
        val wanted = preferred?.let(::base) ?: return false
        return audio != null && wanted.isNotEmpty() && (0 until audio.length()).any { base(audio.optString(it)) == wanted }
    }
    private fun base(tag: String) = tag.trim().lowercase().substringBefore('-').substringBefore('_')
}
