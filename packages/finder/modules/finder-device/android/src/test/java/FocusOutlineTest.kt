package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.app.Dialog
import android.os.Looper
import android.view.KeyEvent
import android.view.View.MeasureSpec
import android.view.WindowManager
import android.widget.HorizontalScrollView
import android.widget.Button
import android.widget.LinearLayout
import androidx.activity.ComponentDialog
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.util.ReflectionHelpers

/** The TV's ring is on what OK would press, on one piece, with no JavaScript in it (#3327). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [25, 28, 35], application = Application::class)
class FocusOutlineTest {
    private val screen = Robolectric.buildActivity(Activity::class.java).setup().visible()
    private val activity = screen.get()
    private val page = LinearLayout(activity).also { activity.setContentView(it) }

    private fun item(on: LinearLayout) = Button(activity).apply {
        isFocusableInTouchMode = true
        on.addView(this, LinearLayout.LayoutParams(100, 50))
    }

    /** What the next frame does before it draws. */
    private fun LinearLayout.frame() {
        shadowOf(Looper.getMainLooper()).idle()
        rootView.measure(MeasureSpec.makeMeasureSpec(960, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(540, MeasureSpec.EXACTLY))
        rootView.layout(0, 0, 960, 540)
        viewTreeObserver.dispatchOnPreDraw()
    }

    private val Button.ringed get() = foreground != null

    @Test fun onlyTheExpectedNeighborAtTheFixedSpotCountsOnce() {
        val scroll = HorizontalScrollView(activity).apply { tag = RowSlide.ROW }
        page.addView(scroll, LinearLayout.LayoutParams(100, 60))
        val row = LinearLayout(activity)
        scroll.addView(row)
        val cards = List(3) { i -> item(row).apply { tag = "poster/0/$i" } }
        val events = mutableListOf<String>()
        val timing = RingTiming { events.add(it.substringBefore(' ')) }
        screen.windowFocusChanged(true)
        page.frame()
        timing.keyDown(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT), cards[0])
        timing.focus(cards[2])
        timing.drawn(cards[2])
        assertEquals(listOf("key"), events)
        assertTrue(cards[1].requestFocus())
        timing.focus(cards[1])
        scroll.scrollTo(0, 0)
        timing.drawn(cards[1])
        assertEquals(listOf("key", "focus"), events)
        scroll.scrollTo(100, 0)
        timing.drawn(cards[1])
        timing.drawn(cards[1])
        assertEquals(listOf("key", "focus", "draw"), events)
    }

    @Test fun theRingIsOnOnePieceInTheFrameTheRemoteGetsThere() {
        val cards = List(3) { item(page) }
        FocusOutline(activity).follow(page)
        for (on in cards) {
            assertTrue(on.requestFocus())
            page.frame()
            assertEquals(listOf(on), cards.filter { it.ringed })
        }
    }

    /** A video over the whole TV hears OK, and there is nothing else to press (#4521). */
    @Test fun whatFillsTheWholeWindowHasNoRing() {
        val whole = Button(activity).apply { isFocusableInTouchMode = true }
        page.addView(whole, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
        FocusOutline(activity).follow(page)
        assertTrue(whole.requestFocus())
        page.frame()
        assertFalse(whole.ringed)
    }

    @Test fun aSheetInItsOwnWindowTakesTheRing() {
        val card = item(page)
        FocusOutline(activity).follow(page)
        card.requestFocus()
        page.frame()
        val sheet = LinearLayout(activity)
        val buttons = List(2) { item(sheet) }
        val dialog = Dialog(activity).apply { setContentView(sheet) }
        dialog.show()
        ReflectionHelpers.callInstanceMethod<Unit>(page.viewTreeObserver, "dispatchOnWindowFocusChange",
            ReflectionHelpers.ClassParameter.from(Boolean::class.javaPrimitiveType, false))
        for (on in buttons) {
            on.requestFocus()
            sheet.frame()
            assertEquals(listOf(on), buttons.filter { it.ringed })
        }
        dialog.dismiss()
        page.frame()
        assertTrue(card.ringed)
    }

    /** A link from another app opens its sheet as the app comes back, before the page has the window's focus (#3202). */
    @Test fun aSheetOverAPageWithNoFocusToLoseTakesTheRing() {
        FocusOutline(activity).follow(page)
        screen.windowFocusChanged(false)
        page.frame()
        val sheet = LinearLayout(activity)
        val button = item(sheet)
        Dialog(activity).apply { setContentView(sheet) }.show()
        page.frame()
        button.requestFocus()
        sheet.frame()
        assertTrue(button.ringed)
    }

    /** ReactModalHostView enables focus only after the dialog has been shown. */
    private fun modal(owner: Activity, sheet: LinearLayout) = ComponentDialog(owner).apply {
        val panel = checkNotNull(window)
        panel.addFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
        setContentView(sheet)
        show()
        panel.clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE)
    }

    @Test fun onlyReactModalsOfThisActivityTakeItsRingEvenAfterReopening() {
        val other = Robolectric.buildActivity(Activity::class.java).setup().visible()
        FocusOutline(activity).follow(page)
        screen.windowFocusChanged(false)
        val foreign = LinearLayout(other.get())
        val outside = item(foreign)
        val stranger = modal(other.get(), foreign)
        assertTrue(outside.requestFocus())
        page.frame()
        foreign.frame()
        assertFalse(outside.ringed)
        stranger.dismiss()
        other.pause().stop().destroy()

        repeat(2) {
            val sheet = LinearLayout(activity)
            val inside = item(sheet)
            val dialog = modal(activity, sheet)
            assertTrue(inside.requestFocus())
            page.frame()
            sheet.frame()
            assertTrue(inside.ringed)
            dialog.dismiss()
        }
    }
}
