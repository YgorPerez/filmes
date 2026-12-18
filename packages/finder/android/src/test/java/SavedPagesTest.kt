package cloud.temestudo.finder

import android.app.Application
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class SavedPagesTest {
    private fun page(savedAt: String, page: String) = """{"savedAt":"$savedAt","page":$page}"""

    @Test fun aPageSheSawIsThereOnTheNextLaunch() {
        val app = RuntimeEnvironment.getApplication()
        SavedPages(app).write("prateleiras:{\"person\":\"ana\"}", page("2026-12-17T20:00:00Z", """{"films":[1]}"""))
        val read = JSONObject(requireNotNull(SavedPages(app).read("prateleiras:{\"person\":\"ana\"}")))
        assertEquals("2026-12-17T20:00:00Z", read.getString("savedAt"))
        assertEquals(1, read.getJSONObject("page").getJSONArray("films").length())
        assertNull(SavedPages(app).read("prateleiras:{\"person\":\"bia\"}"))
    }

    @Test fun signingOutOfTheContaForgetsOnlyHerPages() {
        val app = RuntimeEnvironment.getApplication()
        val pages = SavedPages(app)
        pages.write("perfis:{}", page("2026-12-17T20:00:00Z", "{}"))
        pages.write("conta:{\"path\":\"perfil\"}", page("2026-12-17T20:00:00Z", "{}"))
        pages.clear("conta:")
        assertNull(pages.read("conta:{\"path\":\"perfil\"}"))
        assertNotNull(pages.read("perfis:{}"))
        pages.clear("")
        assertNull(pages.read("perfis:{}"))
    }

    @Test fun leavingTheProfileForgetsOnlyHerPages() {
        val app = RuntimeEnvironment.getApplication()
        val pages = SavedPages(app)
        val saved = page("2026-12-17T20:00:00Z", "{}")
        pages.write("prateleiras:{\"person\":\"ana\"}", saved)
        pages.write("titulo:{\"person\":\"ana\",\"film\":\"tt1\"}", saved)
        pages.write("sessao:{\"attendees\":[\"bia\",\"ana\"]}", saved)
        pages.write("prateleiras:{\"person\":\"anabela\"}", saved)
        pages.write("perfis:{}", saved)
        pages.forgetPerson("ana")
        assertNull(pages.read("prateleiras:{\"person\":\"ana\"}"))
        assertNull(pages.read("titulo:{\"person\":\"ana\",\"film\":\"tt1\"}"))
        assertNull(pages.read("sessao:{\"attendees\":[\"bia\",\"ana\"]}"))
        assertNotNull(pages.read("prateleiras:{\"person\":\"anabela\"}"))
        assertNotNull(pages.read("perfis:{}"))
    }

    @Test fun onlyTheLatestPagesStay() {
        val app = RuntimeEnvironment.getApplication()
        val pages = SavedPages(app, limit = 2)
        pages.write("episodios:1", page("2026-12-17T20:00:01Z", "{}"))
        pages.write("episodios:2", page("2026-12-17T20:00:02Z", "{}"))
        pages.write("episodios:3", page("2026-12-17T20:00:03Z", "{}"))
        assertNull(pages.read("episodios:1"))
        assertNotNull(pages.read("episodios:2"))
        assertNotNull(pages.read("episodios:3"))
    }
}
