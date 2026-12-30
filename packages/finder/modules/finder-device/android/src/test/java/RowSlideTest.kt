package cloud.temestudo.finder

import android.animation.ValueAnimator
import android.app.Activity
import android.app.Application
import android.os.Looper
import android.widget.Button
import android.widget.FrameLayout
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.view.KeyEvent
import android.view.View
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode
import org.robolectric.util.ReflectionHelpers
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@LooperMode(LooperMode.Mode.PAUSED)
class RowSlideTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val page = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
    private val rail = RailFocus(page, pressed = {}) { _, _ -> }
    private var now = 1000L

    /** A shelf as React Native lays it out: closed cards are 100 wide and the open one 250. */
    private inner class Shelf {
        /** The last card reaches the start of the row too. */
        val track = LinearLayout(activity).apply { setPadding(0, 0, 300, 0) }
        val scroll = HorizontalScrollView(activity).apply {
            tag = "shelf-row"
            isSmoothScrollingEnabled = false
            addView(track)
        }
        val cards = List(8) {
            FrameLayout(activity).also { card ->
                card.addView(Button(activity).apply { isFocusableInTouchMode = true }, 10, 100)
                track.addView(card, 100, 100)
            }
        }
        init { page.addView(scroll, 400, 100) }

        /** The arrow goes down and moves the focus. React opens the card later. */
        fun step(to: Int, after: Long = 1000, repeat: Int = 0) {
            now += after
            rail.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, repeat))
            cards[to].getChildAt(0).requestFocus()
        }

        fun opens(at: Int) {
            for ((index, card) in cards.withIndex())
                card.layoutParams = card.layoutParams.apply { width = if (index == at) 250 else 100 }
            layout()
            if (at >= 0) scroll.scrollTo(at * 100, 0)
            page.viewTreeObserver.dispatchOnPreDraw()
        }

        /** Where she sees a card. */
        fun at(index: Int) = cards[index].left - scroll.scrollX + cards[index].translationX.toInt()
    }

    private val shelf = Shelf()
    private val below = Shelf()

    init {
        activity.setContentView(page)
        layout()
    }

    private fun layout() {
        page.measure(
            View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(800, View.MeasureSpec.EXACTLY),
        )
        page.layout(0, 0, 400, 800)
    }

    private fun pass(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))

    /** On the first card, at rest. */
    private fun start() {
        shelf.step(to = 0)
        shelf.opens(at = 0)
        pass(1000)
    }

    @Test fun rightMovesOnceToTheAdjacentPosterBeforeReactOpensIt() {
        start()
        val posters = shelf.cards.mapIndexed { i, card -> card.getChildAt(0).apply { tag = "poster/0/$i" } }
        fun right(repeat: Int) = rail.dispatchKeyEvent(
            KeyEvent(3000, 3000L + repeat * 50, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, repeat),
        )
        assertTrue(right(0))
        assertSame(posters[1], page.findFocus())
        assertEquals(0, shelf.at(1))
        assertTrue(right(1))
        assertSame(posters[2], page.findFocus())
        assertEquals(0, shelf.at(2))
    }

    @Test fun rightLeavesSeeAllGapsAndExplicitDestinationsToAndroid() {
        start()
        val first = shelf.cards[0].getChildAt(0).apply { tag = "poster/0/first" }
        val next = shelf.cards[1].getChildAt(0)
        fun fallback() {
            assertFalse(rail.dispatchKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT)))
            assertSame(first, page.findFocus())
        }
        fallback()
        next.tag = "poster/0/ver-todos"
        fallback()
        next.tag = "poster/0/second"
        next.isEnabled = false
        fallback()
        next.isEnabled = true
        first.nextFocusRightId = View.generateViewId()
        fallback()
    }

    @Test fun theCardsBesideTheOpenOneSlideFromWhereTheyWere() {
        start()
        val was = shelf.at(3)
        shelf.step(to = 1)
        shelf.opens(at = 1)
        assertEquals("the first frame", was, shelf.at(3))
        assertEquals("the open card is in the spot", 0, shelf.at(1))
        pass(1000)
        assertEquals(was - 100, shelf.at(3))
        shelf.step(to = 0)
        shelf.opens(at = 0)
        assertEquals("back", was - 100, shelf.at(3))
        assertEquals(0, shelf.at(0))
        // The card that closed comes out from under the open one, 250 wide.
        assertEquals(150, shelf.at(1))
        assertEquals(100, shelf.cards[1].clipBounds.left)
        pass(1000)
        assertNull(shelf.cards[1].clipBounds)
        assertEquals(was, shelf.at(3))
    }

    @Test fun aCardThatOpensInAnotherRowMovesTheOnesAfterIt() {
        start()
        below.step(to = 0)
        below.opens(at = 0)
        assertEquals(100, below.at(1))
        pass(1000)
        assertEquals(250, below.at(1))
    }

    @Test fun aKeyEndsTheSlideAndAnArrowHeldSkipsIt() {
        start()
        shelf.step(to = 1)
        shelf.opens(at = 1)
        now += 1000
        rail.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT, 0))
        assertEquals("at its end", 350, shelf.at(3))
        shelf.step(to = 2, after = 100)
        shelf.opens(at = 2)
        assertEquals("held", 250, shelf.at(3))
    }

    @Test fun withTheArrowHeldTheRowKeepsTheFocusInTheSpotByItself() {
        start()
        shelf.step(to = 1)
        shelf.opens(at = 1)
        for (card in 2..5) {
            shelf.step(to = card, after = 100, repeat = card)
            assertEquals("with the last card still open", 0, shelf.at(card))
        }
        // React Native closes it, and says where the row was some steps ago.
        shelf.opens(at = -1)
        assertEquals(0, shelf.at(5))
        shelf.scroll.scrollTo(300, 0)
        page.viewTreeObserver.dispatchOnPreDraw()
        assertEquals("a word that comes late", 0, shelf.at(5))
        shelf.step(to = 4, after = 100, repeat = 6)
        assertEquals("back", 0, shelf.at(4))
        shelf.opens(at = 4)
        assertEquals("open", 0, shelf.at(4))
    }

    /** The frame Android draws before React Native hears of the step. */
    private fun frame() = page.viewTreeObserver.dispatchOnPreDraw()

    @Test fun aStepBringsTheNextCardToTheSpotBeforeItOpens() {
        start()
        val was = shelf.at(3)
        shelf.step(to = 1)
        frame()
        assertEquals("the ring is in the spot", 0, shelf.at(1))
        assertEquals("the others slide from where they were", was, shelf.at(3))
        pass(1000)
        assertEquals("and leave the card the room it opens in", was - 100, shelf.at(3))
        shelf.opens(at = 1)
        assertEquals(0, shelf.at(1))
        assertEquals("so nothing jumps", was - 100, shelf.at(3))
        pass(1000)
        assertEquals(was - 100, shelf.at(3))
    }

    @Test fun aCardThatOpensDuringTheSlideDoesNotMoveIt() {
        start()
        shelf.step(to = 1)
        frame()
        pass(48)
        val on = shelf.at(3)
        shelf.opens(at = 1)
        assertEquals(on, shelf.at(3))
        shelf.step(to = 0)
        frame()
        assertEquals("back", 0, shelf.at(0))
        assertEquals("the one that was open goes from the spot", 0, shelf.at(1))
        assertEquals("under the new one", 100, shelf.cards[1].clipBounds.left)
        pass(1000)
        val there = shelf.at(3)
        shelf.opens(at = 0)
        assertEquals(there, shelf.at(3))
    }

    @Test fun quickPressesKeepTheFocusInTheSpotWhateverOpensLate() {
        start()
        shelf.step(to = 1)
        frame()
        shelf.step(to = 2, after = 100)
        frame()
        assertEquals("before the first one opened", 0, shelf.at(2))
        assertEquals("with room to open", 250, shelf.at(3))
        shelf.opens(at = 1)
        assertEquals("the one she passed opens late", 0, shelf.at(2))
        assertEquals(250, shelf.at(3))
        shelf.opens(at = 2)
        assertEquals(0, shelf.at(2))
        assertEquals(250, shelf.at(3))
    }

    @Test fun aStepToVerTodosLeavesTheLastTitleOpenInTheSpot() {
        shelf.cards[2].getChildAt(0).tag = "poster/0/ver-todos"
        start()
        shelf.step(to = 1)
        shelf.opens(at = 1)
        pass(1000)
        shelf.step(to = 2)
        frame()
        assertEquals("the last title", 0, shelf.at(1))
        assertEquals("Ver todos", 250, shelf.at(2))
        shelf.step(to = 1)
        frame()
        assertEquals("back", 0, shelf.at(1))
        // Held, the ring stays in the spot, and so does Ver todos.
        shelf.step(to = 2, after = 100, repeat = 1)
        frame()
        assertEquals("held", 0, shelf.at(2))
        shelf.step(to = 1)
        frame()
        assertEquals("back from there (#5024)", 0, shelf.at(1))
    }

    @Test fun anotherKeyBeforeItOpensLeavesNoRoomBehind() {
        start()
        shelf.step(to = 1)
        frame()
        pass(1000)
        below.step(to = 0)
        shelf.opens(at = -1)
        assertEquals(100, shelf.cards[2].left - shelf.cards[1].left + shelf.cards[2].translationX.toInt())
    }

    @Test fun leftWaitsOnACardWhileTheOneBeforeItIsNotDrawn() {
        val menu = FrameLayout(activity).apply { tag = "menu" }
        val item = Button(activity).apply { isFocusableInTouchMode = true }
        menu.addView(item)
        page.addView(menu)
        fun left(): Boolean {
            menu.layout(-100, 0, -10, 100)
            item.layout(0, 0, 90, 100)
            now += 1000
            return rail.dispatchKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_LEFT, 0))
        }
        for ((index, card) in shelf.cards.withIndex()) card.getChildAt(0).tag = "poster/0/$index"
        start()
        assertFalse("from the first card it opens the menu", left())
        assertSame(item, shelf.cards[0].getChildAt(0).focusSearch(View.FOCUS_LEFT))
        shelf.step(to = 1)
        shelf.opens(at = 1)
        assertFalse("to the card before", left())
        // As React leaves the room of a card it has not drawn.
        shelf.track.removeView(shelf.cards[0])
        shelf.track.setPadding(100, 0, 300, 0)
        layout()
        assertTrue(left())
    }

    @Test fun nothingSlidesWithTheAnimationsOfTheSystemOff() {
        ReflectionHelpers.callStaticMethod<Unit>(
            ValueAnimator::class.java, "setDurationScale", ReflectionHelpers.ClassParameter.from(Float::class.java, 0f),
        )
        start()
        shelf.step(to = 1)
        shelf.opens(at = 1)
        assertEquals(350, shelf.at(3))
    }
}
