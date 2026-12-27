package cloud.temestudo.finder

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Looper
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.ImageView
import android.widget.TextView
import androidx.core.view.allViews
import java.io.ByteArrayOutputStream
import java.io.IOException
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The film's logo in place of its typed title (#3959). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class FilmLogoTest {
    private val host = MockWebServer()
    private val url get() = host.url("/logo.png").toString()

    @After fun close() = host.shutdown()

    /** Two bars of [color] on nothing, as letters are, with one of [edge] between them. */
    private fun logo(width: Int, height: Int, color: Int, edge: Int = color) = MockResponse().setBody(Buffer().write(
        ByteArrayOutputStream().also { out ->
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            fun bar(at: Int, of: Int, paint: Int) = canvas.drawRect(
                width * at / 10f, 0f, width * (at + of) / 10f, height.toFloat(), Paint().apply { this.color = paint })
            bar(0, 3, color)
            bar(4, 1, edge)
            bar(6, 3, color)
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        }.toByteArray()))

    private fun read(answer: MockResponse): FilmLogo? {
        host.enqueue(answer)
        return FilmLogo.read(OkHttpClient(), url)
    }

    @Test fun aLightWideLogoReadsAndADarkOrTallOneDoesNot() {
        assertNotNull(read(logo(500, 160, Color.WHITE)))
        assertNotNull(read(logo(500, 160, Color.WHITE, edge = Color.BLACK)))
        assertNotNull(read(logo(500, 160, Color.parseColor("#e50914"))))
        assertNull(read(logo(500, 160, Color.BLACK)))
        assertNull(read(logo(500, 160, Color.parseColor("#101840"), edge = Color.WHITE)))
        assertNull(read(logo(300, 500, Color.WHITE)))
    }

    @Test fun oneThatDoesNotComeOrIsNoPictureFails() {
        assertThrows(IOException::class.java) { read(MockResponse().setResponseCode(404)) }
        assertThrows(IOException::class.java) { read(MockResponse().setBody("<svg/>")) }
    }

    private val screen by lazy { PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient()) { it.run() } }
    private val typed get() = screen.allViews.filterIsInstance<TextView>().first { it.text.toString() == TITLE }
    private val drawn get() = screen.allViews.filterIsInstance<ImageView>().firstOrNull { it.contentDescription == TITLE }

    private fun describe(answer: MockResponse) {
        host.enqueue(answer)
        screen.describe(TITLE, null, url)
        // The words do not wait for the picture.
        assertEquals(View.VISIBLE, typed.visibility)
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun theLoadingScreenDrawsTheLogoNamedInPortugueseAndNeverAnImage() {
        describe(logo(500, 160, Color.WHITE))
        assertEquals(View.VISIBLE, drawn!!.visibility)
        assertEquals(View.INVISIBLE, typed.visibility)
        val node = AccessibilityNodeInfo.obtain()
        drawn!!.onInitializeAccessibilityNodeInfo(node)
        assertEquals(TITLE, node.contentDescription)
        assertEquals(TextView::class.java.name, node.className)
        // The next title has none.
        screen.describe("T1E2 · A volta", null, null)
        assertNull(drawn)
        assertEquals(View.VISIBLE, screen.allViews.filterIsInstance<TextView>().first { it.text == "T1E2 · A volta" }.visibility)
    }

    @Test fun theLoadingScreenKeepsTheTypedTitleWithoutAReadableLogo() {
        for (answer in listOf(logo(500, 160, Color.BLACK), MockResponse().setResponseCode(404))) {
            screen.describe(TITLE, null, null)
            describe(answer)
            assertEquals(View.VISIBLE, typed.visibility)
            assertNull(drawn)
        }
    }

    private companion object { const val TITLE = "O Farol de Areia" }
}
