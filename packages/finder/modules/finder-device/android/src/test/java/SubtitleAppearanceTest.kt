package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.view.View.MeasureSpec
import androidx.media3.common.text.Cue
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/** The port of packages/finder/subtitle-appearance.ts, with the examples of its tests (#2057). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class SubtitleAppearanceTest {
    private val padrao = """"subtitleSize":"medium","subtitleStyle":"white","subtitleEdge":"outline",
        "subtitleBackground":0,"subtitleFont":"sans","subtitlePosition":"bottom""""

    private fun profile(extra: String = "") = SubtitleAppearance.of(JSONObject("{$padrao$extra}"))

    @Test fun thePresetsAreNamedInPortugueseAndPadraoIsWhiteMediumOutlinedAndBoxless() {
        assertEquals(listOf("Padrão", "Grande e legível", "Amarelo clássico", "Com fundo"), SUBTITLE_PRESETS.map { it.label })
        assertEquals("Padrão", profile().preset?.label)
    }

    @Test fun aProfileMatchesAPresetByItsLookWhateverElseItHoldsOneStepOffIsPersonalizada() {
        assertEquals("Padrão", profile(""","subtitleLanguage":"es","autoplay":false""").preset?.label)
        assertNull(profile(""","subtitleFont":"serif"""").preset)
        assertEquals("Com fundo", profile(""","subtitleEdge":"none","subtitleBackground":75""").preset?.label)
    }

    @Test fun aProfileFromBeforeTheNewFieldsLooksLikePadraoInItsSizeAndColour() {
        val old = SubtitleAppearance.of(JSONObject("""{"subtitleSize":"large","subtitleStyle":"yellow"}"""))
        assertEquals(SubtitleAppearance(size = "large", color = "yellow"), old)
        assertEquals(SubtitleAppearance(), SubtitleAppearance.of(null))
    }

    /** The site's looks have any size and colour (#3944): this app reads the nearest it knows, and sends that back. */
    @Test fun aLookOfTheSitesSlidersReadsAsTheNearestThisAppKnows() {
        val golden = JSONObject(listOf("../../../subtitle-look-golden.json", "packages/finder/subtitle-look-golden.json")
            .map(::File).first { it.exists() }.readText())
        val examples = golden.getJSONArray("before")
        for (i in 0 until examples.length()) {
            val example = examples.getJSONObject(i)
            val profile = JSONObject(golden.getJSONObject("standard").toString())
            example.getJSONObject("look").let { look -> look.keys().forEach { profile.put(it, look.get(it)) } }
            profile.put("subtitleSize", example.getString("size")).put("subtitleStyle", example.getString("style"))
            profile.put("subtitleBackground", 33).put("subtitlePosition", "41%")
            val read = SubtitleAppearance.of(profile)
            assertEquals(SubtitleAppearance(example.getString("size"), example.getString("style"), "outline", 33, "sans", "41%"), read)
            assertEquals(41, read.height)
            val sent = read.fields()
            for (field in sent.keys()) assertEquals(field, profile.get(field), sent.get(field))
        }
    }

    @Test fun theSizeScalesAsTheWebsAndTheBoxTakesTheEdgeColourAtItsOpacity() {
        val large = profile(""","subtitleSize":"large","subtitleBackground":75""")
        assertEquals(1.25f, large.scale)
        val style = large.captionStyle(0xFFFFFFFF.toInt(), 0xFF000000.toInt())
        assertEquals(0xBF000000.toInt(), style.backgroundColor)
        assertEquals(CaptionStyleCompat.EDGE_TYPE_OUTLINE, style.edgeType)
        assertEquals(listOf(.75f, .875f, 1f, 1.25f, 1.5f), APPEARANCE_CHOICES[0].third.map { SubtitleAppearance(size = it.first).scale })
        val yellow = profile(""","subtitleStyle":"yellow","subtitleEdge":"shadow","subtitleFont":"mono"""")
        assertEquals(CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, yellow.captionStyle(0, 0).edgeType)
        assertEquals(android.graphics.Typeface.MONOSPACE, yellow.captionStyle(0, 0).typeface)
        assertEquals(R.color.finder_subtitle_yellow, yellow.colorToken)
    }

    @Test fun theLinesSitLowAHigherOrAtTheTopAndClearTheBarsWhileTheyShow() {
        val bottom = SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION
        assertEquals(CuePlacement(bottom, null), SubtitleAppearance().placement())
        val room = CaptionRoom(top = .14f, bottom = .22f, ceiling = null)
        assertEquals(CuePlacement(.22f, null), SubtitleAppearance().placement(room))
        assertEquals(CuePlacement(.38f, null), SubtitleAppearance(position = "38%").placement(room))
        assertEquals(CuePlacement(.22f, null), SubtitleAppearance(position = "higher").placement())
        val top = SubtitleAppearance(position = "top")
        assertEquals(.06f, top.placement().topLine)
        assertEquals(.14f, top.placement(room).topLine)
        val placed = top.placement().place(listOf(Cue.Builder().setText("Inverno").build()))
        assertEquals(Cue.LINE_TYPE_FRACTION, placed.single().lineType)
        assertEquals(.06f, placed.single().line)
        assertEquals(Cue.ANCHOR_TYPE_START, placed.single().lineAnchor)
    }

    /** At the greatest height, the first of three lines was over the top of the picture (#3419). */
    @Test fun theHighestLinesStayInsideThePictureInEverySize() {
        for (size in APPEARANCE_CHOICES[0].third.map { it.first }) {
            val look = SubtitleAppearance(size = size, position = "80%")
            val text = Paint().apply { textSize = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * look.scale * 1000 }
            assertTrue(size, look.placement().bottomFraction * 1000 + 3 * text.fontSpacing < 1000)
            assertEquals(80, appearanceRow(look, false, {}) {}.lists.first().ruler!!.value)
        }
    }

    @Test fun heightChangesDialogueAndLeavesAPositionedSignAlone() {
        var look = SubtitleAppearance()
        appearanceRow(look, false, {}) { look = it }.lists.first().ruler!!.move(38)
        assertEquals(.38f, look.placement().bottomFraction)
        val sign = Cue.Builder().setText("Saída").setLine(.1f, Cue.LINE_TYPE_FRACTION).build()
        assertEquals(sign, look.copy(position = "top").placement().place(listOf(sign)).single())
    }

    @Test fun aparenciaDaLegendaOffersThePresetsThenPersonalizarWithEachOption() {
        var look = SubtitleAppearance()
        var open = false
        fun row() = appearanceRow(look, open, { open = true }) { look = it }
        assertEquals("Padrão", row().value)
        assertEquals("Legendas em imagem ou gravadas no vídeo não aceitam mudanças de estilo.", row().lists.single().note)
        assertEquals(listOf("Padrão", "Grande e legível", "Amarelo clássico", "Com fundo", "Personalizar"),
            row().lists.single().choices.map { it.label })
        row().lists.single().choices.last().pick()
        assertEquals(listOf(APPEARANCE, "Tamanho", "Cor do texto", "Borda", "Fundo", "Fonte", "Posição"), row().lists.map { it.title })
        row().lists.single { it.title == "Tamanho" }.choices.single { it.label == "Muito grande" }.pick()
        assertEquals("Personalizada", row().value)
        assertEquals("Personalizada", row().lists.first().choices.single { it.selected }.label)
        row().lists.first().choices.single { it.label == "Amarelo clássico" }.pick()
        assertEquals(SubtitleAppearance(color = "yellow", edge = "shadow"), look)
    }

    @Test fun theCuesMoveWithTheLookAndASampleStandsInWhileAparenciaIsOpen() {
        val playback = TitlePlayback(FinderPlaybackPlan("en", "en", "pt", false, SubtitleAppearance(position = "top")))
        val sent = mutableListOf<List<Cue>>()
        val cues = PlacedCues(object : androidx.media3.exoplayer.text.TextOutput {
            override fun onCues(cueGroup: androidx.media3.common.text.CueGroup) { sent += cueGroup.cues }
        }) { playback }
        cues.onCues(androidx.media3.common.text.CueGroup(listOf(Cue.Builder().setText("Inverno").build()), 0))
        assertEquals(.06f, sent.last().single().line)
        playback.captionRoom = CaptionRoom(top = .2f, bottom = .3f, ceiling = null)
        cues.again()
        assertEquals(.2f, sent.last().single().line)
        cues.onCues(androidx.media3.common.text.CueGroup.EMPTY_TIME_ZERO)
        assertTrue(sent.last().isEmpty())
        playback.sample = true
        cues.again()
        assertEquals("Assim fica a legenda", sent.last().single().text.toString())
    }

    /** The pixels of "Inverno" drawn in [look] on a 600 px square, the controls hidden. */
    private fun rendered(look: SubtitleAppearance, cue: Cue = Cue.Builder().setText("Inverno").build()): IntArray {
        val playback = TitlePlayback(FinderPlaybackPlan("en", "en", "pt", false, look))
        val player = titleView(RuntimeEnvironment.getApplication(), playback)
        playback.style(player)
        val view = requireNotNull(player.subtitleView)
        view.setCues(look.placement().place(listOf(cue)))
        val size = MeasureSpec.makeMeasureSpec(600, MeasureSpec.EXACTLY)
        view.measure(size, size)
        view.layout(0, 0, 600, 600)
        val bitmap = Bitmap.createBitmap(600, 600, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        return IntArray(600 * 600).also { bitmap.getPixels(it, 0, 600, 0, 0, 600, 600) }
    }

    @Test fun bottomDialogueUsesTheSelectedHeightEvenWithExplicitFileStyling() {
        val text = android.text.SpannableString("Inverno")
        text.setSpan(android.text.style.ForegroundColorSpan(android.graphics.Color.RED), 0, 7, 33)
        val original = Cue.Builder().setText(text).setPosition(.5f).setLine(.98f, Cue.LINE_TYPE_FRACTION).build()
        val look = SubtitleAppearance(position = "23%", color = "cyan")
        val moved = look.placement().place(listOf(original)).single()
        assertEquals(Cue.DIMEN_UNSET, moved.line)
        assertTrue(moved.text !is android.text.Spanned)
        val sign = original.buildUpon().setPosition(.15f).build()
        assertEquals(sign, look.placement().place(listOf(sign)).single())
        val pixels = rendered(look, original)
        val ink = pixels.indices.filter { pixels[it] != 0 }
        assertTrue(ink.isNotEmpty())
        assertTrue(ink.max() / 600 in 440..467)
        assertTrue(pixels.any { it == 0xFF4DD0E1.toInt() })
    }

    @Test fun eachPresetSetOnTheWebRendersOnTheDevice() {
        val yellow = 0xFFFFEB3B.toInt()
        val black = 0xFF000000.toInt()
        // Amarelo clássico: yellow letters; Com fundo: a solid-looking box behind white ones.
        assertTrue(rendered(SUBTITLE_PRESETS[2].values).count { it == yellow } > 0)
        val boxed = rendered(SUBTITLE_PRESETS[3].values)
        val plain = rendered(SUBTITLE_PRESETS[0].values)
        assertTrue(boxed.count { it != 0 } > plain.count { it != 0 } * 2)
        assertTrue(rendered(SubtitleAppearance(background = 100)).count { it == black } > plain.count { it == black })
        // Grande e legível draws more than Padrão.
        assertTrue(rendered(SUBTITLE_PRESETS[1].values).count { it != 0 } > plain.count { it != 0 })
    }

    @Test fun noAltoDrawsTheLineInTheTopOfThePicture() {
        fun rows(pixels: IntArray) = pixels.indices.filter { pixels[it] != 0 }.map { it / 600 }
        assertTrue(rows(rendered(SubtitleAppearance(position = "top"))).max() < 200)
        assertTrue(rows(rendered(SubtitleAppearance())).min() > 400)
        assertTrue(rows(rendered(SubtitleAppearance(position = "higher"))).max() < rows(rendered(SubtitleAppearance())).min())
    }
}
