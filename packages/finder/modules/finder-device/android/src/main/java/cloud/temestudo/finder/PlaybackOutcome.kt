package cloud.temestudo.finder

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import org.json.JSONObject

// What the app tells the server of a play for the anonymous ranking aggregates (#2594, the web's
// packages/finder/playback-outcome.ts, #2576): a coarse device class and network type, the addon that
// lists the file and how it arrived. Never the file, the link, the title, who watches or the device.

/**
 * `context` of the resolver and of each outcome: `tv` on a television, else `phone` below 600 dp
 * on the short side and `tablet` above; the network from its transports, `unknown` when it says none
 * of Wi-Fi, mobile data or a cable.
 */
internal fun playbackContext(television: Boolean, smallestWidthDp: Int, transports: Set<Int>): JSONObject {
    val device = if (television) "tv" else if (smallestWidthDp < 600) "phone" else "tablet"
    val network = NETWORKS.firstOrNull { it.first in transports }?.second ?: "unknown"
    return JSONObject().put("device", device).put("network", network)
}

private val NETWORKS = listOf(
    NetworkCapabilities.TRANSPORT_ETHERNET to "wired",
    NetworkCapabilities.TRANSPORT_WIFI to "wifi",
    NetworkCapabilities.TRANSPORT_CELLULAR to "cellular",
)

/** This device's context now: the network can change during a play. */
internal fun Context.playbackContext(): JSONObject {
    val transports = runCatching {
        val connectivity = getSystemService(ConnectivityManager::class.java)
        val capabilities = connectivity?.getNetworkCapabilities(connectivity.activeNetwork)
        NETWORKS.map { it.first }.filter { capabilities?.hasTransport(it) == true }.toSet()
    }.getOrDefault(emptySet())
    return playbackContext(isTelevision(), resources.configuration.smallestScreenWidthDp, transports)
}

/** Private slow-start evidence only. The link estimate is not measured throughput. */
internal fun Context.openingNetwork(): JSONObject? = StartGuard.measure {
    val manager = getSystemService(ConnectivityManager::class.java) ?: return@measure null
    val active = manager.activeNetwork ?: return@measure JSONObject().put("connected", false)
    val caps = manager.getNetworkCapabilities(active) ?: return@measure null
    openingNetworkOf(caps)
}

internal fun openingNetworkOf(caps: NetworkCapabilities) =
    JSONObject().put("connected", true)
        .put("network", NETWORKS.firstOrNull { caps.hasTransport(it.first) }?.second ?: "unknown")
        .put("validated", caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
        .put("metered", !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED))
        .put("downKbps", caps.linkDownstreamBandwidthKbps.takeIf { it > 0 })

/** Whether the device says it is on Wi-Fi or a cable. */
internal fun Context.onWifi() = playbackContext().getString("network") in setOf("wifi", "wired")

/** [onWifi] for who asks many times a second, always from one thread: the device is asked once in one. */
internal class WifiCheck(private val context: Context) {
    private var wifi = false
    private var asked = 0L

    fun now(): Boolean {
        val now = System.nanoTime()
        if (asked == 0L || now - asked > 1_000_000_000) {
            asked = now
            wifi = context.onWifi()
        }
        return wifi
    }
}

/** What a report of one file would say: the file only to tell attempts apart, never sent. */
internal data class OutcomeAttempt(val fileId: String, val provider: String, val route: String)

/**
 * The attempt a resolver answer [data] hands the player, or none for a file no addon lists, a copy on
 * the device, or one that came neither through the Casa's debrid (`linkId`) nor as a torrent the
 * engine plays. The provider is the first addon that lists the file, as the resolver ranks by it.
 */
internal fun outcomeAttempt(data: JSONObject): OutcomeAttempt? {
    val fileId = data.optString("fileId").takeIf { it.isNotBlank() } ?: return null
    val route = when {
        data.optString("linkId").isNotBlank() -> "debrid"
        data.optJSONObject("torrent") != null -> "torrent"
        else -> return null
    }
    val details = data.optJSONArray("sourceDetails") ?: return null
    val provider = (0 until details.length()).mapNotNull(details::optJSONObject)
        .firstOrNull { it.optString("fileId") == fileId }?.optJSONArray("addons")?.optString(0)
        ?.takeIf { it.isNotBlank() } ?: return null
    return OutcomeAttempt(fileId, provider, route)
}

/**
 * One report per file the player was handed (the web's `show`): played, with the milliseconds from
 * the search that found it to its first rendered frame, or not played when Media3 fails before it. A
 * file replaced or left before either, or prepared beside others and never handed over, is not
 * reported; nor is a file already reported in this viewing. Runs on the main thread.
 */
