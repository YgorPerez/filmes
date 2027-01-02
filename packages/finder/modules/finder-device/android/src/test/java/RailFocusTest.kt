package cloud.temestudo.finder

import android.animation.ValueAnimator
import android.app.Activity
import android.app.Application
import android.provider.Settings
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import com.facebook.react.internal.featureflags.ReactNativeFeatureFlagsForTests
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.LengthPercentage
import com.facebook.react.uimanager.LengthPercentageType
import com.facebook.react.uimanager.style.BorderRadiusProp
import com.facebook.react.views.scroll.ReactScrollView
import com.facebook.react.views.scroll.ReactScrollViewHelper
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.LooperMode
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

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

    /** Início kept unseen under the film's page, which has the remote; then Back, as React Native shows it. */
    private inner class Return {
        private fun page() = LinearLayout(activity).apply { tag = "shell-page"; root.addView(this) }
        private fun LinearLayout.piece() = Button(activity).apply { isFocusableInTouchMode = true }.also(::addView)
        private val home = page()
        val above = home.piece()
        val card = home.piece()
        private val film = page()
        val play = film.piece()

        init {
            assertTrue(card.requestFocus())
            assertTrue(play.requestFocus())
            home.visibility = View.INVISIBLE
        }

        fun shows() {
            home.visibility = View.VISIBLE
            film.tag = "leaving"
            film.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
            assertSame("Android leaves it on the film's page", play, root.findFocus())
        }

        fun up() {
            key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_UP)
            assertSame("the arrow finds the remote on Início", card, root.findFocus())
            assertTrue(above.requestFocus())
        }
    }

    @Test fun thePageBackShowsHasTheRemoteInItsFirstFrame() = Return().run {
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame("the page she is on keeps it", play, root.findFocus())
        shows()
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame(card, root.findFocus())
    }

    @Test fun anArrowRightAfterBackIsNotUndoneWhenTheJavaScriptAsksForTheCard() = Return().run {
        shows()
        up()
        repeat(2) {
            assertTrue(card.requestFocus())
            root.viewTreeObserver.dispatchOnPreDraw()
            assertSame(above, root.findFocus())
        }
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)
        assertTrue(card.requestFocus())
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame("her own arrow goes back to it", card, root.findFocus())
    }

    @Test fun afterAnotherKeyThePageMayTakeTheRemoteToThatCardAgain() = Return().run {
        shows()
        up()
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(card.requestFocus())
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame(card, root.findFocus())
    }

    @Test fun aNewPageTakesNoFocusFromHere() = Return().run {
        val next = LinearLayout(activity).apply { tag = "shell-page"; root.addView(this) }
        (play.parent as View).tag = "leaving"
        next.addView(Button(activity).apply { isFocusableInTouchMode = true })
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame(play, root.findFocus())
    }

    private fun key(action: Int, code: Int) = rail.dispatchKeyEvent(KeyEvent(action, code))

    /** To what has the focus, as the window hands it on. */
    private fun ok(action: Int) = KeyEvent(action, KeyEvent.KEYCODE_DPAD_CENTER).let {
        if (!rail.dispatchKeyEvent(it)) root.findFocus().dispatchKeyEvent(it)
    }

    /** OK on Início, and Down to Explorar before Início is there: its card comes with the focus in it. */
    private fun walksOnBeforeThePage(): Pair<View, View> {
        val home = item("menu/today")
        val explore = item("menu/explore")
        assertTrue(home.requestFocus())
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        key(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_CENTER)
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)
        assertTrue(explore.requestFocus())
        return explore to Button(activity).apply {
            tag = "poster/0/film"
            isFocusableInTouchMode = true
            assertTrue(requestFocus())
        }
    }

    @Test fun aPageThatComesLateLeavesTheRemoteOnTheItemSheWalkedTo() {
        val (explore, card) = walksOnBeforeThePage()
        root.addView(card)
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame(explore, root.findFocus())
        assertEquals("the menu still names it", "menu/explore", told.last())
        assertTrue(card.requestFocus())
        key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)
        assertSame("the next key is the menu's too", explore, root.findFocus())
        assertTrue(key(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_RIGHT))
        assertSame(card, root.findFocus())
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame(card, root.findFocus())
    }

    @Test fun aPressOnTheItemSheCameInByIsWholeToo() {
        val home = item("menu/today")
        val card = item("poster/0/film")
        var opened = 0
        home.setOnClickListener { opened++ }
        assertTrue(home.requestFocus())
        ok(KeyEvent.ACTION_DOWN)
        assertTrue(card.requestFocus())
        ok(KeyEvent.ACTION_UP)
        assertEquals(1, opened)
    }

    @Test fun okThatWentDownOnTheMenuBeforeThePageCameStillOpensItsItem() {
        val (explore, card) = walksOnBeforeThePage()
        var opened = 0
        explore.setOnClickListener { opened++ }
        ok(KeyEvent.ACTION_DOWN)
        root.addView(card)
        ok(KeyEvent.ACTION_UP)
        assertEquals(1, opened)
        assertTrue("the page she asked for has the remote", card.requestFocus())
        root.viewTreeObserver.dispatchOnPreDraw()
        assertSame(card, root.findFocus())
    }

    /** Filtros, two lines of three posters and Mais resultados, narrow and at the left. */
    private inner class Grid {
        private fun piece(parent: ViewGroup, key: String?, left: Int, top: Int) = Button(activity).apply {
            tag = key
            isFocusableInTouchMode = true
            parent.addView(this)
            layout(left, top, left + 100, top + 100)
        }
        private val page = LinearLayout(activity).also { root.addView(it); root.layout(0, 0, 900, 900); it.layout(0, 0, 900, 900) }
        val filters = piece(page, null, 0, 0)
        private val grid = LinearLayout(activity).apply { tag = "grid"; page.addView(this); layout(200, 100, 800, 500) }
        val posters = List(6) { piece(grid, null, it % 3 * 200, it / 3 * 200) }
        val more = piece(page, "grid/more", 200, 600)
        fun up(repeat: Int = 0) = rail.dispatchKeyEvent(KeyEvent(0, 0, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_UP, repeat))
    }

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun heldDownFromFiltersCannotPullTheSecondRowBack() =
        downFromFilters(1)

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun tappingDownAgainDuringTheFiltersScrollKeepsTheSecondRow() =
        downFromFilters(0)

    private fun downFromFilters(repeat: Int) {
        ReactNativeFeatureFlagsForTests.setUp()
        val page = object : ReactScrollView(activity) {
            // This test has no JS bridge to receive scroll events.
            override fun onScrollChanged(x: Int, y: Int, oldX: Int, oldY: Int) = Unit
        }.apply {
            tag = "explore"
            isVerticalFadingEdgeEnabled = false
            root.addView(this, 400, 200)
        }
        val content = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL; page.addView(this) }
        val filters = Button(activity).apply { isFocusableInTouchMode = true; content.addView(this, 400, 120) }
        val grid = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            tag = "grid"
            content.addView(this, 400, 360)
        }
        val cards = List(3) { Button(activity).apply { isFocusableInTouchMode = true; grid.addView(this, 400, 120) } }
        fun exact(px: Int) = View.MeasureSpec.makeMeasureSpec(px, View.MeasureSpec.EXACTLY)
        page.measure(exact(400), exact(200))
        page.layout(0, 0, 400, 200)
        content.measure(exact(400), exact(480))
        content.layout(0, 0, 400, 480)
        fun down(repeat: Int) {
            val now = android.os.SystemClock.uptimeMillis()
            rail.dispatch(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN, repeat), page::dispatchKeyEvent)
        }
        fun draw(ms: Long) {
            ShadowSystemClock.advanceBy(Duration.ofMillis(ms))
            root.viewTreeObserver.dispatchOnPreDraw()
            page.computeScroll()
        }
        assertTrue(filters.requestFocus())
        draw(1000)
        down(0)
        assertSame(cards[0], root.findFocus())
        draw(60)
        assertTrue("platform scroll is in flight: ${page.scrollY}", page.scrollY in 1..39)
        down(repeat)
        assertSame(cards[1], root.findFocus())
        assertEquals(160, page.scrollY)
        for (ms in listOf(16L, 80L, 200L)) {
            draw(ms)
            assertSame(cards[1], root.findFocus())
            assertEquals("the old platform scroll must not return", 160, page.scrollY)
        }
    }

    @Test @Config(sdk = [25]) @LooperMode(LooperMode.Mode.PAUSED)
    fun exploreStaysAtTheDestinationWithAnimationsDisabledOnApi25() {
        Settings.Global.putFloat(activity.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        exploreArrow(animated = false)
    }

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun exploreReachesTheNextRowBeforeAnotherTapAndOkAlreadyOpensIt() =
        exploreArrow(animated = true)

    @Test @Config(sdk = [25]) @LooperMode(LooperMode.Mode.PAUSED)
    fun exploreUsesTimeSpentMovingFocusBeforeTheFirstDraw() =
        exploreArrow(animated = true, focusMillis = 12)

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun aRepeatInsideTheFocusChangeKeepsTheLastRow() =
        exploreArrow(animated = true, nestedRepeat = 1)

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun aTapInsideTheFocusChangeKeepsTheLastRow() =
        exploreArrow(animated = true, nestedRepeat = 0)

    @Test @LooperMode(LooperMode.Mode.PAUSED) fun nestedRepeatsStayAtTheLastRowWithoutSliding() =
        exploreArrow(animated = true, nestedRepeat = 2, firstRepeat = 1)

    private fun exploreArrow(animated: Boolean, focusMillis: Long = 0, nestedRepeat: Int? = null, firstRepeat: Int = 0) {
        val page = ScrollView(activity).apply {
            tag = "explore"
            isVerticalFadingEdgeEnabled = false
            root.addView(this, 400, 300)
        }
        val grid = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            tag = "grid"
            page.addView(this)
        }
        var opened = -1
        val posters = List(4) { index ->
            Button(activity).apply {
                isFocusableInTouchMode = true
                setOnClickListener { opened = index }
                grid.addView(this, 400, 200)
            }
        }
        page.measure(View.MeasureSpec.makeMeasureSpec(400, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(300, View.MeasureSpec.EXACTLY))
        page.layout(0, 0, 400, 300)
        fun frame(ms: Long) {
            ShadowSystemClock.advanceBy(Duration.ofMillis(ms))
            root.viewTreeObserver.dispatchOnPreDraw()
            page.computeScroll()
        }
        fun arrow(code: Int, repeat: Int = 0) {
            val now = android.os.SystemClock.uptimeMillis()
            val event = KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, repeat)
            rail.dispatch(event, page::dispatchKeyEvent)
        }
        assertTrue(posters.first().requestFocus())
        frame(1000)
        if (nestedRepeat != null) {
            posters[1].setOnFocusChangeListener { _, focused ->
                if (focused) arrow(KeyEvent.KEYCODE_DPAD_DOWN, nestedRepeat)
            }
            arrow(KeyEvent.KEYCODE_DPAD_DOWN, firstRepeat)
            assertSame(posters[2], root.findFocus())
            assertTrue(page.isSmoothScrollingEnabled)
            frame(40)
            if (firstRepeat == 0) assertTrue(page.scrollY in 1..299) else assertEquals(300, page.scrollY)
            frame(150)
            assertEquals(300, page.scrollY)
            assertSame(posters[2], root.findFocus())
            return
        }
        if (focusMillis > 0) posters[1].setOnFocusChangeListener { _, focused ->
            if (focused) ShadowSystemClock.advanceBy(Duration.ofMillis(focusMillis))
        }
        arrow(KeyEvent.KEYCODE_DPAD_DOWN)
        assertSame(posters[1], root.findFocus())
        frame(0)
        when {
            !animated -> assertEquals(100, page.scrollY)
            focusMillis == 0L -> assertEquals("no destination flash", 0, page.scrollY)
            else -> assertTrue("first draw should be in motion, got ${page.scrollY}", page.scrollY in 1..99)
        }
        frame(40)
        if (!animated) {
            assertEquals("no intermediate frame", 100, page.scrollY)
            frame(200)
            assertEquals(100, page.scrollY)
            return
        }
        assertTrue("the page slides", page.scrollY in 1..99)
        ok(KeyEvent.ACTION_DOWN)
        ok(KeyEvent.ACTION_UP)
        assertEquals(1, opened)
        frame(110)
        assertEquals("in place by the next tap", 100, page.scrollY)
        assertTrue(page.isSmoothScrollingEnabled)

        frame(500)
        told.clear()
        arrow(KeyEvent.KEYCODE_DPAD_DOWN)
        frame(40)
        assertTrue(page.scrollY in 101..299)
        arrow(KeyEvent.KEYCODE_DPAD_UP)
        assertSame(posters[1], root.findFocus())
        frame(200)
        assertEquals("the old slide cannot come back", 200, page.scrollY)
        assertEquals("one focus change per step", 2, told.size)
        arrow(KeyEvent.KEYCODE_DPAD_UP, repeat = 1)
        assertSame(posters.first(), root.findFocus())
        assertEquals(0, page.scrollY)
        arrow(KeyEvent.KEYCODE_DPAD_UP, repeat = 2)
        assertSame(posters.first(), root.findFocus())
        assertEquals(0, page.scrollY)
    }

    @Test fun upFromMoreResultsGoesBackToTheColumnSheLeft() = Grid().run {
        for (poster in posters.takeLast(3)) {
            assertTrue(poster.requestFocus())
            assertTrue(more.requestFocus())
            assertTrue(up())
            assertSame(poster, root.findFocus())
        }
    }

    @Test fun upHeldStopsOnTheFirstLineAndANewPressGoesOn() = Grid().run {
        assertTrue(posters[4].requestFocus())
        assertFalse("the line over it", up(repeat = 1))
        assertTrue(posters[1].requestFocus())
        assertTrue(up(repeat = 2))
        assertSame(posters[1], root.findFocus())
        assertFalse(up())
        assertTrue(filters.requestFocus())
        assertFalse("over the grid it goes on", up(repeat = 1))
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
