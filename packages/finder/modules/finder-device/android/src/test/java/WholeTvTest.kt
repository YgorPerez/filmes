package cloud.temestudo.finder

import android.app.Application
import java.io.Closeable
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.security.interfaces.RSAPublicKey
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import javax.crypto.KeyGenerator
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager
import kotlin.concurrent.thread
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

private fun String.bytes() = filterNot(Char::isWhitespace).chunked(2).map { it.toInt(16).toByte() }.toByteArray()
private fun ByteArray.hex() = joinToString("") { "%02x".format(it) }
private fun String.hex() = encodeToByteArray().hex()

/**
 * Google TV's remote service on this machine. It speaks in the bytes of the protocol's own definitions, written by
 * hand, so that the app's reading and writing of them is checked against something else.
 */
private class FakeTv(host: String = "127.0.0.1", keys: Int = 0, setup: Int = 0, val own: HeldCertificate = certificate("tv")) : Closeable {
    /** The certificates of the phones it was set up with. */
    val phones = CopyOnWriteArrayList<X509Certificate>()
    val code = LinkedBlockingQueue<String>()
    val setupFrames = CopyOnWriteArrayList<String>()
    /** Everything but the opening of each connection. */
    val received = LinkedBlockingQueue<String>()
    val connections = LinkedBlockingQueue<Connection>()
    /** What ended each connection on the TV's side, for the message of a test that fails. */
    val ends = CopyOnWriteArrayList<String>()
    private val open = CopyOnWriteArrayList<SSLSocket>()
    private val listeners = CopyOnWriteArrayList<Thread>()
    private val password = "tv".toCharArray()

    class Connection(private val socket: SSLSocket) : Closeable {
        fun send(hex: String) = synchronized(this) {
            val bytes = hex.bytes()
            // Every message here fits one byte of length.
            socket.outputStream.write(byteArrayOf(bytes.size.toByte()) + bytes)
            socket.outputStream.flush()
        }
        override fun close() = socket.close()
    }

