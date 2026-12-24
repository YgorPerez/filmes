package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class LastViewersTest {
    @Test fun keepsTheLastChoiceOfThisCasaUntilSignOut() {
        val app = RuntimeEnvironment.getApplication()
        LastViewers(app).save("""{"household":"casa","people":["bruno","iara"],"chooser":"iara"}""")
        val read = LastViewers(app).read("casa")
        assertEquals("iara", read?.getString("chooser"))
        assertEquals(2, read?.getJSONArray("people")?.length())
        assertNull(LastViewers(app).read("outra"))
        LastViewers(app).clear()
        assertNull(LastViewers(app).read("casa"))
    }

    @Test fun changingProfilesKeepsTheChoice() {
        val app = RuntimeEnvironment.getApplication()
        LastViewers(app).save("""{"household":"casa","people":["iara"],"chooser":"iara"}""")
        LastViewers(app).save("""{"people":[],"chooser":"","switching":true}""")
        assertEquals("iara", LastViewers(app).read("casa")?.getString("chooser"))
    }

    @Test fun leavingTheProfileForgetsTheChoice() {
        val app = RuntimeEnvironment.getApplication()
        LastViewers(app).save("""{"household":"casa","people":["iara"],"chooser":"iara"}""")
        LastViewers(app).save("""{"household":"casa","people":[],"chooser":""}""")
        assertNull(LastViewers(app).read("casa"))
    }
}