internal class PlaybackOutcomes(
    private val clock: () -> Long,
    private val context: () -> JSONObject,
    private val send: (JSONObject) -> Unit,
) {
    private var began = clock()
    private var attempt: Pair<OutcomeAttempt, Long>? = null
    private val reported = mutableSetOf<String>()

    /** The player starts looking for a source: the next file's first frame counts from here. */
    fun search() {
        began = clock()
    }

    /** The player was handed the file of [data]; the same file again (a direct link after a relay) goes on. */
    fun begin(data: JSONObject) {
        val next = outcomeAttempt(data)
        if (next != null && next.fileId == attempt?.first?.fileId) return
        attempt = next?.takeIf { it.fileId !in reported }?.let { it to began }
    }

    /** The first frame of the file in play. */
    fun rendered() = report(true)

    /** The file in play failed with Media3's [reason] and the HTTP status that came with it, if any, told even when
     * another one plays (#3245). What plays next is looked for from now. */
    fun failed(reason: Pair<String, Int?>) {
        report(false, reason)
        search()
    }

    private fun report(played: Boolean, reason: Pair<String, Int?>? = null) {
        val (shown, since) = attempt ?: return
        attempt = null
        reported += shown.fileId
        val outcome = JSONObject().put("provider", shown.provider).put("route", shown.route)
            .put("context", context()).put("played", played)
        val took = (clock() - since).coerceAtLeast(0)
        if (played) outcome.put("firstFrame", took)
        else outcome.put("failedAfter", took).put("reason", reason?.first).put("status", reason?.second)
        send(outcome)
    }
}

/**
 * One play from the tap to its first frame, its failure or her leaving, with the milliseconds until each stage
 * first happened, whichever file it was of (#3236, the web's `playTimer`): `list`, `firstPeer`,
 * `firstBytes`, `playerReady`, and `firstFrame`, `failed` or `left`. The server keeps only counts of them. A
 * copy on the device says nothing. The engine marks from its own thread.
 */
internal class PlayStages(
    private val clock: () -> Long,
    private val context: () -> JSONObject,
    private val send: (JSONObject) -> Unit,
) {
    private var began = 0L
    private var route = "none"
    private var stages: JSONObject? = null
    private var stood = 0L

    /** The film stood still for [ms] more: told once she leaves it (#3245). */
    @Synchronized fun stopped(ms: Long) {
        stood += ms
    }

    /** The film went on from another source by itself, [ms] after the one it had started. */
    @Synchronized fun switched(ms: Long) = report(JSONObject().put("switched", ms.coerceAtLeast(0)))

    /** The film left a file that came by [via] for being slower than it, [ms] after it began (#4999). */
    fun slow(ms: Long, via: String) = report(JSONObject().put("slow", ms.coerceAtLeast(0)), via)

    /** The tap. A play still on its way was left for this one. */
    @Synchronized fun start() {
        left()
        began = clock()
        route = "none"
        stages = JSONObject()
    }

    /** A source she picked: a new play, unless the one it belongs to is still on its way. */
    @Synchronized fun pick() {
        if (stages == null) start()
    }

    /** Refused on purpose, or the wait is hers. */
    @Synchronized fun drop() {
        stages = null
    }

    @Synchronized fun mark(stage: String) {
        stages?.let { if (!it.has(stage)) it.put(stage, (clock() - began).coerceAtLeast(0)) }
    }

    /** How the file of [data] comes; [kept], from what the device has of the last play. */
    @Synchronized fun via(data: JSONObject, kept: Boolean) {
        route = when {
            kept -> "kept"
            data.optString("linkId").isNotBlank() -> "debrid"
            data.optJSONObject("torrent") != null -> "torrent"
            else -> "none"
        }
    }

    /** Media3 often draws the first frame before it has enough to go on: the play is told with both. */
    fun rendered() {
        mark("firstFrame")
        tellPlayed()
    }

    fun ready() {
        mark("playerReady")
        tellPlayed()
    }

    @Synchronized private fun tellPlayed() {
        if (stages?.let { it.has("firstFrame") && it.has("playerReady") } == true) tell()
    }

    /** Nothing else is tried. */
    fun failed() = end("failed")

    /** She gave up: it says how long she waited. */
    fun left() = end("left")

    @Synchronized private fun end(how: String) {
        if (stages?.has("firstFrame") == false) mark(how)
        tell()
        if (stood > 0) report(JSONObject().put("stalled", stood))
        stood = 0
    }

    private fun tell() {
        val told = stages ?: return
        stages = null
        report(told)
    }

    private fun report(told: JSONObject, via: String = route) =
        send(JSONObject().put("client", "app").put("context", context()).put("route", via).put("stages", told))
}
