package cloud.temestudo.finder

import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicInteger
import org.json.JSONArray
import org.json.JSONObject

/**
 * The search for sources before the tap on Assistir (#2803): the resolver's list for the title on screen,
 * then the torrents the play would try first, connected and waiting in the engine. The play starts from
 * them; leaving the page before the list comes stops the search too ([stop], #2709). A refusal of the resolver ends it in silence: the play says why.
 * Off Wi-Fi and cable only the list is asked for, and no torrent connects (#3244): the server keeps what the
 * addons answered, and a play tapped meanwhile joins that search.
 *
 * After the list, [look] has the server look at a few files of the debrid, so that the play starts by one that serves
 * (#5015). It holds its request open while it looks: its own [RaceCancel] ends it when the page is left or she taps Assistir. This
 * device gets no link and asks for no byte of them, on any network.
 */
internal class SourceWarmup(
    private val engine: TorrentEngine, private val store: FinderStore, private val worker: Executor,
    private val context: () -> JSONObject, private val onWifi: () -> Boolean, private val stop: () -> Unit = {},
    private val look: ((JSONObject, RaceCancel) -> Unit)? = null, private val network: () -> String? = { null }, private val ask: (JSONObject) -> JSONObject?,
) {
    private var current: RaceCancel? = null
    /** What the page on screen shows, until its play starts, and whether it was prepared on Wi-Fi. */
    private var page: Pair<JSONObject, Boolean>? = null
    /** Ends the look at the files of the page, while the server looks. */
    private var looking: RaceCancel? = null

    /** Gets ready for the play [viewing] would start, in the shape the app opens the player with. */
    @Synchronized fun prepare(viewing: JSONObject) {
        page = viewing to onWifi()
        val previous = current
        val cancel = next()
        worker.execute {
            previous?.cancel()
            if (!cancel.cancelled) runCatching { connect(viewing, cancel) }
        }
    }

    /** The network moved with the page open: from then on the new one's rule holds. */
    @Synchronized fun networkChanged() {
        val (viewing, wifi) = page ?: return
        if (wifi != onWifi()) prepare(viewing)
    }

    /** The play started: the list and the torrents on their way go on, the look at the files ends, and nothing else begins. */
    fun handOver() = synchronized(this) {
        page = null
        next()
        looking.also { looking = null }
    }?.cancel() ?: Unit

    /** Nobody is about to play it any more. */
    fun leave() {
        val left = synchronized(this) { page = null; looking = null; current.also { current = null } } ?: return
        left.cancel()
        worker.execute { engine.dropWaiting(keepPlayed = true) }
    }

    private fun next() = synchronized(this) { RaceCancel().also { current = it } }

    private fun connect(viewing: JSONObject, cancel: RaceCancel) {
        fun wanted() = !cancel.cancelled && synchronized(this) { current === cancel }
        fun connects() = wanted() && onWifi()
        if (wanted() && !onWifi()) engine.dropWaiting(keepPlayed = false)
        val chooser = viewing.optString("chooser", viewing.getJSONArray("attendees").getString(0))
        // As the play does: anime with a voice of its own and a play from the browser recall none.
        val own = viewing.has("resume") || AnimeAudio.owns(viewing.optJSONObject("details"), viewing.optJSONObject("playbackProfile"))
        // The next episode goes on in the voice of the viewing, before the one it was left in.
        val voice = if (own) null else viewing.optString("voice").ifEmpty { null } ?: store.lastFile(chooser, viewing.optJSONObject("episode")?.getString("episode") ?: viewing.getString("film"))?.voice
        val language = PlaybackLanguage(viewing.optJSONObject("playbackProfile"), voice, earlier = true)
        cancel.onCancel(stop)
        val list = ask(body(viewing, chooser, language)) ?: return
        language.learn(list.optJSONArray("originalAudio"), list.optJSONArray("sourceDetails"))
        lookAhead(viewing, chooser, language, cancel)
        val torrents = torrents(viewing, chooser, language, list)
        if (!connects()) return
        engine.dropWaiting(keepPlayed = true, keep = torrents.map { it.getString("infoHash").lowercase() }.toSet())
        // The best that somebody shares have both ends read, where a player starts.
        val ready = AtomicInteger()
        for (torrent in torrents) worker.execute {
            if (!connects()) return@execute
            val url = engine.warm(torrent) { cancel.onCancel(it::cancel) } ?: return@execute
            if (connects() && ready.incrementAndGet() <= READ)
                runCatching { engine.bothEnds(url) { cancel.onCancel(it::cancel) } }
        }
    }

    /** Has the server look at the files the play would try, beside the torrents. Its answer changes nothing here. */
    private fun lookAhead(viewing: JSONObject, chooser: String, language: PlaybackLanguage, cancel: RaceCancel) {
        val look = look ?: return
        val body = question(viewing, chooser, language, lastFile(viewing, chooser))
        val end = RaceCancel()
        worker.execute {
            synchronized(this) {
                if (cancel.cancelled || current !== cancel) return@execute
                looking = end
            }
            cancel.onCancel(end::cancel)
            // Only the play needs to say why the server refuses.
            runCatching { look(body, end) }
            synchronized(this) { if (looking === end) looking = null }
        }
    }

    /** The file the play goes back to: with a quality she keeps for the title, only one she chose. */
    private fun lastFile(viewing: JSONObject, chooser: String) =
        store.lastFile(chooser, viewing.optJSONObject("episode")?.getString("episode") ?: viewing.getString("film"))
            ?.takeIf { it.picked || kept(viewing, chooser) == null }

    private fun body(viewing: JSONObject, chooser: String, language: PlaybackLanguage) =
        question(viewing, chooser, language).put("list", true).put("sources", true)

    /** What the play would ask the resolver for; [last] leads its files, and asks for no language. */
    private fun question(viewing: JSONObject, chooser: String, language: PlaybackLanguage, last: FinderStore.LastFile? = null): JSONObject {
        val body = if (viewing.has("episode")) EpisodePlayback(viewing).resolve(0)
            else JSONObject().put("film", viewing.getString("film")).put("household", viewing.getString("household"))
                .put("attendees", viewing.getJSONArray("attendees")).put("from", 0)
        kept(viewing, chooser)?.let { body.put("exactQuality", it) }
        last?.let { body.put("preferredFile", it.file).put("pickedFile", it.picked).put("handPicked", it.byHand) }
        language.write(body, asking = last == null)
        if (last != null) language.picked?.let { body.put("audio", it) }
        return body.put("chooser", chooser)
            .put("torrents", true).put("check", true).put("failedFiles", JSONArray())
            .put("maxResolution", store.quality().maxResolution).put("pickedQuality", false).put("capabilities", mediaCapabilities())
            .put("context", context()).put("networkSpeed", store.speeds.usual(network()))
    }

    /** The quality she keeps for the title, when Ajustes still allows it: the play asks for it too (#3653). */
    private fun kept(viewing: JSONObject, chooser: String): Int? {
        val profile = viewing.optJSONObject("playbackProfile")?.optInt("maxResolution") ?: 0
        return store.qualities.of(viewing.getString("household"), chooser, viewing.getString("film"))
            ?.takeIf { it <= store.quality().limit(profile) }
    }

    /** The torrents the play would try first; none when a file of Real-Debrid leads, which opens at once. */
    private fun torrents(viewing: JSONObject, chooser: String, language: PlaybackLanguage, list: JSONObject): List<JSONObject> {
        val title = viewing.getString("film")
        val episode = viewing.optJSONObject("episode")?.getString("episode")
        val exact = kept(viewing, chooser) != null
        // The server put the quality she keeps first: only a file she chose goes before it.
        val first = lastFile(viewing, chooser)?.file
            ?: episode?.takeUnless { exact }?.let { fileOfShow(list, store.showTorrent(chooser, title)) }
        // The play leaves these for last too (#4865), but for one she picked, or that played last when no other has her language.
        store.setAside.listed(episode ?: title, list)
        val setAside = store.setAside.ofAll(episode ?: title, language.needed)
        val chosen = store.lastFile(chooser, episode ?: title)?.takeIf { it.picked }
        val picked = chosen?.file
        fun candidates(wanted: String?, left: Set<String>) =
            raceCandidates(list, null, left, store.quality().maxResolution, wanted, first, unread = true,
                picked = picked.takeIf { chosen?.byHand == true }, chosen = picked != null && picked == first)
        val ranked = candidates(language.requested, setAside - setOfNotNull(picked))
            .ifEmpty { language.nextOf(candidates(null, setAside - setOfNotNull(first))) }
            .ifEmpty { language.nextOf(candidates(null, emptySet())) }.filter(language::accepts)
        return ranked.takeWhile { it.has("torrent") }.map { it.getJSONObject("torrent") }
            .distinctBy { it.getString("infoHash").lowercase() }.take(CONNECTED)
    }

    private companion object {
        const val CONNECTED = 6
        const val READ = 2
    }
}

/** The file among the resolver's in the torrent [hash], which her last Episode of the show played from. */
internal fun fileOfShow(response: JSONObject, hash: String?): String? {
    val details = response.optJSONArray("sourceDetails") ?: return null
    return (0 until details.length()).firstNotNullOfOrNull { i ->
        details.optJSONObject(i)?.takeIf { hash != null && it.optJSONObject("torrent")?.optString("infoHash").equals(hash, ignoreCase = true) }
            ?.optString("fileId")?.takeIf { it.isNotBlank() }
    }
}
