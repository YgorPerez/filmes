package cloud.temestudo.finder

import android.content.Context
import android.net.ConnectivityManager
import android.net.LinkProperties
import java.net.Inet4Address
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

// What the network of this device usually brings (#5448): the server puts the files it carries ahead of the heavier ones.
// It leaves the device as one number, and never says which network. The site has the same rule
// (packages/finder/network-speed.ts), and network-speed-golden.json holds the numbers and the cases of both.

/** How often the player asks the device which network it is on. */
internal const val NETWORK_LOOK_MS = 2_000L

/** The best that came over a whole window of reading: a light file fills the player before that, and its pace says
 * nothing of the network. */
internal class NetworkSpeedWatch {
    private val looks = ArrayDeque<Pair<Long, Long>>()
    private var said = 0L
    /** In bytes a second; 0 while there is no measure. */
    var best = 0L
        private set

    // Repeated empty reads move the first sample forward, but cannot reserve the network forever.
    private var started: Long? = null
    val observing get() = looks.isNotEmpty()
    val measuring: Boolean get() {
        if (best > 0 || !observing) return false
        val since = if (looks.size == 1) checkNotNull(started) else looks.first().first
        return looks.last().first - since < WINDOW_MS
    }

    fun again() = looks.clear()

    /** [total]: all the bytes that came. [counts]: the player reads all it can. The new best, when it is worth writing. */
    fun look(now: Long, total: Long, counts: Boolean): Long? {
        if (!counts || looks.isNotEmpty() && total < looks.last().second) looks.clear()
        if (!counts) return null
        if (started == null) started = now
        // The wait for the first bytes is the opening's.
        if (looks.size == 1 && total == looks.first().second) looks.clear()
        looks.addLast(now to total)
        while (looks.size > 1 && looks[1].first <= now - WINDOW_MS) looks.removeFirst()
        val (since, had) = looks.first()
        if (now - since < WINDOW_MS) return null
        val speed = (total - had) * 1000 / (now - since)
        if (speed < ARRIVING || speed <= best) return null
        best = speed
        if (speed < said * BETTER) return null
        said = speed
        return speed
    }

    /** The first measure is whole in a moment, and the film has enough [held] to wait for it: another file on its way
     * would end it (#5560). */
    fun almost(now: Long, held: Long): Boolean {
        if (best > 0 || looks.size < 2 || held < FILM_LITTLE_MS) return false
        return WINDOW_MS - (now - looks.first().first) in 1..MEASURE_WAIT_MS
    }

    companion object {
        const val WINDOW_MS = 8_000L
        /** How long the search for a file in place of a slow one waits for the first measure: hosts take a second or so to
         * send the first bytes. */
        const val MEASURE_WAIT_MS = 2_000L
        /** How much better a play has to do to be written again. */
        private const val BETTER = 1.05
    }
}

/** The speeds that the last plays measured, the newest last; leaving the Casa deletes them. */
internal class NetworkSpeeds(context: Context, private val now: () -> Long = System::currentTimeMillis) {
    private data class Kept(val network: String, val play: String, val speed: Long, val at: Long)

    private val saved = context.getSharedPreferences("network_speeds", Context.MODE_PRIVATE)

    private fun read(): List<Kept> {
        val entries = saved.getString(ENTRIES, null)?.let(::JSONArray) ?: return emptyList()
        return List(entries.length()) { entries.getJSONObject(it) }
            .map { Kept(it.getString("network"), it.getString("play"), it.getLong("speed"), it.getLong("at")) }
            .filter { now() - it.at in 0 until KEEPS_MS }
    }

    fun saw(network: String, play: String, speed: Long) = synchronized(lock) {
        val others = read().filterNot { it.network == network && it.play == play }
        val gone = others.filter { it.network == network }.dropLast(PLAYS - 1).toSet()
        val kept = others - gone + Kept(network, play, speed, now())
        val last = kept.map { it.network }.reversed().distinct().take(NETWORKS)
        val entries = JSONArray(kept.filter { it.network in last }.map {
            JSONObject().put("network", it.network).put("play", it.play).put("speed", it.speed).put("at", it.at)
        })
        saved.edit().putString(ENTRIES, entries.toString()).apply()
    }

    /** The one in the middle, or none with no measure. */
    fun usual(network: String?): Long? = synchronized(lock) {
        val speeds = read().filter { it.network == network }.map { it.speed }.sorted()
        speeds.getOrNull(speeds.size / 2)
    }

    fun forget() = saved.edit().clear().apply()

    companion object {
        const val PLAYS = 5
        const val NETWORKS = 8
        const val KEEPS_MS = 7 * 24 * 60 * 60_000L
        private const val ENTRIES = "entries"
        /** The app's page and the player each have a store. */
        private val lock = Any()
    }
}

/** Tells this network from the others, only on this device. Mobile data is one network; of Wi-Fi and cable it is a digest
 * of who gives the way out, and never the name. */
internal fun networkKey(type: String, wayOut: List<String>): String {
    if (type == "cellular") return type
    val digest = MessageDigest.getInstance("SHA-256").digest(wayOut.distinct().sorted().joinToString("\n").toByteArray())
    return type + ":" + digest.take(8).joinToString("") { "%02x".format(it) }
}

/** None without a network. */
internal fun Context.networkKey(): String? = runCatching {
    val connectivity = getSystemService(ConnectivityManager::class.java) ?: return null
    val link: LinkProperties = connectivity.getLinkProperties(connectivity.activeNetwork ?: return null) ?: return null
    // The addresses of IPv6 come later than the others, and change.
    val servers = link.dnsServers + link.routes.filter { it.isDefaultRoute }.mapNotNull { it.gateway }
    networkKey(playbackContext().getString("network"),
        servers.filterIsInstance<Inet4Address>().mapNotNull { it.hostAddress } + listOfNotNull(link.domains))
}.getOrNull() // A device that does not say which network it is on only has no speed for it.

/** What a Relatório de falha says as a file opens: whether it fits the speed that was sent. */
internal fun networkFit(files: JSONArray?, next: Int): String {
    val file = List(files?.length() ?: 0) { files?.optJSONObject(it) }.firstOrNull { it?.optInt("next") == next }
    return if (file?.has("fits") != true) "unknown" else if (file.getBoolean("fits")) "fits" else "too_heavy"
}
