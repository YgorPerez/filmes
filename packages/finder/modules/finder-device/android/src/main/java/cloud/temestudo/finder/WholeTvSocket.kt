package cloud.temestudo.finder

import java.io.Closeable
import java.io.IOException
import java.net.InetSocketAddress

/** The keys of the whole TV's remote, by the names the pages use and Android's own key codes. */
internal enum class TvKey(val word: String, val code: Int) {
    UP("up", 19), DOWN("down", 20), LEFT("left", 21), RIGHT("right", 22), OK("ok", 23),
    BACK("back", 4), HOME("home", 3),
    VOLUME_UP("volume-up", 24), VOLUME_DOWN("volume-down", 25), MUTE("volume-mute", 164),
    POWER("power", 26);

    companion object { fun of(word: String) = entries.find { it.word == word } }
}

/** The TV has the service and takes no keys from it. */
internal class NoKeys : IOException("The TV takes no keys")

/**
 * One connection to the TV that was set up (#3145). [run] holds a thread until it ends, answering the TV's pings.
 * With [link], it opens that link on the TV once it is ready (#4924), waking it first.
 * Ported from remote.py of androidtvremote2 0.3.3 (Apache-2.0, see NOTICE), without the text, the app in front and the voice:
 * asking for the text makes some TVs offer the phone's keyboard over what is on.
 */
internal class WholeTvSocket(
    private val identity: TvIdentity, private val pin: String, private val address: InetSocketAddress, private val silence: Int,
    private val told: Told, private val link: String? = null,
) : Closeable {
    /** What the TV says, on [run]'s thread. */
    internal interface Told {
        /** It takes keys now; [on]: its screen is on. */
        fun ready(on: Boolean)
        fun volume(level: Int, max: Int, muted: Boolean)
    }

    @Volatile private var wire: TvWire? = null
    @Volatile private var opening: Closeable? = null
    @Volatile private var closed = false
    private var features = PING or KEY or POWER or VOLUME or if (link == null) 0 else APP_LINK
    @Volatile var on = false
        private set
    /** It took this phone's certificate: a refusal after this is a fall, not a setup to do again. */
    @Volatile var ready = false
        private set

    fun run() {
        val wire = TvWire.open(identity, address, silence, pin) {
            opening = it
            if (closed) it.close()
        }
        this.wire = wire
        wire.use { while (!closed) answer(wire, wire.read()) }
    }

    private fun answer(wire: TvWire, message: TvFields) {
        when {
            message.has(PING_REQUEST) ->
                wire.send(TvMessage().message(PING_RESPONSE, TvMessage().number(1, message.message(PING_REQUEST).number(1))))
            message.has(CONFIGURE) -> {
                features = features and message.message(CONFIGURE).number(1)
                if (features and KEY == 0 || link != null && features and APP_LINK == 0) throw NoKeys()
                val phone = TvMessage().number(3, 1).text(4, "1").text(5, "atvremote").text(6, "1.0.0")
                wire.send(TvMessage().message(CONFIGURE, TvMessage().number(1, features).message(2, phone)))
            }
            message.has(SET_ACTIVE) -> wire.send(TvMessage().message(SET_ACTIVE, TvMessage().number(1, features)))
            message.has(START) -> {
                on = message.message(START).flag(1)
                // It says so again as its screen comes on: the link goes once.
                if (link != null && !ready) {
                    if (!on) wire.send(key(WAKE_UP))
                    wire.send(TvMessage().message(OPEN_LINK, TvMessage().text(1, link)))
                }
                ready = true
                told.ready(on)
            }
            message.has(VOLUME_LEVEL) -> message.message(VOLUME_LEVEL).let { told.volume(it.number(7), it.number(6), it.flag(8)) }
        }
    }

    /**
     * One whole press. Nothing is held on the TV, so a connection that falls leaves no key down there. Off only turns
     * a TV off: on one that is off, the same key would turn it on.
     */
    fun press(key: TvKey) {
        val wire = wire
        if (!ready || wire == null || key == TvKey.POWER && !on) throw IOException("Not taking keys")
        wire.send(key(key.code))
    }

    private fun key(code: Int) = TvMessage().message(KEY_INJECT, TvMessage().number(1, code).number(2, SHORT))

    override fun close() {
        closed = true
        wire?.close()
        runCatching { opening?.close() }
    }

    private companion object {
        const val PING = 1
        const val KEY = 2
        const val POWER = 32
        const val VOLUME = 64
        const val APP_LINK = 512
        /** Turns a screen on and never off. */
        const val WAKE_UP = 224
        // remotemessage.proto
        const val CONFIGURE = 1
        const val SET_ACTIVE = 2
        const val PING_REQUEST = 8
        const val PING_RESPONSE = 9
        const val KEY_INJECT = 10
        const val START = 40
        const val VOLUME_LEVEL = 50
        const val OPEN_LINK = 90
        const val SHORT = 3
    }
}
