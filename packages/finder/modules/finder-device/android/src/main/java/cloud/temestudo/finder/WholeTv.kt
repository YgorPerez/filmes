package cloud.temestudo.finder

import java.io.Closeable
import java.io.IOException
import java.net.InetSocketAddress
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException
import kotlin.concurrent.thread
import org.json.JSONArray
import org.json.JSONObject

/** The TVs this phone was set up on, by the id Finder gives each. Leaving the Casa empties it. */
internal interface TvSetups {
    fun read(): JSONObject
    /** False when the phone left the Casa since [read]. */
    fun write(setups: JSONObject): Boolean
    /** Calls [left] once, when the phone leaves the Casa; null when it is in none. */
    fun watch(left: () -> Unit): AutoCloseable?
}

/**
 * The remote of the whole TV (#3145): the setup with Google's code, and one connection to the TV she controls while
 * its remote is on the screen. The pages ask through [act] and hear through [tell]; neither the code nor a key is ever
 * told, logged or sent anywhere but to the TV.
 */
internal class WholeTv(
    private val setups: TvSetups,
    private val keys: TvKeys,
    private val search: TvSearch,
    /** Whether the phone is on a network of the house, for the words only. */
    private val onWifi: () -> Boolean,
    private val times: Times = Times(),
    private val ports: Ports = Ports(),
    /** Finder's link on the TV, with the one-use code (#4924). */
    private val link: (code: String) -> String = { it },
    /** Of an address on this network ([placeMark]). */
    private val mark: (address: String) -> String? = { null },
    private val tell: (JSONObject) -> Unit,
) {
    internal class Ports(val keys: Int = 6466, val setup: Int = 6467)
    /** [silence]: with nothing sent to it the TV pings every 5 seconds, so three in a row missing is a TV that left. */
    internal class Times(val retry: Long = 3_000, val slowest: Long = 30_000, val search: Long = 5_000, val silence: Int = 16_000,
        /** How long the connection stays after the link went. */
        val linger: Long = 3_000)

    // The setup and the keys apart: a TV that does not answer the one never holds the other.
    private val worker = Executors.newSingleThreadExecutor()
    private val writer = Executors.newSingleThreadExecutor()
    private val lock = Any()
    private var looking: Closeable? = null
    private var setup: Setup? = null
    private var followed: Link? = null
    private var launch: Launch? = null
    private val nearby = linkedMapOf<String, NearbyTv>()
    @Volatile private var watching: AutoCloseable? = null

    /** [body] by action: `list`; `search`; `pair {tv, name, service}`; `code {code}`; `cancel`; `open {tv}`; `close`;
     * `key {key}`; `forget {tv}`; `launch {tv, code}`; `tie {from, tv, name}`. */
    fun act(action: String, body: JSONObject) {
        when (action) {
            "list" -> later(worker, ::tellSetups)
            "search" -> look()
            "pair" -> pair(body.getString("tv"), body.getString("name"), body.getString("service"))
            "code" -> code(body.getString("code"))
            "cancel" -> cancel()
            "open" -> open(body.getString("tv"))
            "close" -> close()
            "key" -> TvKey.of(body.getString("key"))?.let(::press)
            "forget" -> forget(body.getString("tv"))
            "launch" -> launch(body.getString("tv"), body.getString("code"))
            "tie" -> tie(body.getString("from"), body.getString("tv"), body.getString("name"))
        }
    }

    /** Outside [lock]: leaving the Casa holds the store's lock and asks for this one. */
    private fun inCasa(): Boolean {
        if (watching == null) watching = setups.watch(::left)
        return watching != null
    }

    private fun later(executor: ExecutorService, work: () -> Unit) {
        try { executor.execute(work) } catch (_: RejectedExecutionException) { /* The app is closing. */ }
    }

    private fun say(type: String, vararg fields: Pair<String, Any?>) =
        tell(JSONObject().put("type", type).also { for ((name, value) in fields) it.put(name, value) })

    private fun tellSetups() {
        val all = setups.read()
        say("setups", "tvs" to JSONArray(all.keys().asSequence().map {
            JSONObject().put("id", it).put("name", all.getJSONObject(it).getString("name"))
        }.toList()))
    }

    // The setup

    private fun look() {
        // Outside [lock], as [inCasa].
        val known = setups.read()
        synchronized(lock) {
            looking?.close()
            nearby.clear()
            tellNearby(known, if (onWifi()) null else "no-wifi")
            looking = try {
                search.start({ tv ->
                    synchronized(lock) {
                        nearby[tv.name] = tv
                        tellNearby(known)
                    }
                }) { trouble -> synchronized(lock) { tellNearby(known, trouble) } }
            } catch (error: Exception) {
                noteWholeTv("search", error)
                // Android refuses it by this too, without the permission of the local network.
                tellNearby(known, if (error is SecurityException) "denied" else "failed")
                null
            }
        }
    }

    /** With the setup on each, found by its name or its address: only its certificate proves it, when it is opened. */
    private fun tellNearby(known: JSONObject, trouble: String? = null) {
        val near = nearby.values.map { tv ->
            val setup = known.keys().asSequence().firstOrNull {
                val each = known.getJSONObject(it)
                each.getString("service") == tv.name || each.getString("host") == tv.host
            }
            JSONObject().put("service", tv.name).put("near", mark(tv.host)).put("tv", setup)
                .put("name", setup?.let { known.getJSONObject(it).getString("name") })
        }
        say("nearby", "tvs" to JSONArray(nearby.keys), "near" to JSONArray(near), "trouble" to trouble)
    }

    private inner class Setup(val tv: String, val name: String, val place: NearbyTv) {
        val key = UUID.randomUUID().toString()
        @Volatile var pairing: WholeTvPairing? = null
        @Volatile var over = false
        fun end() {
            over = true
            pairing?.close()
            // After whatever step of it is running.
            later(worker) { runCatching { keys.delete(key) } }
        }
    }

    private fun pair(tv: String, name: String, service: String) {
        if (!inCasa()) return
        val setup = synchronized(lock) {
            val place = nearby[service] ?: return say("setup", "step" to "away")
            looking?.close()
            looking = null
            this.setup?.end()
            Setup(tv, name, place).also { this.setup = it }
        }
        later(worker) {
            if (setup.over) return@later
            val failed = try {
                val pairing = WholeTvPairing(keys.create(setup.key), InetSocketAddress(setup.place.host, ports.setup))
                setup.pairing = pairing
                if (setup.over) pairing.close()
                pairing.start("Finder")
                null
            } catch (error: Exception) {
                if (!setup.over) noteWholeTv("setup", error)
                "away"
            }
            step(setup, failed ?: "code")
            if (failed != null) drop(setup)
        }
    }

    /** Only of the setup on the screen. */
    private fun step(setup: Setup, step: String) {
        if (!setup.over) say("setup", "step" to step)
    }

    private fun drop(setup: Setup) {
        synchronized(lock) { if (this.setup === setup) this.setup = null }
        setup.end()
    }

    private fun code(code: String) {
        val setup = synchronized(lock) { setup } ?: return say("setup", "step" to "expired")
        later(worker) {
            val pairing = setup.pairing
            if (setup.over || pairing == null) return@later
            val outcome = try {
                if (pairing.finish(code)) "done" else "wrong"
            } catch (error: Exception) {
                if (!setup.over) noteWholeTv("code", error)
                "expired"
            }
            if (outcome != "done" || setup.over) {
                step(setup, outcome)
                if (outcome == "expired") drop(setup)
                return@later
            }
            val all = setups.read()
            val before = all.optJSONObject(setup.tv)?.getString("key")
            all.put(setup.tv, JSONObject().put("name", setup.name).put("service", setup.place.name)
                .put("host", setup.place.host).put("pin", pairing.pin).put("key", setup.key))
            pairing.close()
            if (!setups.write(all)) return@later drop(setup)
            synchronized(lock) { if (this.setup === setup) this.setup = null }
            before?.let { runCatching { keys.delete(it) } }
            tellSetups()
            step(setup, "done")
        }
    }

    private fun cancel() = synchronized(lock) {
        looking?.close()
        looking = null
        setup?.end()
        setup = null
        launch?.close()
        launch = null
    }

    private fun forget(tv: String) {
        synchronized(lock) { if (followed?.tv == tv) close() }
        later(worker) {
            val all = setups.read()
            val old = all.optJSONObject(tv) ?: return@later
            all.remove(tv)
            setups.write(all)
            runCatching { keys.delete(old.getString("key")) }
            tellSetups()
        }
    }

    /** The TV that opened by [from]'s link is Finder's [tv]: its setup goes by that id from here on (#4924). */
    private fun tie(from: String, tv: String, name: String) = later(worker) {
        val all = setups.read()
        val mine = all.optJSONObject(from) ?: return@later
        if (from != tv) {
            all.optJSONObject(tv)?.let { runCatching { keys.delete(it.getString("key")) } }
            all.remove(from)
        }
        all.put(tv, mine.put("name", name))
        setups.write(all)
        tellSetups()
    }

    /** The phone left the Casa: nothing of it stays open. The setups went with the store. */
    private fun left() {
        watching = null
        cancel()
        close()
        later(worker, ::tellSetups)
    }

    // The connection

    private fun open(tv: String) {
        if (!inCasa()) return
        synchronized(lock) {
            if (followed?.tv == tv) return
            close()
            followed = Link(tv)
        }
    }

    private fun launch(tv: String, code: String) {
        if (!inCasa()) return
        synchronized(lock) {
            looking?.close()
            looking = null
            launch?.close()
            launch = Launch(tv, link(code))
        }
    }

    private fun close() = synchronized(lock) {
        followed?.close()
        followed = null
    }

    private fun press(key: TvKey) {
        val link = synchronized(lock) { followed }
        later(writer) {
            try { (link?.socket ?: throw IOException()).press(key) } catch (error: Exception) {
                noteWholeTv("key", error)
                say("lost")
            }
        }
    }

    /** What finds one TV that was set up and connects to it, on a thread of its own. */
    private abstract inner class Line(val tv: String, private val link: String? = null) : Closeable {
        @Volatile var socket: WholeTvSocket? = null
        protected val ended = CountDownLatch(1)
        protected val over get() = ended.count == 0L

        protected abstract fun ready(on: Boolean)
        protected open fun volume(level: Int, max: Int, muted: Boolean) = Unit

        override fun close() {
            ended.countDown()
            socket?.close()
        }

        protected fun tried() = runCatching(::attempt).onFailure { noteWholeTv("connection", it) }.getOrDefault(Outcome.AWAY)

        private fun attempt(): Outcome {
            val setup = setups.read().optJSONObject(tv) ?: return Outcome.REFUSED
            val identity = keys.read(setup.getString("key")) ?: return Outcome.REFUSED
            val known = setup.getString("host")
            val first = connect(setup, identity, known)
            if (first != Outcome.AWAY && first != Outcome.OTHER || over) return first
            // The router may have given the TV another address, and its own to something else.
            var last = Outcome.AWAY
            for (place in around(setup.getString("service"))) {
                if (over) return last
                val outcome = if (place.host == known) first else connect(setup, identity, place.host)
                // Another TV of the house is no news about this one, unless it answers by its name.
                if (outcome != Outcome.OTHER && outcome != Outcome.AWAY) return outcome
                if (outcome == Outcome.OTHER && place.name == setup.getString("service")) last = outcome
            }
            return last
        }

        /** The TVs on the network now, the one with [service]'s name first. */
        private fun around(service: String): List<NearbyTv> {
            val found = linkedMapOf<String, NearbyTv>()
            val named = CountDownLatch(1)
            val searching = runCatching {
                search.start({ tv ->
                    synchronized(found) { found[tv.name] = tv }
                    if (tv.name == service) named.countDown()
                }) { named.countDown() }
            }.onFailure { noteWholeTv("search", it) }.getOrNull() ?: return emptyList()
            searching.use { named.await(times.search, TimeUnit.MILLISECONDS) }
            return synchronized(found) { found.values.sortedByDescending { it.name == service } }
        }

        private fun connect(setup: JSONObject, identity: TvIdentity, host: String): Outcome {
            val socket = WholeTvSocket(identity, setup.getString("pin"), InetSocketAddress(host, ports.keys), times.silence,
                object : WholeTvSocket.Told {
                    override fun ready(on: Boolean) {
                        if (host != setup.getString("host")) remember(host)
                        this@Line.ready(on)
                    }
                    override fun volume(level: Int, max: Int, muted: Boolean) = this@Line.volume(level, max, muted)
                }, link)
            this.socket = socket
            if (over) socket.close()
            return try {
                socket.run()
                Outcome.FELL
            } catch (_: OtherTv) {
                Outcome.OTHER
            } catch (_: NoKeys) {
                Outcome.NO_KEYS
            } catch (error: Exception) {
                if (!over) noteWholeTv("connection", error)
                when {
                    socket.ready -> Outcome.FELL
                    error is SSLException -> Outcome.REFUSED
                    else -> Outcome.AWAY
                }
            } finally {
                this.socket = null
                socket.close()
            }
        }

        private fun remember(host: String) = later(worker) {
            val all = setups.read()
            val mine = all.optJSONObject(tv) ?: return@later
            mine.put("host", host)
            setups.write(all)
        }
    }

    /** Follows one TV until it is closed: finds it, connects, and connects again when it falls. */
    private inner class Link(tv: String) : Line(tv) {
        private var refusals = 0

        init { thread(isDaemon = true, name = "whole-tv", block = ::follow) }

        private fun report(state: String, vararg more: Pair<String, Any?>) {
            if (!over) say("state", "tv" to tv, "state" to state, *more)
        }

        override fun ready(on: Boolean) {
            refusals = 0
            report("ready", "on" to on)
        }

        override fun volume(level: Int, max: Int, muted: Boolean) {
            if (!over) say("volume", "level" to level, "max" to max, "muted" to muted)
        }

        private fun follow() {
            report("connecting")
            var wait = times.retry
            while (!over) {
                val outcome = tried()
                if (outcome == Outcome.FELL) wait = times.retry
                refusals = if (outcome == Outcome.REFUSED) refusals + 1 else 0
                // Android's TLS says a connection that broke the same way as a refusal: believe the second one.
                report(if (outcome == Outcome.FELL || outcome == Outcome.REFUSED && refusals < 2) "connecting" else outcome.word())
                if (ended.await(wait, TimeUnit.MILLISECONDS)) return
                if (outcome != Outcome.FELL) wait = minOf(wait * 2, times.slowest)
            }
        }
    }

    /** Opens [link] on one TV and lets go of it (#4924). What opened there says so to the server, and not here. */
    private inner class Launch(tv: String, link: String) : Line(tv, link) {
        @Volatile private var sent = false

        init { thread(isDaemon = true, name = "whole-tv-launch", block = ::run) }

        override fun ready(on: Boolean) {
            if (sent || over) return
            sent = true
            say("launch", "step" to "sent")
            thread(isDaemon = true) {
                ended.await(times.linger, TimeUnit.MILLISECONDS)
                close()
            }
        }

        private fun run() {
            var outcome = tried()
            // As in [Link]: only the second refusal is one.
            if (outcome == Outcome.REFUSED && !over && !ended.await(times.retry, TimeUnit.MILLISECONDS))
                outcome = tried()
            if (!sent && !over) say("launch", "step" to if (outcome == Outcome.FELL) "away" else outcome.word())
        }
    }

    private fun Outcome.word() = when (this) {
        Outcome.FELL -> "connecting"
        Outcome.REFUSED -> "unpaired"
        Outcome.OTHER -> "changed"
        Outcome.NO_KEYS -> "unsupported"
        Outcome.AWAY -> if (onWifi()) "away" else "no-wifi"
    }

    private enum class Outcome { FELL, REFUSED, OTHER, NO_KEYS, AWAY }

    fun shutdown() {
        watching?.close()
        cancel()
        close()
        worker.shutdown()
        writer.shutdown()
    }
}
