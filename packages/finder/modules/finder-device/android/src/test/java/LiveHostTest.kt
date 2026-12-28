package cloud.temestudo.finder

import android.app.Application
import android.os.Looper
import java.io.File
import java.time.Duration
import javax.crypto.KeyGenerator
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The TV's connection to its phones (#3035), against a server the test plays. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LiveHostTest {
    private class Connection(val listener: WebSocketListener) : WebSocket {
        val sent = mutableListOf<JSONObject>()
        var ended = false
        override fun request(): Request = error("Unused")
        override fun queueSize() = 0L
        override fun send(text: String) = sent.add(JSONObject(text))
        override fun send(bytes: okio.ByteString) = false
        override fun close(code: Int, reason: String?) = false
        override fun cancel() { ended = true }
    }

    private val app get() = RuntimeEnvironment.getApplication()
    private val key = KeyGenerator.getInstance("AES").generateKey()
    private lateinit var store: FinderStore
    private val connections = mutableListOf<Connection>()
    private val told = mutableListOf<JSONObject>()
    private var now = 0L
    private lateinit var host: LiveHost
    private var addresses = emptyList<String>()
    /** What the site answers to this TV's own token. */
    private var answer = 200
    private val factory = object : WebSocket.Factory {
        override fun newWebSocket(request: Request, listener: WebSocketListener): WebSocket {
            assertEquals("Bearer home.secret", request.header("Authorization"))
            return Connection(listener).also { connections.add(it) }
        }
    }

    @Before fun pairedTv() {
        store = FinderStore(app) { key }
        store.pair("home.secret")
        host = LiveHost(app, { store }, factory, { store.revokeIfRejected(it, answer) }, { told.add(it) }, { now }, addresses = { addresses })
    }

    @After fun signOut() {
        FinderStore.Refused.listener = null
        store.signOut()
    }

    private fun later(seconds: Long = 0) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(seconds))
    private fun server(frame: String) {
        connections.last().let { it.listener.onMessage(it, frame) }
        later()
    }
    private fun closed(code: Int) {
        connections.last().let { it.listener.onClosing(it, code, "") }
        later()
    }
    private fun phones(connected: Boolean) = """"remotes":[{"id":"p1","name":"Celular da Iara","connected":$connected}]"""

    private class Player : LiveHost.Viewing {
        val received = mutableListOf<JSONObject>()
        override val attendees = JSONArray(listOf("iara", "teo"))
        override var closing = false
        override fun receive(frame: JSONObject) { received.add(frame) }
        fun types() = received.map { it.getString("type") }
    }

    @Test fun theConnectionLastsWhileFinderIsOnTheScreen() {
        assertTrue(connections.isEmpty())
        host.onScreen(true)
        val first = connections.single()
        first.listener.onOpen(first, okhttp3.Response.Builder().request(Request.Builder().url("$ORIGIN/").build())
            .protocol(okhttp3.Protocol.HTTP_1_1).code(101).message("").build())
        later()
        // packages/finder/tv-accepts-golden.json, which the web's live.ts and remote-panels.ts follow too.
        val golden = JSONObject(listOf("../../../tv-accepts-golden.json", "packages/finder/tv-accepts-golden.json").map(::File)
            .first { it.exists() }.readText())
        assertEquals(golden.getJSONArray("panels").toString(), JSONArray(RemotePanels.NAMES).toString())
        assertEquals("""{"type":"open","household":"home","accepts":${golden.getJSONArray("accepts")}}""", first.sent.single().toString())
        server("""{"type":"opened","id":"tv",${phones(false)}}""")
        assertEquals(listOf(Remote("p1", "Celular da Iara", false)), host.remotes)
        host.onScreen(false)
        assertTrue(first.ended)
        later(120)
        assertEquals(1, connections.size)
        host.onScreen(true)
        assertEquals(2, connections.size)
    }

    @Test fun aLostConnectionComesBackByItselfLessAndLessOften() {
        host.onScreen(true)
        closed(4000)
        later(2)
        assertEquals(1, connections.size)
        later(1)
        assertEquals(2, connections.size)
        closed(4000)
        later(5)
        assertEquals(2, connections.size)
        later(1)
        assertEquals(3, connections.size)
        // The server answered: the next loss starts over.
        server("""{"type":"opened","id":"tv","remotes":[]}""")
        closed(1006)
        later(3)
        assertEquals(4, connections.size)
    }

    @Test fun aRevokedTvConnectsAgainOnlyAfterItSignsIn() {
        var left = 0
        FinderStore.Refused.listener = { left++ }
        var film = true
        checkNotNull(store.monitor("home.secret", JSONObject()) { film = false })
        answer = 401
        host.onScreen(true)
        closed(1008)
        // The film it plays and the pages hear it with the connection, not at the next save.
        assertNull(store.deviceToken())
        assertFalse(film)
        assertEquals(1, left)
        later(120)
        assertEquals(1, connections.size)
        store.pair("home.secret")
        host.signedIn()
        assertEquals(2, connections.size)
    }

    /** A timeout answers nothing, and is no answer of the site either (0 here). */
    @Test fun onlyTheSitesRefusalTakesTheTvOut() {
        var left = 0
        FinderStore.Refused.listener = { left++ }
        var film = true
        checkNotNull(store.monitor("home.secret", JSONObject()) { film = false }).use {
            host.onScreen(true)
            for ((n, status) in listOf(200, 0, 403, 429, 500, 503).withIndex()) {
                answer = status
                closed(1008)
                assertEquals("$status", "home.secret", store.deviceToken())
                assertEquals(n + 1, connections.size)
                later(60)
                // It connects again by itself: a restart of the server is over by then.
                assertEquals(n + 2, connections.size)
            }
        }
        assertTrue(film)
        assertEquals(0, left)
    }

    @Test fun thePlayerBorrowsTheConnection() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val player = Player()
        host.attach(player)
        assertEquals("""{"type":"viewing","attendees":["iara","teo"]}""", connections.last().sent.last().toString())
        server("""{"type":"pause","generation":1,"sample":2}""")
        assertEquals(listOf("pause"), player.types())
        // A new connection announces it again, and the phones show as gone meanwhile.
        closed(4000)
        assertFalse(host.remotes.single().connected)
        assertEquals("remotes", player.types().last())
        later(3)
        host.report(player, JSONObject().put("type", "ready"))
        assertTrue(connections.last().sent.isEmpty())
        server("""{"type":"opened","id":"tv",${phones(false)}}""")
        assertEquals("viewing", connections.last().sent.single().getString("type"))
        // The player that took its place keeps the connection.
        val next = Player()
        host.attach(next)
        host.detach(player)
        assertEquals(2, connections.last().sent.size)
        host.detach(next)
        assertEquals("[]", connections.last().sent.last().getJSONArray("attendees").toString())
    }

    @Test fun aPageAsksOnlyForTheCodeAndToForgetAPhone() {
        host.onScreen(true)
        host.page("open", "")
        assertEquals("closed", told.last().getString("type"))
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        host.page("open", "")
        assertEquals("opened", told.last().getString("type"))
        host.page("send", """{"type":"invite"}""")
        host.page("send", """{"type":"forget","remote":"p1","more":"no"}""")
        host.page("send", """{"type":"viewing","attendees":["iara"]}""")
        // Where the TV is goes out on its own, for the phone that is connected.
        val asked = connections.last().sent.map { it.toString() }.filterNot { "\"screen\"" in it }
        assertEquals(listOf("""{"type":"invite"}""", """{"type":"forget","remote":"p1"}"""), asked)
        server("""{"type":"invite","code":"ABCDEFGH","url":"https://elsewhere.example/controle?codigo=ABCDEFGH","expiresIn":300}""")
        assertEquals("opened", told.last().getString("type"))
    }

    @Test fun aSpentCodeIsToldToThePageAndThePlayer() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv","remotes":[]}""")
        val player = Player()
        host.attach(player)
        val claimed = """{"type":"claimed","code":"ABCDEFGH","name":"Celular da Iara"}"""
        server(claimed)
        assertEquals(claimed, told.last().toString())
        assertEquals(claimed, player.received.last().toString())
        assertFalse(host.busy())
    }

    @Test fun aConnectionThatEndsSaysWhy() {
        val ends = mutableListOf<JSONObject>()
        val socket = LiveSocket(store, factory, {}) { ends.add(it) }
        for (code in listOf(1008, 4001, 4002, 4000)) {
            socket.connect("home.secret", """{"type":"open","household":"home"}""")
            closed(code)
        }
        val reasons = listOf("revoked", "forgotten", "taken")
        assertEquals(listOf(listOf("revoked"), listOf("forgotten"), listOf("taken"), emptyList()),
            ends.map { end -> reasons.filter { end.optBoolean(it) } })
    }

    @Test fun aTitleGoesToThePagesAndNeverOverAnOpenPlayer() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val title = """{"type":"title","film":"tt9000101","chooser":"iara","controller":"p1"}"""
        server(title)
        assertEquals(title, told.last().toString())
        assertTrue(host.busy())
        host.page("send", """{"type":"title","controller":"p1","answer":"opening","more":"no"}""")
        assertEquals("""{"type":"title","controller":"p1","answer":"opening"}""", connections.last().sent.last().toString())
        val player = Player()
        host.attach(player)
        val heard = told.size
        server(title)
        assertEquals(heard, told.size)
        assertTrue(player.received.isEmpty())
        assertEquals("busy", connections.last().sent.last().getString("answer"))
    }

    @Test fun aTitleItsSenderConfirmedGoesToTheOpenPlayerAndToThePagesOnceThatCloses() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val title = """{"type":"title","replace":true,"film":"tt9000101","chooser":"iara","controller":"p1"}"""
        val player = Player()
        host.attach(player)
        val heard = told.size
        server(title)
        assertEquals(title, player.received.last().toString())
        assertEquals(heard, told.size)
        player.closing = true
        server(title)
        assertEquals(1, player.types().count { it == "title" })
        assertEquals(title, told.last().toString())
    }

    @Test fun thePhoneThatSentATitleHearsThatAnotherTookItsPlace() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        host.replaced(JSONObject("""{"type":"title","film":"tt9050703","episodeId":"tt9050733","season":2,"episode":1,
            "position":9000,"chooser":"iara","controller":"p1"}"""))
        assertEquals("""{"type":"replaced","controller":"p1","film":"tt9050703","episodeId":"tt9050733","season":2,"episode":1}""",
            connections.last().sent.last().toString())
        val sent = connections.last().sent.size
        // One from before the phones had a name here.
        host.replaced(JSONObject("""{"type":"title","film":"tt9000101"}"""))
        assertEquals(sent, connections.last().sent.size)
    }

    private val waitingTitle = """{"type":"title","wait":true,"film":"tt9000101","position":9000,"chooser":"iara","controller":"p1"}"""
    private fun answers() = connections.last().sent.filter { it.getString("type") == "title" }.map { it.getString("answer") }

    @Test fun aTitleWaitsForSomeoneToBeChosenAndThenGoesToThePages() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val heard = told.size
        server(waitingTitle)
        assertEquals(listOf("waiting"), answers())
        assertEquals(heard, told.size)
        later(119)
        host.page("chosen", "yes")
        assertEquals("""{"type":"title","film":"tt9000101","position":9000,"chooser":"iara","controller":"p1"}""", told.last().toString())
        // Once, and never again.
        host.page("chosen", "")
        host.page("chosen", "yes")
        later(300)
        assertEquals(heard + 1, told.size)
        assertEquals(listOf("waiting"), answers())
        // With someone chosen it goes at once.
        server(waitingTitle)
        assertEquals(heard + 2, told.size)
        assertEquals(listOf("waiting"), answers())
    }

    @Test fun aTitleNobodyIsChosenForGoesAfterAWhileAndItsPhoneHearsIt() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        server(waitingTitle)
        val heard = told.size
        later(120)
        assertEquals(listOf("waiting", "nobody"), answers())
        host.page("chosen", "yes")
        assertEquals(heard, told.size)
    }

    @Test fun aWaitingTitleGoesWhenAnotherStartsOrItsPhoneLeaves() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val gone = mapOf<String, () -> Unit>(
            "another title" to { server("""{"type":"title","replace":true,"film":"tt9000102","chooser":"iara","controller":"p2"}""") },
            "a player" to { Player().let { host.attach(it); host.detach(it) } },
            "its phone" to { server("""{"type":"remotes",${phones(false)}}""") },
            "the connection" to { closed(1006); later(3); server("""{"type":"opened","id":"tv",${phones(true)}}""") },
        )
        for ((what, leave) in gone) {
            server(waitingTitle)
            leave()
            val heard = told.size
            host.page("chosen", "yes")
            assertEquals(what, heard, told.size)
            later(300)
            assertFalse(what, "nobody" in answers())
            host.page("chosen", "")
        }
    }

    /** It is what the TV is opening, so its place is asked for as a playing one's (#4921). */
    @Test fun anotherPhoneIsAskedBeforeItTakesThePlaceOfAWaitingTitle() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val replaced = { connections.last().sent.filter { it.getString("type") == "replaced" }.map { it.getString("controller") } }
        val other = """{"type":"title","wait":true,"film":"tt9000102","chooser":"iara","controller":"p2"}"""
        server(waitingTitle)
        later(60)
        server(other)
        assertEquals(listOf("waiting", "busy"), answers())
        assertEquals(emptyList<String>(), replaced())
        // The one that waited goes on from the time it had.
        later(60)
        assertEquals(listOf("waiting", "busy", "nobody"), answers())
        server(waitingTitle)
        server(other.replace("{\"type\"", "{\"replace\":true,\"type\""))
        assertEquals(listOf("waiting", "waiting"), answers().drop(3))
        assertEquals(listOf("p1"), replaced())
        host.page("chosen", "yes")
        assertEquals("tt9000102", told.last().getString("film"))
    }

    @Test fun thePhoneOfTheWaitingTitleIsAskedOnlyForAnotherTitle() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        server(waitingTitle)
        server(waitingTitle.replace("9000,", "12000,"))
        assertEquals(listOf("waiting", "waiting"), answers())
        server(waitingTitle.replace("tt9000101", "tt9000102"))
        assertEquals(listOf("waiting", "waiting", "busy"), answers())
        assertTrue(connections.last().sent.none { it.getString("type") == "replaced" })
        host.page("chosen", "yes")
        assertEquals("tt9000101", told.last().getString("film"))
        assertEquals(12_000, told.last().getInt("position"))
    }

    @Test fun theCodeOfAPhonesLinkGoesBackOnceAsSoonAsTheServerListens() {
        val calls = { connections.flatMap { it.sent }.filter { it.getString("type") == "called" }.map { it.getString("code") } }
        host.called("a".repeat(22))
        host.onScreen(true)
        assertEquals(emptyList<String>(), calls())
        server("""{"type":"opened","id":"tv","remotes":[]}""")
        assertEquals(listOf("a".repeat(22)), calls())
        closed(1006)
        later(3)
        server("""{"type":"opened","id":"tv","remotes":[]}""")
        assertEquals(1, calls().size)
        // Already open.
        host.called("b".repeat(22))
        assertEquals(listOf("a".repeat(22), "b".repeat(22)), calls())
        // One the server has forgotten by now.
        host.onScreen(false)
        host.called("c".repeat(22))
        now += 60_000
        host.onScreen(true)
        server("""{"type":"opened","id":"tv","remotes":[]}""")
        assertEquals(2, calls().size)
    }

    @Test fun theTvSaysWhereItIsByAMarkOfItsCasaAndNeverByItsAddress() {
        addresses = listOf("192.0.2.7")
        host.onScreen(true)
        connections.last().let { it.listener.onOpen(it, okhttp3.Response.Builder().request(Request.Builder().url("$ORIGIN/").build())
            .protocol(okhttp3.Protocol.HTTP_1_1).code(101).message("").build()) }
        later()
        val hello = connections.last().sent.single()
        // printf 'home|192.0.2.7' | sha256sum | cut -c1-16
        assertEquals("""["c1f9f739a8f57cb4"]""", hello.getJSONArray("near").toString())
        assertFalse("192.0.2.7" in hello.toString())
    }

    @Test fun aTitleOnThePhoneClosesThePlayerAndWithNoneTheTvSaysSoAtOnce() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val here = """{"type":"here","film":"tt9000101","controller":"p1"}"""
        server(here)
        assertEquals("""{"type":"here","controller":"p1"}""", connections.last().sent.last().toString())
        val player = Player()
        host.attach(player)
        val sent = connections.last().sent.size
        server(here)
        assertEquals(here, player.received.last().toString())
        assertEquals(sent, connections.last().sent.size)
    }

    @Test fun onlyARecentCommandHoldsAnUpdate() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        assertFalse(host.busy())
        server("""{"type":"pause","generation":1,"sample":2}""")
        assertTrue(host.busy())
        now += 5 * 60_000
        assertFalse(host.busy())
    }

    @Test fun aRemotesKeyNeverReachesThePlayersCommandsAndHoldsAnUpdate() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv",${phones(true)}}""")
        val player = Player()
        host.attach(player)
        server("""{"type":"key","key":"home","action":"down"}""")
        server("""{"type":"text","value":"1234"}""")
        assertTrue(player.received.isEmpty())
        assertTrue(host.busy())
        assertTrue(connections.last().sent.none { "1234" in it.toString() })
    }

    @Test fun aReportTooLongForTheServerGoesWithoutTheNames() {
        host.onScreen(true)
        server("""{"type":"opened","id":"tv","remotes":[]}""")
        val player = Player()
        host.attach(player)
        val names = JSONArray(List(60) { "Português do Brasil, legenda ${it + 1} para surdos" })
        host.report(player, JSONObject().put("type", "state").put("subtitles", JSONArray(listOf(1))).put("subtitleNames", names))
        assertFalse(connections.last().sent.last().has("subtitleNames"))
        host.report(player, JSONObject().put("type", "state").put("subtitleNames", JSONArray(listOf("Português"))))
        assertTrue(connections.last().sent.last().has("subtitleNames"))
    }
}
