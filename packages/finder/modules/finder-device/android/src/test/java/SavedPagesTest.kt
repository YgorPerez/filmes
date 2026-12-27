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
    private val today = java.time.Instant.parse("2026-12-18T00:00:00Z").toEpochMilli()
    private fun reopen() = SavedPages(RuntimeEnvironment.getApplication(), now = { today })
    private fun page(savedAt: String, page: String) = """{"savedAt":"$savedAt","page":$page}"""

    @Test fun aPageSheSawIsThereOnTheNextLaunch() {
        reopen().write("prateleiras:{\"person\":\"ana\"}", page("2026-12-17T20:00:00Z", """{"films":[1]}"""))
        val read = JSONObject(requireNotNull(reopen().read("prateleiras:{\"person\":\"ana\"}")))
        assertEquals("2026-12-17T20:00:00Z", read.getString("savedAt"))
        assertEquals(1, read.getJSONObject("page").getJSONArray("films").length())
        assertNull(reopen().read("prateleiras:{\"person\":\"bia\"}"))
    }

    @Test fun anEpisodePageKeepsWhetherItCoveredSpoilers() {
        val key = """episodios:{"person":"ana","show":"tt1"}"""
        reopen().write(key, """{"savedAt":"2026-12-17T20:00:00Z","page":{},"hideSpoilers":true}""")
        assertTrue(JSONObject(requireNotNull(reopen().read(key))).optBoolean("hideSpoilers"))
    }

    @Test fun signingOutOfTheContaForgetsOnlyHerPages() {
        val pages = reopen()
        pages.write("perfis:{}", page("2026-12-17T20:00:00Z", "{}"))
        pages.write("conta:{\"path\":\"perfil\"}", page("2026-12-17T20:00:00Z", "{}"))
        pages.clear("conta:")
        assertNull(pages.read("conta:{\"path\":\"perfil\"}"))
        assertNotNull(pages.read("perfis:{}"))
        pages.clear("")
        assertNull(pages.read("perfis:{}"))
    }

    @Test fun leavingTheProfileForgetsOnlyHerPages() {
        val pages = reopen()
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

    @Test fun pageEvictionAndClearingLeaveTheDownloadedCopyPlayable() {
        val app = RuntimeEnvironment.getApplication()
        val downloads = DownloadStore(app)
        val film = Download("ana", "Ana", "tt1", "Lua", 720)
        downloads.Pending(film) { true }.use {
            it.copy("clip".byteInputStream(), 4) {}
            it.publish()
        }
        val pages = SavedPages(app, limit = 1, now = { today })
        val key = """titulo:{"person":"ana","film":"tt1"}"""
        pages.write(key, page("2026-12-17T20:00:01Z", "{}"))
        pages.write("""titulo:{"person":"ana","film":"tt2"}""", page("2026-12-17T20:00:02Z", "{}"))
        assertNull(pages.read(key))
        pages.clear("")
        assertEquals("clip", DownloadStore(app).file("ana", "tt1")!!.readText())
    }

    @Test fun onlyTheLatestPagesStay() {
        val app = RuntimeEnvironment.getApplication()
        val pages = SavedPages(app, limit = 2, now = { today })
        pages.write("episodios:{\"person\":\"ana\",\"show\":\"1\"}", page("2026-12-17T20:00:01Z", "{}"))
        pages.write("episodios:{\"person\":\"ana\",\"show\":\"2\"}", page("2026-12-17T20:00:02Z", "{}"))
        pages.write("episodios:{\"person\":\"ana\",\"show\":\"3\"}", page("2026-12-17T20:00:03Z", "{}"))
        assertNull(pages.read("episodios:{\"person\":\"ana\",\"show\":\"1\"}"))
        assertNotNull(pages.read("episodios:{\"person\":\"ana\",\"show\":\"2\"}"))
        assertNotNull(pages.read("episodios:{\"person\":\"ana\",\"show\":\"3\"}"))
    }

    @Test fun eachReaderKeepsFiftyPagesAcrossRestartsForOneWeek() {
        val app = RuntimeEnvironment.getApplication()
        var now = java.time.Instant.parse("2026-12-17T20:00:00Z").toEpochMilli()
        val pages = SavedPages(app, now = { now })
        fun key(person: String, n: Int) = """titulo:{"person":"$person","film":"$n"}"""
        for (n in 0..50) {
            val saved = page(java.time.Instant.ofEpochMilli(now++).toString(), "{}")
            pages.write(key("ana", n), saved)
            if (n == 0) pages.write(key("bia", n), saved)
        }
        assertNull(pages.read(key("ana", 0)))
        assertNotNull(pages.read(key("ana", 1)))
        assertNotNull(pages.read(key("bia", 0)))
        val reopened = SavedPages(app, now = { now })
        now = java.time.Instant.parse("2026-12-24T19:59:59.999Z").toEpochMilli()
        assertNotNull(reopened.read(key("bia", 0)))
        now++
        assertNull(reopened.read(key("bia", 0)))
        assertNotNull(reopened.read(key("ana", 1)))
    }
}
