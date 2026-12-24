package cloud.temestudo.finder

import android.app.Activity
import android.app.Application
import android.content.Intent
import android.os.Looper
import android.provider.Settings
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.allViews
import java.io.File
import java.time.Duration
import okhttp3.OkHttpClient
import org.json.JSONObject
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

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, shadows = [SilentTitle::class])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PlayerLoadingTest {
    private val screen by lazy { PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient()) }
    private fun shown() = screen.allViews.filterIsInstance<TextView>()
        .filter { it.visibility == View.VISIBLE }.joinToString(" ") { it.text }

    private val bar get() = screen.allViews.filterIsInstance<ProgressBar>().single()
    private fun idle(ms: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
    private fun layOut(width: Int, height: Int) {
        screen.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        screen.layout(0, 0, width, height)
    }

    @Test fun theScreenSaysTheTitleAndOneShortLineInTheSitesWords() {
        val lines = golden.getJSONObject("loadingLines")
        screen.describe("T2E1 · Inverno", null)
        screen.search()
        assertEquals("T2E1 · Inverno ${lines.getString("searching")}", shown().trim())
        screen.connect()
        assertEquals("T2E1 · Inverno ${lines.getString("connecting")}", shown().trim())
        screen.buffer()
        assertEquals("T2E1 · Inverno ${lines.getString("preparing")}", shown().trim())
        screen.done()
        assertEquals(View.GONE, screen.visibility)
    }

    @Test fun aNoteTakesThePlaceOfTheStepAndGoesWithIt() {
        screen.search("Tentando fonte compatível · tentativa 2")
        assertEquals("Tentando fonte compatível · tentativa 2", shown().trim())
        screen.note("Tentando fonte compatível · tentativa 3")
        assertEquals("Tentando fonte compatível · tentativa 3", shown().trim())
        screen.connect()
        assertEquals("Conectando", shown().trim())
    }

    @Test fun theBarFollowsTheWaitAndNeverGoesBack() {
        screen.search()
        val seen = mutableListOf(bar.progress)
        fun look() { screen.estimate(); seen += bar.progress }
        repeat(20) { idle(500); look() }
        screen.connect(); look()
        idle(500); look()
        screen.buffer(); look()
        idle(60_000); look()
        assertEquals(seen.sorted(), seen)
        assertTrue(seen.toString(), seen.last() in 90..99)
        screen.done()
        screen.search()
        assertTrue(bar.progress < 10)
    }

    @Test
    @Config(qualifiers = "w360dp-h760dp-mdpi")
    fun largerTextKeepsTheTitleAndTheLineReadableOnANarrowPhone() {
        RuntimeEnvironment.setFontScale(1.5f)
        screen.describe("A incrível viagem de Vila Serena · T2E1", null)
        screen.search()
        screen.connect()
        screen.buffer()
        idle(5000)
        layOut(360, 760)
        for (line in screen.allViews.filterIsInstance<TextView>().filter { it.visibility == View.VISIBLE && it.text.isNotEmpty() }) {
            val layout = line.layout
            assertEquals(line.text.toString(), line.text.length, layout.getLineEnd(layout.lineCount - 1))
            assertEquals(line.text.toString(), 0, (0 until layout.lineCount).sumOf { layout.getEllipsisCount(it) })
        }
    }

    private val idleRules by lazy { golden.getJSONObject("idle") }
    private fun word(of: String, input: String) = idleRules.getJSONObject("words").getJSONObject(of).getString(input)

    @Test fun theGameWaitsAndSaysItIsThereAfterFiveSeconds() {
        val hint = word("hint", "touch")
        screen.search()
        idle(idleRules.getLong("hintAfterMs") - 100)
        assertEquals("Procurando fonte", shown().trim())
        // The next step does not start the wait over.
        screen.connect()
        idle(100)
        assertTrue(shown(), shown().contains(hint))
        okTap()
        assertFalse(shown(), shown().contains(hint))
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
        // The next opening starts calm again.
        screen.done()
        screen.search()
        assertEquals("Procurando fonte", shown().trim())
        idle(5000)
        assertTrue(shown(), shown().contains(hint))
        screen.message("Falha na conexão")
        assertEquals("Falha na conexão", shown().trim())
    }

    @Test fun aGameStartedBeforeTheHintNeverShowsIt() {
        screen.search()
        okTap()
        idle(6000)
        assertFalse(shown(), shown().contains(word("hint", "touch")))
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
    }

    @Test fun firstTapStartsTheGameAndTheNextOneIsAnAttempt() {
        screen.search()
        layOut(760, 360)
        fun touch(action: Int) = screen.dispatchTouchEvent(
            MotionEvent.obtain(0, 0, action, 380f, 180f, 0))
        assertTrue(touch(MotionEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
        assertFalse(shown(), shown().contains("Sequência"))
        touch(MotionEvent.ACTION_UP)
        idle(750)
        screen.buffer()
        assertTrue(touch(MotionEvent.ACTION_DOWN))
        assertTrue(shown(), shown().contains("Acertou! · Sequência 1"))
        screen.done()
        assertTrue(touch(MotionEvent.ACTION_UP))
        assertFalse(touch(MotionEvent.ACTION_DOWN))
    }

    @Test fun aTapOnCancelarIsNotTheGames() {
        var cancelled = 0
        Robolectric.buildActivity(Activity::class.java).setup().get().setContentView(screen)
        screen.search()
        screen.action.text = "Cancelar"
        screen.action.visibility = View.VISIBLE
        screen.action.setOnClickListener { cancelled++ }
        layOut(760, 360)
        val at = android.graphics.Rect(0, 0, screen.action.width, screen.action.height)
        screen.offsetDescendantRectToMyCoords(screen.action, at)
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP))
            screen.dispatchTouchEvent(MotionEvent.obtain(0, 0, action, at.exactCenterX(), at.exactCenterY(), 0))
        idle(0)
        assertEquals(1, cancelled)
        assertFalse(shown(), shown().contains("Acertar o corte"))
    }

    @Test fun remoteOkStartsThenScoresOnceAndItsReleaseNeverReachesTheNewVideo() {
        screen.connect()
        fun ok(action: Int, repeat: Int = 0) = screen.startupKey(
            KeyEvent(0, 0, action, KeyEvent.KEYCODE_DPAD_CENTER, repeat))
        assertTrue(ok(KeyEvent.ACTION_DOWN))
        idle(750)
        assertTrue(ok(KeyEvent.ACTION_DOWN, 1))
        assertFalse(shown(), shown().contains("Sequência"))
        assertTrue(ok(KeyEvent.ACTION_UP))
        assertTrue(ok(KeyEvent.ACTION_DOWN))
        assertTrue(shown().contains("Acertou"))
        screen.done()
        assertTrue(ok(KeyEvent.ACTION_DOWN, 1))
        assertTrue(ok(KeyEvent.ACTION_UP))
        assertFalse(ok(KeyEvent.ACTION_DOWN))
    }

    /** packages/finder/cut-game-golden.json, which the web's cut-game.ts writes. */
    private val golden by lazy {
        JSONObject(listOf("../../../cut-game-golden.json", "packages/finder/cut-game-golden.json").map(::File).first { it.exists() }.readText())
    }

    private fun okTap() {
        screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER))
        screen.startupKey(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_DPAD_CENTER))
    }

    @Test fun theCutGameKeepsTheWebsRulesAndStreak() {
        val rules = golden.getJSONObject("rules")
        assertEquals(rules.getLong("startPeriodMs"), CutRules.START_PERIOD_MS)
        assertEquals(rules.getLong("minPeriodMs"), CutRules.MIN_PERIOD_MS)
        assertEquals(rules.getDouble("speedUp"), CutRules.SPEED_UP, 0.0)
        assertEquals(rules.getDouble("startBand"), CutRules.START_BAND, 0.0)
        assertEquals(rules.getDouble("narrow"), CutRules.NARROW, 0.0)
        assertEquals(rules.getDouble("minBand"), CutRules.MIN_BAND, 0.0)
        screen.connect()
        okTap()
        val taps = golden.getJSONArray("taps")
        for (i in 0 until taps.length()) {
            val tap = taps.getJSONObject(i)
            idle(tap.getLong("waitMs"))
            okTap()
            assertTrue("tap ${i + 1}: ${shown()}", shown().contains(tap.getString("text")))
        }
    }

    @Test fun theRecordStaysOnTheDeviceForTheNextStartup() {
        screen.connect()
        okTap()
        repeat(2) {
            idle(if (it == 0) 750 else 1275)
            okTap()
        }
        assertTrue(shown(), shown().contains("Sequência 2 · Recorde 2"))
        screen.done()
        val next = PlayerLoading(RuntimeEnvironment.getApplication(), OkHttpClient())
        next.connect()
        repeat(2) { next.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)) }
        val text = next.allViews.filterIsInstance<TextView>().joinToString(" ") { it.text }
        assertTrue(text, text.contains("Errou! · Sequência 0 · Recorde 2"))
    }

    @Test fun failureReturnsOkToTheRecoveryActions() {
        screen.search()
        screen.message("Não foi possível conectar")
        screen.offer("Tentar novamente", "Cancelar")
        assertFalse(shown().contains("Acertar o corte"))
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER)))
    }

    @Test fun lookingForAnotherSourceKeepsTheGameOnThePhone() {
        screen.search()
        okTap()
        screen.search("Tentando fonte compatível · tentativa 2")
        screen.offer("Escolher fonte", "Cancelar")
        assertTrue(shown(), shown().contains(word("prompt", "touch")))
    }

    @Test fun navigatingHandsOkBackToTheControlsUntilTheNextStartup() {
        screen.search()
        val ok = KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER)
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_UP)))
        screen.buffer()
        assertFalse(screen.startupKey(ok))
        assertFalse(shown().contains("Acertar o corte"))
        screen.cancel()
        assertEquals(View.GONE, screen.visibility)
        assertFalse(screen.startupKey(ok))
        screen.connect()
        assertTrue(screen.startupKey(ok))
    }

    @Test fun theRemoteStandsOnTheGameUntilAnArrowGivesOkBack() {
        // A remote, not a finger: Android gives a button no focus in touch mode.
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        val activity = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().get()
        org.robolectric.Shadows.shadowOf(activity.getSystemService(android.app.UiModeManager::class.java))
            .currentModeType = android.content.res.Configuration.UI_MODE_TYPE_TELEVISION
        val tv = PlayerLoading(activity, OkHttpClient())
        activity.setContentView(tv)
        tv.search()
        tv.action.visibility = View.VISIBLE
        tv.holdFocus()
        assertFalse(tv.action.hasFocus())
        assertTrue(tv.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
        // A new step keeps the game.
        tv.buffer()
        tv.action.visibility = View.VISIBLE
        tv.holdFocus()
        assertFalse(tv.action.hasFocus())
        assertTrue(tv.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_DOWN)))
        assertTrue(tv.action.hasFocus())
    }

    @Test fun disabledAnimationsLeaveNeitherTheGameNorItsHint() {
        Settings.Global.putFloat(screen.context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        screen.search()
        screen.buffer()
        idle(6000)
        assertEquals("Preparando vídeo", shown().trim())
        assertFalse(screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_CENTER)))
        assertEquals("Preparando vídeo", shown().trim())
    }

    @Test
    @Config(qualifiers = "w360dp-h760dp-mdpi")
    fun theLinesStayPutFromTheCalmScreenThroughTheGame() {
        fun places(): List<Int> {
            layOut(360, 760)
            val lines = screen.allViews.filterIsInstance<TextView>().filter { it.visibility != View.GONE }.toList()
            return lines.map { it.top } + (lines.first().parent as View).top
        }
        screen.describe("Maré Baixa", null)
        screen.search()
        val start = places()
        screen.connect()
        assertEquals(start, places())
        idle(5000)
        assertTrue(shown(), shown().contains("Toque para jogar"))
        assertEquals(start, places())
        repeat(2) {
            okTap()
            assertEquals(start, places())
        }
        // A line that needs two rows has them from the start.
        screen.search("Procurando em 6 fontes em alemão ao mesmo tempo · 2 descartadas")
        assertEquals(start, places())
        screen.buffer()
        assertEquals(start, places())
        screen.startupKey(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_DPAD_LEFT))
        assertFalse(shown().contains("Sequência"))
        assertEquals(start, places())
    }

    /** The whole player on a TV, while the server looks for a source. */
    private fun onTheTv(run: SubtitlePlaceTest.Screen.(key: (Int) -> Unit) -> Unit) {
        androidx.test.platform.app.InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        shadowOf(RuntimeEnvironment.getApplication().packageManager).setSystemFeature("amazon.hardware.fire_tv", true)
        val intent = Intent().putExtra("viewing", """{"film":"tt9050701","title":"Vila Serena","household":"home",
            "attendees":["bruno"],"episode":{"episode":"tt9050713","season":2,"number":1,"title":"Inverno","code":"T2E1"}}""")
        val controller = Robolectric.buildActivity(SubtitlePlaceTest.Screen::class.java, intent).setup()
        try {
            val screen = controller.get()
            screen.run { key ->
                for (action in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) screen.dispatchKeyEvent(KeyEvent(action, key))
                idle(0)
            }
        } finally {
            controller.pause().stop().destroy()
        }
    }

    private fun texts(screen: Activity) = screen.window.decorView.allViews.filterIsInstance<PlayerLoading>().single()
        .allViews.filterIsInstance<TextView>().filter { it.isShown && it.text.isNotEmpty() }.map { it.text.toString() }.toList()

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvOkStartsTheGameAndVoltarLeaves() = onTheTv { key ->
        assertEquals(listOf("T2E1 · Inverno", "Procurando fonte", "Cancelar"), texts(this))
        idle(5000)
        assertEquals(listOf("T2E1 · Inverno", "Procurando fonte", word("hint", "tv"), "Cancelar"), texts(this))
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(texts(this).toString(), word("prompt", "tv") in texts(this))
        assertFalse(isFinishing)
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(texts(this).toString(), texts(this).any { "Sequência" in it })
        key(KeyEvent.KEYCODE_BACK)
        assertTrue(isFinishing)
    }

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvVoltarLeavesTheCalmScreen() = onTheTv { key ->
        key(KeyEvent.KEYCODE_BACK)
        assertTrue(isFinishing)
    }

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvOkIsCancelarsOnceItHasTheFocus() = onTheTv { key ->
        idle(5000)
        key(KeyEvent.KEYCODE_DPAD_DOWN)
        // A hint for an OK that would cancel is not shown.
        assertEquals(listOf("T2E1 · Inverno", "Procurando fonte", "Cancelar"), texts(this))
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(isFinishing)
    }

    @Config(qualifiers = "w960dp-h540dp-land-mdpi")
    @Test fun onTheTvAControlFocusedWithoutAnArrowKeepsItsOk() = onTheTv { key ->
        window.decorView.allViews.filterIsInstance<PlayerLoading>().single().action.requestFocus()
        key(KeyEvent.KEYCODE_DPAD_CENTER)
        assertTrue(isFinishing)
    }
}
