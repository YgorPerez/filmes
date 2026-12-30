package cloud.temestudo.finder

import android.app.Application
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The words of the player's lists stay right, and the system is asked for each only once (#5292). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class OfTagTest {
    @Test fun theSystemIsAskedOnceForEachTag() {
        val asked = mutableListOf<String>()
        val said = OfTag { tag -> asked += tag; tag.uppercase() }
        assertEquals(listOf("PT", "EN", "PT", "EN"), listOf("pt", "en", "pt", "en").map { said(it) })
        assertEquals(listOf("pt", "en"), asked)
    }

    @Test fun tagsOfOneLanguageKeepTheirOwnWords() {
        repeat(2) {
            assertEquals(listOf("por", "por", "deu"), listOf("pt-BR", "pt_PT", "ger").map(::language))
            assertEquals("espanhol latino", languageInWords("es-419"))
            assertEquals("Alemão", languageName("de"))
        }
    }

    @Test fun eachSizeKeepsItsOwnDecimals() {
        assertEquals("1,5 GB", sizeLabel(1_610_612_736))
        assertEquals("700 MB", sizeLabel(734_003_200))
        assertEquals("2,8 GB", sizeLabel(3_006_477_107))
    }
}