    private fun context(known: (X509Certificate) -> Boolean): SSLContext {
        val store = KeyStore.getInstance("PKCS12").apply {
            load(null, null)
            setKeyEntry("tv", own.keyPair.private, password, arrayOf(own.certificate))
        }
        val factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm())
        factory.init(store, password)
        val trust = object : X509TrustManager {
            override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) {
                if (!known(chain.first())) throw CertificateException("Not set up")
            }
            override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) = Unit
            override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
        }
        return SSLContext.getInstance("TLS").apply { init(factory.keyManagers, arrayOf(trust), null) }
    }

    /**
     * TLS over a plain socket it accepted, with a name for the phone: a server socket of Conscrypt looks the name up
     * inside java.net, which the JDK refuses, and calls that a bad certificate.
     */
    private fun listen(host: String, port: Int, known: (X509Certificate) -> Boolean, serve: (SSLSocket) -> Unit): ServerSocket {
        val tls = context(known).socketFactory
        val server = ServerSocket()
        server.reuseAddress = true
        server.bind(InetSocketAddress(InetAddress.getByName(host), port))
        listeners += thread(isDaemon = true) {
            while (!server.isClosed) {
                val plain = runCatching { server.accept() }.getOrNull() ?: break
                val socket = tls.createSocket(plain, "phone", plain.port, true) as SSLSocket
                socket.useClientMode = false
                socket.needClientAuth = true
                open += socket
                thread(isDaemon = true) { runCatching { socket.use(serve) }.onFailure { ends += it.stackTraceToString() } }
            }
        }
        return server
    }

    private fun InputStream.frame(): String {
        val size = read()
        if (size < 0) throw java.io.EOFException()
        return ByteArray(size).also { java.io.DataInputStream(this).readFully(it) }.hex()
    }

    private fun digest(phone: X509Certificate, nonce: String): String {
        val numbers = listOf(phone, own.certificate).flatMap {
            val key = it.publicKey as RSAPublicKey
            listOf(key.modulus.toString(16), "0" + key.publicExponent.toString(16))
        }
        return MessageDigest.getInstance("SHA-256").digest((numbers.joinToString("") + nonce).bytes()).hex()
    }

    /** A code this phone cannot tell from the TV's: only the TV refuses it. */
    fun plausible(phone: X509Certificate) = digest(phone, "0001").take(2) + "0001"

    private val setups = listen(host, setup, { true }) { socket ->
        val phone = socket.session.peerCertificates.first() as X509Certificate
        val connection = Connection(socket)
        for (answer in listOf("0802 10c801 5a00", "0802 10c801 a20108 12040803 1006 1802", "0802 10c801 fa0100")) {
            setupFrames += socket.inputStream.frame()
            connection.send(answer)
        }
        val secret = digest(phone, "beef")
        code.put(secret.take(2) + "beef")
        val said = socket.inputStream.frame()
        setupFrames += said
        if (said == "080210c801c202220a20$secret") {
            phones += phone
            connection.send("0802 10c801 ca0222 0a20 $secret")
        } else connection.send("0802 109203")
    }

    private val remotes = listen(host, keys, { it in phones }) { socket ->
        val connection = Connection(socket)
        connection.send("0a03 08ee04")
        val phone = " 1217 1801 220131 2a09 ${"atvremote".hex()} 3205 ${"1.0.0".hex()}"
        val said = socket.inputStream.frame()
        // The one that opens a link takes the TV's links too.
        val opens = said.startsWith("0a1c")
        assertEquals(((if (opens) "0a1c 08e204" else "0a1b 0862") + phone).filterNot { it == ' ' }, said)
        connection.send("1203 08ee04")
        assertEquals(if (opens) "120308e204" else "12020862", socket.inputStream.frame())
        connections.put(connection)
        while (true) received.put(socket.inputStream.frame())
    }

    val ports = WholeTv.Ports(remotes.localPort, setups.localPort)

    /**
     * A thread inside accept can still take one connection after its server closed, and the phone would wait on it for
     * as long as a silent TV: close only what is open once both have ended.
     */
    override fun close() {
        setups.close()
        remotes.close()
        listeners.forEach { it.join(20_000) }
        assertTrue("The TV still listens", listeners.none(Thread::isAlive))
        open.forEach { it.close() }
    }

    companion object {
        fun certificate(name: String): HeldCertificate = HeldCertificate.Builder().commonName(name).rsa2048().build()
        const val ON = "c202 02 0801"
        const val OFF = "c202 02 0800"
    }
}

