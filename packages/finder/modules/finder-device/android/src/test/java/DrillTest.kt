package cloud.temestudo.finder

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

// A drill for #2999, removed before the merge: fails once, then passes.
class DrillTest {
    @Test
    fun drill() {
        val seen = File(System.getProperty("java.io.tmpdir"), "drill-seen")
        assertTrue("the first run", !seen.createNewFile())
    }
}
