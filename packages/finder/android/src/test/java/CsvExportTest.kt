package cloud.temestudo.finder

import java.io.IOException
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

@org.junit.runner.RunWith(org.robolectric.RobolectricTestRunner::class)
@org.robolectric.annotation.Config(sdk = [35], application = android.app.Application::class)
class CsvExportTest {
    @get:Rule val folder = TemporaryFolder()

    @Test fun cancellingTheDestinationDoesNotRequestPersonalData() {
        val activity = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().get()
        val picker = CsvPicker { it.run() }
        var outcome = ""
        picker.choose(activity, CsvExport("ana", "imdb"), { outcome = it }) {
            throw AssertionError("cancelled picker fetched a file")
        }
        val selection = org.robolectric.Shadows.shadowOf(activity).nextStartedActivityForResult
        assertEquals(android.content.Intent.ACTION_CREATE_DOCUMENT, selection.intent.action)
        assertEquals("filmes-ana-imdb.csv", selection.intent.getStringExtra(android.content.Intent.EXTRA_TITLE))
        picker.onActivityResult(activity, selection.requestCode, android.app.Activity.RESULT_CANCELED, null)
        assertEquals("cancelled", outcome)
    }

    @Test fun onlyCompleteFilesForTheSelectedPersonSurvive() {
        for (person in listOf("bruno", "ana")) {
            val file = folder.newFile("$person.csv")
            val text = "Title,Rating\r\nFilme de $person,8\r\n"
            val export = CsvExport(person, "imdb")
            val result = export.save(
                { 200 to JSONObject().put("person", person).put("format", "imdb").put("content", text).toString() },
                { file.outputStream() }, { file.delete() }
            )
            assertEquals("saved", result)
            assertEquals(text, file.readText())
        }
    }

    @Test fun denialMismatchAndInterruptionRemoveTheNewDocument() {
        val export = CsvExport("ana", "imdb")
        for (response in listOf(403 to "", 200 to "{\"person\":\"bruno\"}", 200 to "{\"person\":\"ana\",\"format\":\"imdb\",\"content\":\"data\"}")) {
            val file = folder.newFile()
            val result = export.save({ response }, {
                file.writeText("partial")
                throw IOException()
            }, { file.delete() })
            assertEquals(if (response.second.contains("data")) "interrupted" else "denied", result)
            assertFalse(file.exists())
        }
    }
}
