package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Looper
import android.os.ParcelFileDescriptor
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import java.io.File
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SuppliedMediaTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val server = MockWebServer()
    @get:Rule val decoders = Decoders()
    private var opened: ActivityController<SuppliedActivity>? = null

    /** Every request to the link gets [reply]: Media3 may ask more than once. */
    private fun serve(reply: () -> MockResponse) {
        server.dispatcher = object : okhttp3.mockwebserver.Dispatcher() {
            override fun dispatch(request: okhttp3.mockwebserver.RecordedRequest) = reply()
        }
    }

    @After fun close() {
        opened?.pause()?.stop()?.destroy()
        server.shutdown()
    }

    @Test fun onlyAnHttpsLinkWithAHostAndNoCredentialsIsAccepted() {
        val link = "https://media.example/d/SIGNED/Episodio.mp4?sig=abc"
        assertEquals(link, suppliedLink("  $link ").toString())
        assertNull(suppliedLink("http://media.example/a.mp4"))
        assertNull(suppliedLink("https://user:pass@media.example/a.mp4"))
        assertNull(suppliedLink("content://media/1"))
        assertNull(suppliedLink("https:///a.mp4"))
        assertNull(suppliedLink("não é um link"))
    }

    private fun failure(cause: java.io.IOException, code: Int = PlaybackException.ERROR_CODE_IO_UNSPECIFIED) =
        PlaybackException("fixture", cause, code)

    private fun answered(status: Int) = failure(HttpDataSource.InvalidResponseCodeException(status, null, null,
        emptyMap(), DataSpec(Uri.parse("https://media.example/a.mp4")), ByteArray(0)))

    @Test fun aFailureToOpenSaysWhatTheWebSays() {
        assertEquals("denied", suppliedProblem(answered(401)))
        assertEquals("denied", suppliedProblem(answered(403)))
        assertEquals("expired", suppliedProblem(answered(404)))
        assertEquals("expired", suppliedProblem(answered(410)))
        assertEquals("unreachable", suppliedProblem(answered(500)))
        assertEquals("unreachable", suppliedProblem(failure(java.net.UnknownHostException(),
            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED)))
        // A file the phone does not decode names no problem: the app says the format.
        assertNull(suppliedProblem(PlaybackException("fixture", null, PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED)))
    }

    class Host : Activity() {
        val started = mutableListOf<Pair<Intent, Int>>()
        override fun startActivityForResult(intent: Intent, requestCode: Int) {
            started += intent to requestCode
        }
    }

    private fun host() = Robolectric.buildActivity(Host::class.java).setup().get()

    @Test fun closingThePickerPlaysNothingAndAnswersNothing() {
        val host = host()
        val launcher = SuppliedLauncher()
        val answers = mutableListOf<String?>()
        launcher.open(host, null) { answers += it }
        shadowOf(Looper.getMainLooper()).idle()
        val (pick, code) = host.started.single()
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, pick.action)
        assertEquals("video/*", pick.type)
        launcher.onActivityResult(host, code, Activity.RESULT_CANCELED, null)
        assertEquals(listOf<String?>(null), answers)
        assertEquals(1, host.started.size)
        // The next choice opens again.
        launcher.open(host, null) {}
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(2, host.started.size)
    }

    @Test fun aPickedFileOpensInTheOwnPlayerWithAOneTimeGrantAndTellsItsCheck() {
        val host = host()
        val launcher = SuppliedLauncher()
        val answers = mutableListOf<String?>()
        launcher.open(host, null) { answers += it }
        shadowOf(Looper.getMainLooper()).idle()
        val file = Uri.parse("content://com.android.providers.media.documents/document/video%3A12")
        launcher.onActivityResult(host, host.started.single().second, Activity.RESULT_OK, Intent().setData(file))
        val (play, code) = host.started.last()
        assertEquals(SuppliedActivity::class.java.name, play.component?.className)
        assertEquals(file, play.data)
        assertEquals("file", play.getStringExtra("kind"))
        assertTrue(play.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        assertEquals(0, play.flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        assertTrue(answers.isEmpty())
        val check = suppliedCheck("file", true, true, null).toString()
        launcher.onActivityResult(host, code, Activity.RESULT_OK, Intent().putExtra("supplied", check))
        assertEquals(listOf<String?>(check), answers)
    }

    @Test fun aLinkGoesStraightToTheOwnPlayerWithNoGrant() {
        val host = host()
        val link = Uri.parse("https://media.example/d/SIGNED/a.mp4")
        SuppliedLauncher().open(host, link) {}
        shadowOf(Looper.getMainLooper()).idle()
        val (play, _) = host.started.single()
        assertEquals(link, play.data)
        assertEquals("link", play.getStringExtra("kind"))
        assertEquals(0, play.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    @Test fun theTvOpensNoChoice() {
        shadowOf(app.packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val host = host()
        val answers = mutableListOf<String?>()
        SuppliedLauncher().open(host, null) { answers += it }
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(host.started.isEmpty())
        assertEquals(listOf<String?>(null), answers)
    }

    /** Plays [media] in the own player until it reaches its state or closes, and answers its check. */
    private fun play(media: Uri, kind: String, done: (SuppliedActivity) -> Boolean = { false }): JSONObject {
        val intent = Intent(app, SuppliedActivity::class.java).setData(media).putExtra("kind", kind)
        val controller = Robolectric.buildActivity(SuppliedActivity::class.java, intent).setup()
        opened = controller
        val activity = controller.get()
        repeat(400) {
            if (activity.isFinishing || done(activity)) {
                if (!activity.isFinishing) activity.finish()
                return JSONObject(shadowOf(activity).resultIntent.getStringExtra("supplied")!!)
            }
            // Media3 works on its own threads, by the clock: let both run.
            CountDownLatch(1).await(10, TimeUnit.MILLISECONDS)
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(50))
        }
        fail("The own player neither opened nor closed")
        error("unreachable")
    }

    @Test fun anExpiredLinkClosesThePlayerAndSaysSo() {
        serve { MockResponse().setResponseCode(410) }
        val check = play(Uri.parse(server.url("/d/SIGNED-TOKEN/a.mp4").toString()), "link")
        assertEquals("""{"kind":"link","opened":false,"readable":true,"seekable":false,"problem":"expired"}""", check.toString())
    }

    @Test fun aRefusedLinkClosesThePlayerAndSaysSo() {
        serve { MockResponse().setResponseCode(403) }
        val check = play(Uri.parse(server.url("/d/SIGNED-TOKEN/a.mp4").toString()), "link")
        assertEquals("denied", check.getString("problem"))
        assertFalse(check.getBoolean("opened"))
    }

    @Test fun leavingWhileALinkStillBuffersIsACancelAndSaysNothing() {
        serve { MockResponse().setSocketPolicy(okhttp3.mockwebserver.SocketPolicy.NO_RESPONSE) }
        val link = Uri.parse(server.url("/d/SIGNED-TOKEN/a.mp4").toString())
        val host = host()
        val launcher = SuppliedLauncher()
        val answers = mutableListOf<String?>()
        launcher.open(host, link) { answers += it }
        shadowOf(Looper.getMainLooper()).idle()
        val (play, code) = host.started.single()
        val controller = Robolectric.buildActivity(SuppliedActivity::class.java, play).setup()
        opened = controller
        assertNotNull(server.takeRequest(10, TimeUnit.SECONDS))
        controller.get().onBackPressed()
        assertTrue(controller.get().isFinishing)
        val result = shadowOf(controller.get())
        launcher.onActivityResult(host, code, result.resultCode, result.resultIntent)
        assertEquals(listOf<String?>(null), answers)
    }

    @Test fun aFileThePhoneDoesNotOpenIsNotACancel() {
        File(app.cacheDir, "own.mkv").writeBytes(ByteArray(64) { 7 })
        Robolectric.setupContentProvider(Files::class.java, "fixture.supplied")
        val check = play(Uri.parse("content://fixture.supplied/own.mkv"), "file")
        assertFalse(check.getBoolean("opened"))
        assertFalse(check.has("problem"))
    }

    @Test fun aFileThisPhoneDoesNotDecodeClosesAndOneThatIsOnlySoundPlays() {
        Robolectric.setupContentProvider(Files::class.java, "fixture.supplied")
        for ((name, plays) in listOf("theora.mkv" to false, "sound.mkv" to true)) {
            fixture(name)
            val check = play(Uri.parse("content://fixture.supplied/own.mkv"), "file") { it.opened }
            assertEquals(name, plays, check.getBoolean("opened"))
        }
    }

    private fun fixture(name: String = "embedded-en.mkv") = File(app.cacheDir, "own.mkv").apply {
        writeBytes(requireNotNull(SuppliedMediaTest::class.java.classLoader!!.getResourceAsStream(name)).readBytes())
    }

    class Files : ContentProvider() {
        override fun onCreate() = true
        override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
            ParcelFileDescriptor.open(File(context!!.cacheDir, "own.mkv"), ParcelFileDescriptor.MODE_READ_ONLY)
        override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?) = null
        override fun getType(uri: Uri) = "video/x-matroska"
        override fun insert(uri: Uri, values: ContentValues?) = null
        override fun delete(uri: Uri, s: String?, a: Array<String>?) = 0
        override fun update(uri: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
    }

    @Test fun aFileOfThisPhoneOpensInTheOwnPlayer() {
        fixture()
        Robolectric.setupContentProvider(Files::class.java, "fixture.supplied")
        val check = play(Uri.parse("content://fixture.supplied/own.mkv"), "file") { it.opened }
        assertEquals("file", check.getString("kind"))
        assertTrue(check.getBoolean("opened"))
        assertFalse(check.has("problem"))
    }

    @Test fun aLinkThatPlaysIsNeverSentNorStoredNorReported() {
        val token = "SIGNED-TOKEN-2581"
        val bytes = fixture().readBytes()
        serve { MockResponse().setBody(Buffer().write(bytes)) }
        val link = server.url("/d/$token/a.mkv?sig=$token").toString()
        val check = play(Uri.parse(link), "link") { it.opened }
        assertTrue(check.getBoolean("opened"))
        // What the title page reads back is the outcome, not the link.
        assertFalse(check.toString().contains(token))
        // The only request that left the phone was to the link itself: no outcome report, no position, no subtitle
        // lookup, no resolver call (the Finder's requests have no other way out of this player).
        assertTrue(server.requestCount > 0)
        repeat(server.requestCount) {
            val request = requireNotNull(server.takeRequest(1, TimeUnit.SECONDS))
            assertEquals("/d/$token/a.mkv?sig=$token", request.path)
            assertNull(request.getHeader("Cookie"))
            assertNull(request.getHeader("Authorization"))
        }
        opened?.pause()?.stop()?.destroy()
        opened = null
        // Nothing the app keeps names the link: no preference, cache, database or file.
        val data = app.filesDir.parentFile!!
        val keeping = data.walkTopDown().filter { it.isFile && it.name != "own.mkv" }
            .filter { file -> runCatching { file.readText().contains(token) }.getOrDefault(false) }.toList()
        assertEquals(emptyList<File>(), keeping)
    }

    /** Runs [block] and tells every address asked of the network besides [server]; nothing answers there. */
    private fun askedElsewhere(block: () -> Unit): List<String> {
        val asked = java.util.concurrent.CopyOnWriteArrayList<String>()
        val before = ProxySelector.getDefault()
        ProxySelector.setDefault(object : ProxySelector() {
            override fun select(uri: URI): List<Proxy> {
                if (uri.host == server.hostName && uri.port == server.port) return listOf(Proxy.NO_PROXY)
                asked += uri.toString()
                return listOf(Proxy(Proxy.Type.HTTP, InetSocketAddress(InetAddress.getLoopbackAddress(), 1)))
            }
            override fun connectFailed(uri: URI, address: SocketAddress, error: java.io.IOException) = Unit
        })
        try {
            block()
        } finally {
            ProxySelector.setDefault(before)
        }
        return asked
    }

    @Test fun anOwnLinkThatFailsSendsNothingAboutIt() {
        serve { MockResponse().setResponseCode(410) }
        val link = Uri.parse(server.url("/d/SIGNED-TOKEN/a.mp4").toString())
        assertEquals(emptyList<String>(), askedElsewhere { assertEquals("expired", play(link, "link").getString("problem")) })
        // The link itself was asked, with no login.
        assertTrue(server.requestCount > 0)
        repeat(server.requestCount) {
            val request = requireNotNull(server.takeRequest(1, TimeUnit.SECONDS))
            assertEquals("/d/SIGNED-TOKEN/a.mp4", request.path)
            assertNull(request.getHeader("Authorization"))
        }
    }

    @Test fun anOwnFileThatFailsSendsNothingAboutIt() {
        File(app.cacheDir, "own.mkv").writeBytes(ByteArray(64) { 7 })
        Robolectric.setupContentProvider(Files::class.java, "fixture.supplied")
        val file = Uri.parse("content://fixture.supplied/own.mkv")
        assertEquals(emptyList<String>(), askedElsewhere { assertFalse(play(file, "file").getBoolean("opened")) })
        assertEquals(0, server.requestCount)
    }
}