/** The remote of the whole TV (#3145), against a TV on this machine. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class WholeTvTest {
    private class Keys : TvKeys {
        val held = ConcurrentHashMap<String, TvIdentity>()
        override fun create(name: String) = FakeTv.certificate("phone")
            .let { TvIdentity(it.keyPair.private, it.certificate) }.also { held[name] = it }
        override fun read(name: String) = held[name]
        override fun delete(name: String) { held.remove(name) }
        override fun clear() = held.clear()
    }

    private val sealing = KeyGenerator.getInstance("AES").generateKey()
    private val keys = Keys()
    private val told = LinkedBlockingQueue<JSONObject>()
    private val everything = CopyOnWriteArrayList<String>()
    private val nearby = CopyOnWriteArrayList<NearbyTv>()
    private lateinit var store: FinderStore
    private lateinit var tv: FakeTv
    private lateinit var whole: WholeTv
    private var wifi = true
    /** What the search says instead of the TVs it finds. */
    private var trouble: String? = null
    private var breaks: Exception? = null

    @Before fun pairedPhone() {
        store = FinderStore(RuntimeEnvironment.getApplication(), tvKeys = keys) { sealing }
        store.pair("home.secret")
        tv = FakeTv()
        nearby += NearbyTv("Sala", "127.0.0.1")
        whole = remote()
    }

    private fun remote(silence: Int = 16_000) =
        WholeTv(store.wholeTvs, keys, { found, failed ->
            breaks?.let { throw it }
            trouble?.let(failed) ?: nearby.forEach(found)
            Closeable {}
        }, { wifi },
            WholeTv.Times(retry = 20, slowest = 20, search = 20, silence = silence, linger = 50), tv.ports,
            link = { "https://fixture.test/abrir-na-tv#$it" }, mark = { "at-$it" }) { told.put(it); everything += it.toString() }

    @After fun close() {
        whole.shutdown()
        tv.close()
        store.signOut()
    }

    private fun act(action: String, vararg fields: Pair<String, String>) = whole.act(action, JSONObject(fields.toMap()))

    /** The next frame of [type] that says [value] in [field]. */
    private fun hear(type: String, field: String? = null, value: Any? = null): JSONObject {
        while (true) {
            val frame = requireNotNull(told.poll(20, TimeUnit.SECONDS)) { "Never heard $type $value, after $everything; the TV: ${tv.ends}" }
            if (frame.getString("type") == type && (field == null || frame.opt(field) == value)) return frame
        }
    }

    private fun <T : Any> LinkedBlockingQueue<T>.next(): T = requireNotNull(poll(20, TimeUnit.SECONDS)) { "Nothing came" }

    private fun askCode(): String {
        act("search")
        while (hear("nearby").getJSONArray("tvs").length() == 0) Unit
        act("pair", "tv" to "tv-1", "name" to "TV da sala", "service" to "Sala")
        hear("setup", "step", "code")
        return tv.code.next()
    }

    private fun setUp() {
        act("code", "code" to askCode())
        hear("setup", "step", "done")
    }

    private fun connected(state: String = FakeTv.ON): FakeTv.Connection {
        val connection = tv.connections.next()
        connection.send(state)
        hear("state", "state", "ready")
        return connection
    }

    /** The setup alone, whose failures [WholeTv] only tells as a TV that is away. */
    @Test fun provesTheCodeWasReadOnTheTv() {
        val phone = FakeTv.certificate("phone")
        WholeTvPairing(TvIdentity(phone.keyPair.private, phone.certificate), InetSocketAddress("127.0.0.1", tv.ports.setup)).use {
            it.start("Finder")
            val code = tv.code.next()
            assertFalse(it.finish("not hex"))
            assertTrue(it.finish(code))
            assertEquals(tv.own.certificate.pin(), it.pin)
        }
    }

    @Test fun setsTheTvUpOnceWithTheCodeOnItsScreen() {
        val code = askCode()
        // Its first byte is not the one the rest asks for: the phone tells, and the TV's code stays on the screen.
        val wrong = (if (code.startsWith("00")) "01" else "00") + code.drop(2)
        act("code", "code" to wrong)
        hear("setup", "step", "wrong")
        assertEquals("{}", store.wholeTvs.read().toString())
        act("code", "code" to code.uppercase())
        val list = hear("setups").getJSONArray("tvs")
        assertEquals("""[{"id":"tv-1","name":"TV da sala"}]""", list.toString())
        hear("setup", "step", "done")
        assertEquals(listOf(
            "080210c801" + "5213" + "0a09" + "atvremote".hex() + "1206" + "Finder".hex(),
            "080210c801" + "a20108" + "0a0408031006" + "1801",
            "080210c801" + "f20108" + "0a0408031006" + "1001",
        ), tv.setupFrames.take(3))
        assertEquals(1, keys.held.size)
        assertTrue(everything.none { it.contains(code, ignoreCase = true) || it.contains(wrong) })
    }

    /** Over the phone's own storage, where the other features keep their data too: the reports that wait, for one. */
    @Test fun opensOnAPhoneThatKeepsFailureReports() {
        store.waiting.watching(listOf("bruno"), false)
        store.waiting.keep(WaitingFailures.Login.HOUSEHOLD, listOf("bruno"), JSONObject().put("code", "playback"))
        act("list")
        assertEquals(0, hear("setups").getJSONArray("tvs").length())
        setUp()
        act("list")
        assertEquals(1, hear("setups").getJSONArray("tvs").length())
        act("open", "tv" to "tv-1")
        connected()
        store.waiting.watching(listOf("ana"), false)
        assertEquals(setOf("tv-1"), store.wholeTvs.read().keys().asSequence().toSet())
        assertEquals(listOf("playback"), store.waiting.prune().map { it.getJSONObject("report").getString("code") })
    }

    @Test fun startsOverWhenTheTvRefusesTheCode() {
        askCode()
        act("code", "code" to tv.plausible(keys.held.values.single().certificate))
        hear("setup", "step", "expired")
        assertEquals("{}", store.wholeTvs.read().toString())
        assertTrue(tv.phones.isEmpty())
        // The refused setup's key goes with it.
        setUp()
        assertEquals(1, keys.held.size)
    }

    @Test fun answersThePingsAndSendsEachPressOnce() {
        setUp()
        act("open", "tv" to "tv-1")
        val connection = connected()
        connection.send("42 04 0807 1001")
        assertEquals("4a020807", tv.received.next())
        connection.send("9203 06 3064 380a 4001")
        val volume = hear("volume")
        assertEquals(listOf(10, 100, true), listOf("level", "max", "muted").map(volume::get))
        val codes = mapOf("up" to 19, "down" to 20, "left" to 21, "right" to 22, "ok" to 23, "back" to 4, "home" to 3,
            "volume-up" to 24, "volume-down" to 25, "volume-mute" to 164, "power" to 26)
        for (key in codes.keys) act("key", "key" to key)
        for (code in codes.values) assertEquals(
            if (code < 128) "520408%02x1003".format(code) else "520508a4011003", tv.received.next())
        connection.send("42 04 0808 1001")
        assertEquals("4a020808", tv.received.next())
    }

    /** A TV that is receiving keys does not ping (#3145, seen on a TCL). */
    @Test fun staysConnectedWhileTheTvTakesKeysAndSaysNothing() {
        whole.shutdown()
        whole = remote(silence = 1_000)
        setUp()
        act("open", "tv" to "tv-1")
        val connection = connected()
        // The JDK's clock: Robolectric's stands still.
        val clock = java.time.Clock.systemUTC()
        val end = clock.millis() + 3_000
        while (clock.millis() < end) {
            act("key", "key" to "right")
            assertEquals("520408161003", tv.received.next())
        }
        connection.send("42 04 0807 1001")
        assertEquals("4a020807", tv.received.next())
        assertTrue(tv.connections.isEmpty())
        assertTrue(told.isEmpty())
    }

    @Test fun letsGoOfATvThatSaysNothingAfterAKey() {
        whole.shutdown()
        whole = remote(silence = 1_000)
        setUp()
        act("open", "tv" to "tv-1")
        connected()
        act("key", "key" to "right")
        assertEquals("520408161003", tv.received.next())
        // It took the key, and never pings: it closes nothing itself.
        hear("state", "state", "connecting")
        tv.connections.next()
    }

    @Test fun neverTurnsOnATvThatIsOff() {
        setUp()
        act("open", "tv" to "tv-1")
        val connection = connected(FakeTv.OFF)
        act("key", "key" to "power")
        hear("lost")
        connection.send("42 04 0807 1001")
        assertEquals("4a020807", tv.received.next())
    }

    @Test fun comesBackByItselfWithTheSameCertificate() {
        setUp()
        act("open", "tv" to "tv-1")
        connected().close()
        hear("state", "state", "connecting")
        connected()
        assertEquals(1, tv.phones.size)
        act("key", "key" to "ok")
        assertEquals("520408171003", tv.received.next())
    }

    @Test fun saysAKeyThatHadNowhereToGo() {
        setUp()
        act("key", "key" to "up")
        hear("lost")
    }

    @Test fun refusesAnotherTvAtTheSamePlace() {
        setUp()
        val ports = tv.ports
        tv.close()
        // It would take any phone: only the phone refuses.
        val other = FakeTv(keys = ports.keys, setup = ports.setup)
        other.phones += tv.phones
        tv = other
        act("open", "tv" to "tv-1")
        hear("state", "state", "changed")
        act("key", "key" to "ok")
        hear("lost")
        assertTrue(other.connections.isEmpty())
    }

    @Test fun findsTheTvAtItsNewAddress() {
        setUp()
        val old = tv
        old.close()
        tv = FakeTv("127.0.0.2", old.ports.keys, old.ports.setup, old.own)
        tv.phones += old.phones
        act("open", "tv" to "tv-1")
        hear("state", "state", "away")
        // Another TV of the house, and this one under another name.
        nearby.clear()
        nearby += listOf(NearbyTv("Quarto", "127.0.0.3"), NearbyTv("Sala (2)", "127.0.0.2"))
        connected()
    }

    @Test fun saysWhenThePhoneIsOnNoNetworkOfTheHouse() {
        setUp()
        tv.close()
        wifi = false
        act("open", "tv" to "tv-1")
        hear("state", "state", "no-wifi")
    }

    @Test fun asksForTheSetupAgainWhenTheTvForgotThePhone() {
        setUp()
        tv.phones.clear()
        act("open", "tv" to "tv-1")
        hear("state", "state", "unpaired")
        val before = keys.held.keys.toSet()
        setUp()
        connected()
        assertEquals(1, keys.held.size)
        assertNotEquals(before, keys.held.keys.toSet())
    }

    @Test fun forgetsTheTvWithItsKey() {
        setUp()
        act("open", "tv" to "tv-1")
        connected()
        act("forget", "tv" to "tv-1")
        assertEquals(0, hear("setups").getJSONArray("tvs").length())
        assertTrue(keys.held.isEmpty())
        act("key", "key" to "ok")
        hear("lost")
    }

    @Test fun leavingTheCasaErasesTheTvsAndLetsGoOfThem() {
        setUp()
        act("open", "tv" to "tv-1")
        connected()
        store.signOut()
        assertTrue(keys.held.isEmpty())
        assertEquals("{}", store.wholeTvs.read().toString())
        assertEquals(0, hear("setups").getJSONArray("tvs").length())
        act("key", "key" to "ok")
        hear("lost")
        store.pair("other.secret")
        assertEquals("{}", store.wholeTvs.read().toString())
        // A grant the server ended leaves nothing either.
        setUp()
        store.revoke("other.secret")
        assertTrue(keys.held.isEmpty())
        assertEquals("{}", store.wholeTvs.read().toString())
    }

    // Finder opened on a TV where it is closed (#4924).

    private val link = "d205" + run {
        val url = "https://fixture.test/abrir-na-tv#uma-vez".hex()
        val inner = "0a%02x".format(url.length / 2) + url
        "%02x".format(inner.length / 2) + inner
    }
    private fun launch(tv: String = "tv-1") = act("launch", "tv" to tv, "code" to "uma-vez")

    @Test fun opensFinderByItsLinkAndLetsGoOfTheTv() {
        setUp()
        launch()
        tv.connections.next().send(FakeTv.ON)
        assertEquals(link, tv.received.next())
        hear("launch", "step", "sent")
        // It is no remote: nothing of it stays connected, and the one of the whole TV never hears of it.
        assertTrue(everything.none { "\"state\"" in it })
        assertTrue(everything.none { "uma-vez" in it })
    }

    @Test fun wakesATvThatIsOffAndNeverTurnsOffOneThatIsOn() {
        setUp()
        launch()
        tv.connections.next().send(FakeTv.OFF)
        assertEquals("520508e0011003", tv.received.next())
        assertEquals(link, tv.received.next())
    }

    @Test fun opensNothingOnATvWithAnotherCertificate() {
        setUp()
        val ports = tv.ports
        tv.close()
        val other = FakeTv(keys = ports.keys, setup = ports.setup)
        other.phones += tv.phones
        tv = other
        launch()
        hear("launch", "step", "changed")
        assertTrue(other.connections.isEmpty())
    }

    @Test fun saysWhyItDidNotReachTheTv() {
        setUp()
        tv.phones.clear()
        launch()
        hear("launch", "step", "unpaired")
        tv.close()
        launch()
        hear("launch", "step", "away")
        wifi = false
        launch()
        hear("launch", "step", "no-wifi")
        launch("tv-2")
        hear("launch", "step", "unpaired")
    }

    @Test fun theTvThatOpenedTakesTheSetupOverWithItsCertificateAndKey() {
        setUp()
        val old = store.wholeTvs.read().getJSONObject("tv-1").toString()
        act("tie", "from" to "tv-1", "tv" to "finder-9", "name" to "Sala nova")
        assertEquals("""[{"id":"finder-9","name":"Sala nova"}]""", hear("setups").getJSONArray("tvs").toString())
        val now = store.wholeTvs.read().getJSONObject("finder-9")
        assertEquals(JSONObject(old).getString("pin"), now.getString("pin"))
        assertEquals(1, keys.held.size)
        launch("finder-9")
        tv.connections.next().send(FakeTv.ON)
        assertEquals(link, tv.received.next())
        // Undone on the phone, its key goes and it opens nothing more.
        act("forget", "tv" to "finder-9")
        assertEquals(0, hear("setups").getJSONArray("tvs").length())
        assertTrue(keys.held.isEmpty())
        launch("finder-9")
        hear("launch", "step", "unpaired")
    }

    @Test fun theListSaysTheSetupOfEachTvAndWhereItIs() {
        nearby += NearbyTv("Quarto", "127.0.0.9")
        setUp()
        told.clear()
        act("search")
        fun near() = hear("nearby").getJSONArray("near")
        assertEquals(0, near().length())
        assertEquals("""[{"service":"Sala","near":"at-127.0.0.1","tv":"tv-1","name":"TV da sala"}]""", near().toString())
        assertEquals("""{"service":"Quarto","near":"at-127.0.0.9"}""", near().getJSONObject(1).toString())
    }

    @Test fun saysWhenThePhoneCannotLook() {
        for (word in listOf("denied", "failed")) {
            trouble = word
            act("search")
            hear("nearby", "trouble", word)
        }
        trouble = null
        // Android refuses it by this too, without the permission of the local network.
        breaks = SecurityException("of 192.0.2.7")
        act("search")
        hear("nearby", "trouble", "denied")
        breaks = IllegalArgumentException("of 192.0.2.7")
        act("search")
        hear("nearby", "trouble", "failed")
        assertTrue("search: IllegalArgumentException" in logged())
        breaks = null
        wifi = false
        act("search")
        hear("nearby", "trouble", "no-wifi")
    }

    @Test fun onlyAndroidsRefusalOfThePermissionSaysSo() {
        // NsdManager's own numbers: FAILURE_PERMISSION_DENIED came with Android 17.
        assertEquals("denied", searchTrouble(7))
        for (error in listOf(0, 3, 4)) assertEquals("failed", searchTrouble(error))
    }

    /** What the log of the whole TV has, which never says where a TV is or its code. */
    private fun logged() = org.robolectric.shadows.ShadowLog.getLogsForTag("FinderWholeTv").map { it.msg }
        .onEach { assertFalse(it, "192.0.2.7" in it || "127.0.0.1" in it || "uma-vez" in it) }

    @Test fun aLaunchThatBreaksLeavesItsKindInTheLog() {
        setUp()
        breaks = IllegalStateException("of 192.0.2.7")
        tv.close()
        launch()
        hear("launch", "step", "away")
        assertTrue(logged().toString(), "search: IllegalStateException" in logged())
        assertTrue(logged().toString(), logged().any { it.startsWith("connection: ") })
    }

    @Test fun aSetupThatDoesNotStartLeavesItsKindInTheLog() {
        act("search")
        while (hear("nearby").getJSONArray("tvs").length() == 0) Unit
        tv.close()
        act("pair", "tv" to "tv-1", "name" to "TV da sala", "service" to "Sala")
        hear("setup", "step", "away")
        assertTrue(logged().toString(), logged().any { it.startsWith("setup: ") })
    }
}
