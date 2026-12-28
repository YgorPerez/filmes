package cloud.temestudo.finder

import android.animation.ValueAnimator
import android.app.Activity
import android.app.Application
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.LengthPercentage
import com.facebook.react.uimanager.LengthPercentageType
import com.facebook.react.uimanager.style.BorderRadiusProp
import com.facebook.react.views.scroll.ReactScrollViewHelper
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class RailFocusTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val root = LinearLayout(activity).also { activity.setContentView(it) }
    private val told = mutableListOf<String>()
    private var arrows = 0
    private val rail = RailFocus(root, pressed = { arrows++ }) { _, key -> told += key }

    private fun item(key: String?) = Button(activity).apply {
        tag = key
        isFocusableInTouchMode = true
        root.addView(this)
    }

    @Test fun anArrowIsToldAsItGoesDownOnceWhileHeldAndEvenWhenTheRailTakesIt() {
        item("poster/0/film").requestFocus()
        item("menu/today").requestFocus()
        fun key(action: Int, code: Int, repeat: Int = 0) = rail.dispatchKeyEvent(KeyEvent(0, 0, action, code, repeat))
        assertTrue(key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT))
        assertEquals(1, arrows)
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, repeat = 1)
        key(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_RIGHT)
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_BACK)
        assertEquals(1, arrows)
        for (code in listOf(KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT))
            key(KeyEvent.ACTION_DOWN, code)
        assertEquals(4, arrows)
    }

    /** A page as React Native scrolls it to a new focus. */
    private inner class Page : LinearLayout(activity), ReactScrollViewHelper.HasFlingAnimator {
        val scroll: ValueAnimator = ValueAnimator.ofInt(0, 300).setDuration(250)
        val at get() = scroll.animatedValue
        init { root.addView(this) }
        override fun startFlingAnimator(start: Int, end: Int) = scroll.start()
        override fun getFlingAnimator() = scroll
        override fun getFlingExtrapolatedDistance(velocity: Int) = 0
        fun card() = Button(activity).apply { isFocusableInTouchMode = true }.also(::addView)
    }

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun anArrowEndsTheScrollOfThePageAndOneHeldSkipsIt() {
        val page = Page()
        val (first, second, third, fourth) = List(4) { page.card() }
        var now = 1000L
        /** The arrow goes down, and Android moves the focus, which scrolls the page. */
        fun arrow(to: View, after: Long, repeat: Int = 0) {
            now += after
            rail.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN, repeat))
            page.startFlingAnimator(0, 300)
            to.requestFocus()
        }
        first.requestFocus()
        arrow(second, after = 1000)
        assertTrue("one press slides", page.scroll.isRunning)
        now += 1000
        rail.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, 0))
        assertFalse(page.scroll.isRunning)
        assertEquals(300, page.at)
        arrow(third, after = 1000)
        arrow(fourth, after = 400, repeat = 1)
        assertFalse("held", page.scroll.isRunning)
        assertEquals(300, page.at)
        arrow(first, after = 100)
        assertFalse("pressed faster than the page scrolls", page.scroll.isRunning)
    }

    @Test fun downFromACardWithNoRowDrawnBelowWaitsOnItInsteadOfGoingToTheMenu() {
        fun View.at(left: Int, top: Int, right: Int, bottom: Int) = layout(left, top, right, bottom)
        fun press(code: Int) = rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code))
        root.at(0, 0, 1000, 1000)
        val menu = LinearLayout(activity).apply { tag = "menu" }.also(root::addView)
        // The guide around the menu's items, which takes the focus to pass it on.
        val guide = Button(activity).apply { isFocusableInTouchMode = true }.also(menu::addView)
        menu.at(0, 0, 100, 1000)
        guide.at(0, 400, 100, 900)
        val card = item("poster/1/film")
        card.at(200, 100, 400, 300)
        assertTrue(card.requestFocus())
        assertSame(guide, card.focusSearch(View.FOCUS_DOWN))
        assertTrue(press(KeyEvent.KEYCODE_DPAD_DOWN))
        assertSame(card, root.findFocus())
        assertFalse("Left still opens it", press(KeyEvent.KEYCODE_DPAD_LEFT))
        item("poster/2/film").at(200, 400, 400, 600)
        assertFalse("the row came", press(KeyEvent.KEYCODE_DPAD_DOWN))
    }

    @Test fun rightAfterWalkingTheRailReturnsToTheSameFilmInTheSameRow() {
        val home = item("menu/today")
        val search = item("menu/search")
        // A focus guide passes the focus on, and nobody presses it.
        val guide = item(null).apply { isClickable = false }
        item("poster/0/film")
        val poster = item("poster/2/film")
        assertTrue(poster.requestFocus())
        assertTrue(guide.requestFocus())
        assertTrue(home.requestFocus())
        assertTrue(search.requestFocus())
        assertFalse(rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)))
        assertTrue(rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)))
        assertSame(poster, root.findFocus())
    }

    @Test fun rightFindsARemountedCardAndFallsThroughWhenItIsGone() {
        val home = item("menu/today")
        val poster = item("poster/1/film")
        assertTrue(poster.requestFocus())
        assertTrue(home.requestFocus())
        root.removeView(poster)
        val right = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)
        assertFalse(rail.dispatchKeyEvent(right))
        val replacement = item("poster/1/film")
        assertTrue(rail.dispatchKeyEvent(right))
        assertSame(replacement, root.findFocus())
    }

    @Test fun rightReturnsToTheFirstCardEvenIfReactTaggedItAfterItGotFocus() {
        val home = item("menu/today")
        val first = item(null)
        assertTrue(first.requestFocus())
        first.tag = "poster/0/film"
        assertTrue(home.requestFocus())
        assertTrue(rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)))
        assertSame(first, root.findFocus())
    }

    @Test fun rightReturnsToWhatSheLeftOnAnyPage() {
        val home = item("menu/today")
        item("search/1/tt2")
        val poster = item("poster/0/film")
        val chip = item(null)
        val result = item("search/1/tt2")
        val right = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)
        assertTrue(poster.requestFocus())
        for (left in listOf(chip, result)) {
            assertTrue(left.requestFocus())
            assertTrue(home.requestFocus())
            assertTrue(rail.dispatchKeyEvent(right))
            assertSame(left, root.findFocus())
        }
    }

    @Test fun rightReachesWhatStandsUnderTheOpenMenuOnAPageSheHasNotBeenOn() {
        val home = item("menu/today")
        val search = item("menu/search")
        val back = item(null)
        val far = item(null)
        val dp = activity.resources.displayMetrics.density
        fun View.at(left: Int, top: Int, right: Int, bottom: Int) =
            layout((left * dp).toInt(), (top * dp).toInt(), (right * dp).toInt(), (bottom * dp).toInt())
        home.at(8, 140, 232, 192)
        search.at(8, 300, 232, 352)
        back.at(116, 150, 200, 190)
        far.at(400, 300, 500, 340)
        assertTrue(home.requestFocus())
        assertTrue(rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)))
        assertSame(back, root.findFocus())
    }

    @Test fun rightFromKeyboardEdgeFindsIncomingResultsAndLeftReturnsToThatKey() {
        val key = item("keyboard/edge/F")
        val right = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)
        assertTrue(key.requestFocus())
        assertFalse(rail.dispatchKeyEvent(right))
        val result = item("search/first")
        assertSame(key, root.findFocus())
        assertTrue(rail.dispatchKeyEvent(right))
        assertSame(result, root.findFocus())
        assertTrue(rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_LEFT)))
        assertSame(key, root.findFocus())
    }

    @Test fun leftLeavesThePostersOnlyFromTheFirstColumnAndRightComesBackToThePosterSheLeft() {
        val key = item("keyboard/edge/F")
        val first = item("search/first")
        val beside = item("search/1/tt2")
        val below = item("search/edge/4/tt5")
        val right = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)
        val left = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_LEFT)
        assertTrue(key.requestFocus())
        assertTrue(rail.dispatchKeyEvent(right))
        assertSame(first, root.findFocus())
        // Android's own step, to the poster beside it.
        assertTrue(beside.requestFocus())
        assertFalse(rail.dispatchKeyEvent(left))
        assertTrue(below.requestFocus())
        assertTrue(rail.dispatchKeyEvent(left))
        assertSame(key, root.findFocus())
        assertTrue(rail.dispatchKeyEvent(right))
        assertSame(below, root.findFocus())
        // Another search has no such poster there: its first one.
        assertTrue(rail.dispatchKeyEvent(left))
        root.removeView(below)
        item("search/edge/4/tt9")
        assertTrue(rail.dispatchKeyEvent(right))
        assertSame(first, root.findFocus())
    }

    @Test fun aPageThatComesWithTheFocusInItTellsTheMenuItLeft() {
        val menu = item("menu/you")
        assertTrue(menu.requestFocus())
        val page = LinearLayout(activity)
        val first = Button(activity).apply { isFocusableInTouchMode = true }
        page.addView(first)
        assertTrue(first.requestFocus())
        root.addView(page)
        assertSame(first, root.findFocus())
        root.viewTreeObserver.dispatchOnPreDraw()
        root.viewTreeObserver.dispatchOnPreDraw()
        assertEquals(listOf("menu/you", ""), told)
    }

    @Test fun theOutlineHasTheCornersOfWhatHoldsTheFocus() {
        fun box(vararg corners: Pair<BorderRadiusProp, Float>) = View(activity).apply {
            layout(0, 0, 100, 50)
            corners.forEach { (corner, dp) ->
                BackgroundStyleApplicator.setBorderRadius(this, corner, LengthPercentage(dp, LengthPercentageType.POINT))
            }
        }
        fun of(view: View) = view.cornerRadii(10f, 2f).toList()
        assertEquals(List(8) { 20f }, of(box()))
        assertEquals(List(8) { 25f }, of(box(BorderRadiusProp.BORDER_RADIUS to 9999f)))
        assertEquals(List(4) { 20f } + List(4) { 4f }, of(box(
            BorderRadiusProp.BORDER_TOP_LEFT_RADIUS to 10f, BorderRadiusProp.BORDER_TOP_RIGHT_RADIUS to 10f,
            BorderRadiusProp.BORDER_BOTTOM_RIGHT_RADIUS to 2f, BorderRadiusProp.BORDER_BOTTOM_LEFT_RADIUS to 2f)))
    }
}
