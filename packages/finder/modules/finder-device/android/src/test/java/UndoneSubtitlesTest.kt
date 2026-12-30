package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class UndoneSubtitlesTest {
    private var now = 0L
    private val kept get() = UndoneSubtitles(RuntimeEnvironment.getApplication()) { now }
    private fun of(file: String) = kept.of(file)!!.all()

    @Test fun staysSevenDaysInItsFileOrUntilAskedFor() {
        kept.of("one")!!.keep("a", true)
        kept.of("one")!!.keep("b", true)
        now = 6 * DAY
        assertEquals(setOf("a", "b"), of("one"))
        assertEquals(emptySet<String>(), of("two"))
        kept.of("one")!!.keep("a", false)
        assertEquals(setOf("b"), of("one"))
        now = 7 * DAY
        assertEquals(emptySet<String>(), of("one"))
        assertNull(kept.of(""))
    }

    @Test fun keepsTheNewestAndNoneOnceForgotten() {
        for (n in 0..300) kept.of("$n")!!.keep("a", true)
        assertEquals(emptySet<String>(), of("0"))
        assertEquals(setOf("a"), of("1"))
        kept.forget()
        assertEquals(emptySet<String>(), of("1"))
    }

    private companion object {
        const val DAY = 24 * 3_600_000L
    }
}
