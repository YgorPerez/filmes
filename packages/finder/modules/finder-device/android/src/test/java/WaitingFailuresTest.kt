package cloud.temestudo.finder

import android.app.ActivityManager
import android.app.Application
import android.app.ApplicationExitInfo
import java.io.IOException
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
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
import org.robolectric.shadows.ShadowActivityManager

/** The Relatórios de falha made with no connection, and what closed the app, on the phone and on the TV (#2935). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class WaitingFailuresTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val key = javax.crypto.KeyGenerator.getInstance("AES").generateKey()
    private val store by lazy { FinderStore(app) { key }.also { it.pair("casa.token") } }
    /** The app closed and opened again: only what is on the disk is left. */
    private fun reopened() = FinderStore(app) { key }

    private var online = true
    private var automatic = """{"automatic":true}"""
    private var status = 204
    private var asked = 200
    private val sent = mutableListOf<JSONObject>()
    private val bearers = mutableListOf<String?>()
    private val client = OkHttpClient.Builder().addInterceptor { chain ->
        if (!online) throw IOException("offline")
        val request = chain.request()
        if (request.method == "POST") {
            bearers += request.header("Authorization")
            sent += JSONObject(okio.Buffer().also { request.body!!.writeTo(it) }.readUtf8())
        }
        Response.Builder().request(request).protocol(Protocol.HTTP_1_1).message("fixture")
            .code(if (request.method == "GET") asked else status).body(automatic.toResponseBody()).build()
    }.build()

    private fun failures(from: FinderStore = store) = FinderRequests(client, from).failures
    private fun fail(code: String, person: String = "bruno") = failures().tell(app, Viewers("casa.token", listOf(person)),
        JSONObject().put("operation", "playback").put("code", code).put("film", "tt9000101"))
    private fun flush(from: FinderStore = reopened(), account: String? = null) = from.waiting.flush(failures(from)) {
        when (it) {
            WaitingFailures.Login.HOUSEHOLD -> from.deviceToken()
            WaitingFailures.Login.ACCOUNT -> account
            WaitingFailures.Login.GUEST -> null
        }
    }
    private fun codes() = sent.map { it.getJSONObject("report").getString("code") }

    private val before = Thread.getDefaultUncaughtExceptionHandler()
    @Before fun start() { ShadowActivityManager.reset() }
    @After fun restore() = Thread.setDefaultUncaughtExceptionHandler(before)

    @Test fun oneMadeOfflineLeavesOnceThereIsANetworkAndOnlyOnce() {
        online = false
        repeat(3) { assertEquals(FailureReports.Answer.LATER, fail("media_stalled")) }
        flush()
        assertEquals(emptyList<String>(), codes())
        online = true
        flush()
        flush()
        val report = sent.single().getJSONObject("report")
        assertEquals("""["bruno"]""", sent.single().getJSONArray("watchers").toString())
        assertEquals("media_stalled", report.getString("code"))
        assertEquals("phone", report.getString("client"))
        assertEquals(3, report.getInt("times"))
        assertTrue(report.getLong("waited") >= 0)
        assertEquals(listOf<String?>("Bearer casa.token"), bearers)
    }

    @Test fun aSlowScreenIsAnotherByItsRoute() {
        online = false
        listOf("/voce", "/explorar", "/voce").forEach {
            failures().tell(app, Viewers("casa.token", listOf("bruno")), JSONObject().put("operation", "page").put("code", "slow")
                .put("route", it).put("took", 4200))
        }
        online = true
        flush()
        assertEquals(listOf("/voce" to 2, "/explorar" to 0),
            sent.map { it.getJSONObject("report") }.map { it.getString("route") to it.optInt("times") })
        assertEquals(4200, sent.first().getJSONObject("report").getInt("took"))
    }

    @Test fun aLowFpsScreenIsAnotherByItsRoute() {
        online = false
        val fps = JSONObject().put("low", 18.5).put("mean", 48).put("worst", 70).put("ms", 2000)
        listOf("/voce", "/explorar", "/voce").forEach {
            failures().tell(app, Viewers("casa.token", listOf("bruno")), JSONObject().put("operation", "page").put("code", "low_fps")
                .put("route", it).put("fps", fps))
        }
        online = true
        flush()
        assertEquals(listOf("/voce" to 2, "/explorar" to 0),
            sent.map { it.getJSONObject("report") }.map { it.getString("route") to it.optInt("times") })
    }

    @Test fun theServersLimitKeepsThemForLaterAndTheDeviceKeepsTheNewest20() {
        status = 429
        repeat(25) { fail("code_$it") }
        sent.clear()
        flush()
        assertEquals(listOf("code_5"), codes())
        status = 204
        sent.clear()
        flush()
        assertEquals((5..24).map { "code_$it" }, codes())
    }

    @Test fun oneThatWaitedDoesNotLeaveAfterSheTurnedThemOff() {
        online = false
        fail("no_source")
        online = true
        automatic = """{"automatic":false}"""
        flush()
        automatic = """{"automatic":true}"""
        flush()
        assertEquals(emptyList<String>(), codes())
    }

    @Test fun whatFailsOfflineWhileTheyAreOffIsNotKeptForWhenSheTurnsThemOn() {
        online = false
        fail("no_source")
        store.waiting.leave(listOf("bruno"), false)
        fail("media_stalled")
        fail("media_silent", person = "iara")
        online = true
        store.waiting.leave(listOf("bruno"), true)
        flush()
        assertEquals(listOf("media_silent"), codes())
    }

    @Test fun hersWaitsWhenHerLoginCannotBeRenewedInsteadOfLeavingAsAVisitors() {
        DeviceRecords(app) { key }.write(DeviceRecord.PERSONAL, """{"client":"phone","opens":true}""")
        val hers = Viewers(null, emptyList(), WaitingFailures.Login.ACCOUNT)
        assertEquals(FailureReports.Answer.LATER, failures().tell(app, hers, JSONObject().put("code", "render")))
        assertEquals(emptyList<String>(), codes())
        flush(account = "conta")
        assertEquals(listOf<String?>("Bearer conta"), bearers)
    }

    /** A deploy, or the sign-in page of a hotel's network. */
    @Test fun noAnswerIsNotANo() {
        automatic = "<html>"
        assertEquals(FailureReports.Answer.LATER, fail("no_source"))
        automatic = """{"automatic":true}"""
        flush()
        assertEquals(listOf("no_source"), codes())
    }

    @Test fun thoseOfALoginThatEndedAreDeleted() {
        val records = DeviceRecords(app) { key }
        fun signIn(client: String) = records.write(DeviceRecord.PERSONAL, """{"client":"$client","opens":true}""")
        online = false
        fail("of_the_casa")
        store.waiting.keep(WaitingFailures.Login.ACCOUNT, emptyList(), JSONObject().put("code", "of_the_conta"))
        signIn("first")
        store.waiting.keep(WaitingFailures.Login.ACCOUNT, emptyList(), JSONObject().put("code", "of_the_first"))
        signIn("second")
        store.revoke("casa.token")
        store.pair("another.token")
        assertEquals(emptyList<JSONObject>(), store.waiting.prune())
        online = true
        flush(account = "token")
        assertEquals(emptyList<String>(), codes())
    }

    @Test fun signingOutOfHerContaDeletesHersAtOnce() {
        val records = DeviceRecords(app) { key }
        online = false
        fail("of_the_casa")
        records.write(DeviceRecord.PERSONAL, """{"client":"phone","refresh":"r","access":"a","expires":0,"opens":true}""")
        store.waiting.keep(WaitingFailures.Login.ACCOUNT, emptyList(), JSONObject().put("code", "hers"))
        PersonalAccount(client, records).signOut()
        assertFalse(records.read(DeviceRecord.WAITING_FAILURES)!!.contains("hers"))
        online = true
        flush(account = "a")
        assertEquals(listOf("of_the_casa"), codes())
    }

    /** The server could not read her switch (#2923). */
    @Test fun aServerThatCannotTellDeletesNothing() {
        asked = 503
        assertEquals(FailureReports.Answer.LATER, fail("no_source"))
        flush()
        asked = 200
        flush()
        assertEquals(listOf("no_source"), codes())
    }

    @Test fun nothingIsToldWhileAFileOfHerOwnPlays() {
        AppCrashes.collect(app)
        val play = org.robolectric.Robolectric.buildActivity(SuppliedActivity::class.java,
            android.content.Intent().setData(android.net.Uri.parse("https://private.test/video.mp4"))).create()
        assertTrue("Android still closes the app", crash(IllegalStateException()))
        assertEquals(FailureReports.Answer.REFUSED, fail("no_source"))
        ended(ApplicationExitInfo.REASON_CRASH_NATIVE, byteArrayOf(), after = 0)
        assertEquals(emptyList<JSONObject>(), AppCrashes.collect(app))
        play.destroy()
        assertEquals(emptyList<String>(), codes())
        crash(IllegalStateException())
        assertEquals("illegal_state_exception", AppCrashes.collect(app).single().getString("code"))
    }

    private fun crash(error: Throwable): Boolean {
        var closed = false
        Thread.setDefaultUncaughtExceptionHandler { _, _ -> closed = true }
        AppCrashes.watch(app)
        Thread.getDefaultUncaughtExceptionHandler()!!.uncaughtException(Thread.currentThread(), error)
        return closed
    }

    private fun places(report: JSONObject) = report.getJSONArray("stack").everyString()

    @Test fun aCrashIsToldOnTheNextOpeningWithItsPlaceAndNotItsWords() {
        val error = RuntimeException("tt9000101", IllegalStateException("https://private.test/?token=1"))
        assertTrue("Android still closes the app", crash(error))
        val crash = AppCrashes.collect(app).single()
        assertEquals("crash", crash.getString("operation"))
        assertEquals("illegal_state_exception", crash.getString("code"))
        assertTrue(places(crash).toString(), places(crash).first().matches(
            Regex("cloud\\.temestudo\\.finder\\.WaitingFailuresTest\\.\\w+\\(WaitingFailuresTest\\.kt:\\d+\\)")))
        assertFalse(crash.toString().contains("private") || crash.toString().contains("tt9000101"))
        assertEquals(emptyList<JSONObject>(), AppCrashes.collect(app))
    }

    /** Falha 82: a closed pool fills the top with its own lines, and what gave it the work is under them. */
    @Test fun aCrashInsideJavaNamesTheLibraryAndOursThatLedThere() {
        fun at(type: String, method: String) = StackTraceElement(type, method, type.substringAfterLast('.') + ".java", 1)
        val pool = "java.util.concurrent.ThreadPoolExecutor"
        val system = listOf(at("$pool\$AbortPolicy", "rejectedExecution"), at(pool, "reject"), at(pool, "execute"))
        val under = listOf(at("android.os.Handler", "dispatchMessage"), at("com.android.internal.os.ZygoteInit", "main"))
        val library = (1..5).map { at("androidx.media3.common.util.Library", "step$it") }
        val ours = at("cloud.temestudo.finder.ViewingActivity", "onStop")
        crash(java.util.concurrent.RejectedExecutionException().apply {
            stackTrace = (system + under + library + ours + under).toTypedArray()
        })
        assertEquals((system + library.take(3) + ours).map { it.toString() }, places(AppCrashes.collect(app).single()))
    }

    /** React Native throws the screens' error again on the native side. */
    @Test fun anErrorOfTheScreensIsToldOnce() {
        val again = com.facebook.react.common.JavascriptException("TypeError: Ana, stack:\nrender@1:89\nanonymous@1:1199\n")
        AppCrashes.running("finder-1107.js")
        crash(RuntimeException(again))
        val alone = AppCrashes.collect(app).single()
        assertEquals("type_error", alone.getString("code"))
        assertEquals(listOf("finder-1107.js:1:90", "finder-1107.js:1:1200"), places(alone))
        AppCrashes.screens(app, JSONObject().put("code", "range_error"))
        crash(again)
        assertEquals("range_error", AppCrashes.collect(app).single().getString("code"))
    }

    private fun ended(reason: Int, trace: ByteArray, after: Long = 1000) = shadowOf(app.getSystemService(ActivityManager::class.java))
        .addApplicationExitInfo(ShadowActivityManager.ApplicationExitInfoBuilder.newBuilder().setReason(reason)
            .setTimestamp(System.currentTimeMillis() + after).setTraceInputStream(trace.inputStream()).build())

    @Test fun whatOnlyTheSystemSawIsToldToo() {
        ended(ApplicationExitInfo.REASON_CRASH_NATIVE, byteArrayOf(), after = -1000)
        assertEquals("before the first opening that asks", emptyList<JSONObject>(), AppCrashes.collect(app))
        ended(ApplicationExitInfo.REASON_ANR, """
            "Signal Catcher" daemon prio=10
              at java.lang.Thread.run(Thread.java:1012)

            "main" prio=5 tid=1 Blocked
              | group="main"
              at android.os.MessageQueue.next(MessageQueue.java:335)
              - waiting to lock <0x0>
              at cloud.temestudo.finder.FinderStore.deviceToken(FinderStore.kt:220)

            "other" prio=5
              at cloud.temestudo.finder.Other.run(Other.kt:1)""".trimIndent().encodeToByteArray())
        val stopped = AppCrashes.collect(app).single()
        assertEquals("not_responding", stopped.getString("code"))
        assertEquals(cloud.temestudo.finder.device.BuildConfig.VERSION_CODE.toString(), stopped.getString("version"))
        assertEquals(listOf("android.os.MessageQueue.next(MessageQueue.java:335)",
            "cloud.temestudo.finder.FinderStore.deviceToken(FinderStore.kt:220)"), places(stopped))
    }

    /** A field of a protobuf: a small number, or bytes. */
    private fun field(number: Int, value: Any): ByteArray {
        val bytes = value as? ByteArray ?: (value as? String)?.encodeToByteArray()
        fun varint(n: Int): ByteArray = if (n < 128) byteArrayOf(n.toByte()) else byteArrayOf((n and 127 or 128).toByte()) + varint(n ushr 7)
        return if (bytes == null) varint(number shl 3) + varint(value as Int) else varint(number shl 3 or 2) + varint(bytes.size) + bytes
    }

    @Test fun aNativeCrashSaysItsLibraries() {
        fun frame(at: Int, name: String, file: String) = field(4, field(1, at) + field(4, name) + field(6, file))
        val other = field(1, 7) + field(2, frame(1, "poll", "/system/lib64/libc.so"))
        val crashed = field(1, 300) + field(2, field(2, "engine") + frame(4096, "", "/data/app/x/base.apk!librivulet-engine.so") +
            frame(12, "art_quick", "/apex/lib64/libart.so") + frame(9, "", "/data/app/x/base.odex"))
        val trace = field(6, 300) + field(14, "abort: https://private.test") + field(16, other) + field(16, crashed)
        assertEquals(listOf("librivulet-engine.so:4096:", "libart.so:12:art_quick"), AppCrashes.tombstone(trace.inputStream()))
    }

    @Test fun onTheTvTheReportSaysSo() {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        online = false
        store.waiting.watching(listOf("iara"), false)
        crash(IllegalStateException())
        val again = reopened()
        val (people, guest) = again.waiting.watching()
        val crash = AppCrashes.collect(app).single()
        again.waiting.keep(again.waiting.loginOf(guest), people, failures(again).reportOf(app, crash))
        online = true
        flush(again)
        assertEquals("tv", sent.single().getJSONObject("report").getString("client"))
        assertEquals("""["iara"]""", sent.single().getJSONArray("watchers").toString())
    }
}
