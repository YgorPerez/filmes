package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.core.view.allViews
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Qualidade › Fonte drawn on the phone and the TV, with the fonts measured for real (#3646). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w640dp-h360dp-land-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SourceCardLayoutTest {
    private val listener = Listener(listOf("pt-BR", "en"), listOf("en"))
    private val details = listOf(
        SourceDetail(1, 1080, size = 2_995_739_771, audio = listOf("pt-BR", "en"), channels = "5.1"),
        SourceDetail(2, 2160, hdr = listOf("DV", "HDR10"), size = 95_100_000_000, audio = listOf("en", "pt-BR", "es-419", "fr"), channels = "7.1"),
        SourceDetail(3, size = 1_503_238_554, audio = listOf("en"), assumedAudio = true),
        SourceDetail(4)) + (5..20).map { SourceDetail(it, 720, size = 734_003_200, audio = listOf("en")) }

    private fun panel(playing: Int, television: Boolean, widthDp: Int, run: (PlayerPanel) -> Unit) {
        val controller = Robolectric.buildActivity(Activity::class.java).setup()
        val screen = controller.get()
        val panel = PlayerPanel(screen, television) {}
        val width = (widthDp * screen.resources.displayMetrics.density).toInt()
        screen.setContentView(FrameLayout(screen).apply { addView(panel, FrameLayout.LayoutParams(width, -1)) })
        panel.open("Fonte", { listOf(sourceSection(details, playing, listener) {}) }, "source")
        shadowOf(Looper.getMainLooper()).idle()
        run(panel)
        controller.pause().stop().destroy()
    }

    private fun PlayerPanel.cards() = allViews.filterIsInstance<SourceCardView>().toList()
    private fun View.words() = allViews.filterIsInstance<TextView>().filter { it.isShown }.toList()

    private fun View.within(card: ViewGroup) = Rect(0, 0, width, height).also { card.offsetDescendantRectToMyCoords(this, it) }

    /** Every word is whole, inside its card and over no other. */
    private fun holds(widthDp: Int) {
        RuntimeEnvironment.setFontScale(2f)
        panel(playing = 2, television = false, widthDp = widthDp) { panel ->
            for (card in panel.cards()) {
                val words = card.words()
                for (word in words) {
                    val at = word.within(card)
                    assertTrue("${word.text} $at", at.left >= 0 && at.right <= card.width && at.bottom <= card.height)
                    assertEquals("${word.text}", 0, (0 until word.lineCount).sumOf { word.layout.getEllipsisCount(it) })
                    // A line breaks between words, never inside one.
                    for (line in 1 until word.lineCount) assertEquals("${word.text}", ' ', word.text[word.layout.getLineStart(line) - 1])
                    for (other in words) if (other !== word)
                        assertFalse("${word.text} over ${other.text}", Rect.intersects(at, other.within(card)))
                }
            }
            val sizes = panel.words().filter { it.text.endsWith("GB") || it.text.endsWith("MB") }
            assertEquals(19, sizes.size)
            assertTrue(sizes.all { it.lineCount == 1 })
        }
    }

    @Test fun atTwiceTheFontACardHoldsBesideTheFilm() = holds(panelWidthDp(640, false))

    @Test @Config(qualifiers = "w320dp-h640dp-port-xhdpi") fun atTwiceTheFontACardHoldsInTheSheet() = holds(320)

    @Test fun aCardIsTwoLinesWithTheSizeAtTheRight() = panel(playing = 2, television = false, widthDp = 320) { panel ->
        val card = panel.cards().first()
        assertEquals(listOf("✓", "88,6 GB", "4K", "Dolby Vision", "PT", "EN", "LAT", "+1", "Dublado", "7.1"), card.words().map { it.text.toString() })
        assertEquals(2, card.words().map { it.within(card).top + it.baseline }.distinct().size)
        // One column: every size ends at the same place.
        assertEquals(1, panel.words().filter { it.text.endsWith("GB") }.map { Rect(0, 0, it.width, it.height)
            .also { at -> panel.offsetDescendantRectToMyCoords(it, at) }.right }.distinct().size)
    }

    @Test @Config(qualifiers = "w960dp-h540dp-land-xhdpi") fun onTheTvTheListOpensOnTheCardThatPlaysAndTheFocusIsLight() {
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        panel(playing = 20, television = true, widthDp = panelWidthDp(960, true)) { panel ->
            val card = panel.findFocus() as SourceCardView
            assertTrue(card.contentDescription.endsWith("em reprodução"))
            val at = Rect()
            assertTrue(card.getGlobalVisibleRect(at))
            assertEquals(card.height, at.height())
            // The focused card is light with dark words, and the others dark with light ones.
            fun ground(of: View) = Bitmap.createBitmap(of.width, of.height, Bitmap.Config.ARGB_8888).also { of.draw(Canvas(it)) }.getPixel(of.width / 2, 3)
            val quiet = panel.cards().first()
            assertTrue(Color.luminance(ground(card)) > .8f)
            assertTrue(card.words().all { Color.luminance(it.currentTextColor) < .1f })
            assertTrue(Color.alpha(ground(quiet)) == 0)
            assertTrue(quiet.words().all { Color.luminance(it.currentTextColor) > .2f })
        }
    }

    @Test fun talkBackStopsOnceOnACardAndHearsItInWords() = panel(playing = 1, television = false, widthDp = 320) { panel ->
        val card = panel.cards().first { it.isSelected }
        assertEquals("1080p, 2,8 GB, áudio em português e inglês, dublado, 5.1, recomendada, em reprodução", card.contentDescription)
        assertEquals(Button::class.java.name, card.accessibilityClassName)
        assertTrue(card.words().none { it.isImportantForAccessibility })
    }

    @Test fun aFlagIsDrawnAndAGuessIsFaded() {
        fun middle(flag: FlagDrawable) = Bitmap.createBitmap(56, 40, Bitmap.Config.ARGB_8888)
            .also { flag.setBounds(0, 0, 56, 40); flag.draw(Canvas(it)) }.getPixel(28, 30)
        assertEquals(Color.parseColor("#FEDD00"), middle(FlagDrawable("BR", 40)))
        assertEquals(128, Color.alpha(middle(FlagDrawable("BR", 40).apply { alpha = 128 })))
        panel(playing = 1, television = false, widthDp = 320) { panel ->
            val guess = panel.words().single { it.text.toString() == "EN?" }
            val sure = panel.words().first { it.text.toString() == "EN" }
            assertTrue(Color.luminance(guess.currentTextColor) < Color.luminance(sure.currentTextColor))
            assertTrue(guess.compoundDrawablesRelative[0] is FlagDrawable)
        }
    }
}
