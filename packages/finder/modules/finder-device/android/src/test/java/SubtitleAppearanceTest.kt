package cloud.temestudo.finder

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
    private val golden = JSONObject(listOf("../../../subtitle-look-golden.json", "packages/finder/subtitle-look-golden.json")
        .map(::File).first { it.exists() }.readText())
    private fun examples(name: String, of: JSONObject = golden) = of.getJSONArray(name).let { all -> List(all.length()) { all.getJSONObject(it) } }

    /** The profile of a look of the table, which writes only what differs from Padrão. */
    private fun profile(change: JSONObject = JSONObject()) = JSONObject(golden.getJSONObject("standard").toString())
        .also { profile -> change.keys().forEach { profile.put(it, change.get(it)) } }
    private fun look(change: JSONObject) = SubtitleAppearance.of(profile(change))
    private fun look(change: String) = look(JSONObject(change))

    @Test fun padraoAndTheReadyStylesAreTheOnesOfTheTable() {
        assertEquals(SubtitleAppearance(), look(JSONObject()))
        assertEquals(examples("presets").map { it.getString("label") to look(it.getJSONObject("look")) },
            SUBTITLE_PRESETS.map { it.label to it.values })
        assertEquals("Com fundo", look("""{"subtitleEdge":"none","subtitleBackground":75}""").preset?.label)
        assertNull(look("""{"subtitleFont":"serif"}""").preset)
    }

    @Test fun aLookKeptBeforeTheSlidersReadsAsTheSameLookAndWhiteAsTheNewDefault() {
        for (example in examples("saved"))
            assertEquals("$example", look(example.getJSONObject("look")), SubtitleAppearance.of(example.getJSONObject("kept")))
        assertEquals(SubtitleAppearance(), SubtitleAppearance.of(null))
        // The fields of today win over the names an app from before reads.
        assertEquals(SubtitleAppearance(), SubtitleAppearance.of(profile(JSONObject("""{"subtitleSize":"large","subtitleStyle":"green"}"""))))
        assertEquals(SubtitleAppearance(), SubtitleAppearance.of(profile(JSONObject("""{"subtitleColor":"red"}"""))))
    }

    @Test fun whatIsSavedIsTheWholeLookWithoutTheNamesOfBefore() {
        for (example in examples("drawn")) {
            val saved = look(example.getJSONObject("look")).fields()
            val kept = profile(example.getJSONObject("look"))
            assertEquals(kept.keys().asSequence().toSet(), saved.keys().asSequence().toSet())
            for (field in saved.keys()) assertEquals(field, kept.get(field).toString(), saved.get(field).toString().removeSuffix(".0"))
        }
    }

    @Test fun theSlidersAndTheHeightsAreTheOnesOfTheTable() {
        val ranges = golden.getJSONObject("ranges")
        val sliders = LOOK_CONTROLS.filterIsInstance<LookControl.Range>()
        assertEquals(ranges.keys().asSequence().toSet(), sliders.map { it.field }.toSet())
        for (slider in sliders) {
            val of = ranges.getJSONObject(slider.field)
            assertEquals(slider.field, listOf(of.getDouble("min"), of.getDouble("max"), of.getDouble("step")),
                listOf(slider.range.first, slider.range.last, slider.step).map { it / slider.parts.toDouble() })
        }
        for (example in examples("heights"))
            assertEquals(example.getInt("percent"), SubtitleAppearance(position = example.getString("position")).height)
        // Back at Padrão's own height, the look is Padrão again.
        val height = sliders.single { it.field == "subtitlePosition" }
        assertEquals(SubtitleAppearance(), height.write(SubtitleAppearance(position = "41%"), 6))
    }

    @Test fun eachControlHasTheChoicesOfTheTableAndShowsWhenTheLookDrawsIt() {
        assertEquals(examples("controls").map { of ->
            Triple(of.getString("field"), of.getString("label"), of.optJSONArray("options")?.let { all ->
                of.getBoolean("colours") to List(all.length()) { all.getJSONArray(it).run { getString(0) to getString(1) } }
            })
        }, LOOK_CONTROLS.map { Triple(it.field, it.label, (it as? LookControl.Listed)?.run { colors to options }) })
        for (example in examples("hides")) {
            val hidden = example.getJSONArray("fields").strings()
            assertEquals("$example", LOOK_CONTROLS.map { it.field } - hidden.toSet(), look(example.getJSONObject("look")).controls().map { it.field })
        }
    }

    @Test fun aLookIsDrawnInTheColoursOfTheTable() {
        fun color(value: String) = android.graphics.Color.parseColor(value)
        for (example in examples("drawn")) {
            val look = look(example.getJSONObject("look"))
            val cue = example.getJSONObject("cue").getJSONObject("style")
            val style = look.captionStyle()
            assertEquals(cue.getDouble("--cue-scale"), look.scale / 100.0, 0.0)
            assertEquals(color(cue.getString("--cue-color")), style.foregroundColor)
            assertEquals(color(cue.getString("--cue-edge")), style.edgeColor)
            assertEquals(color(cue.getString("--cue-back")) and 0xFFFFFF, style.backgroundColor and 0xFFFFFF)
            assertEquals(cue.getString("--cue-box").removeSuffix("%").toInt() / 100.0, android.graphics.Color.alpha(style.backgroundColor) / 255.0, .005)
        }
        assertEquals(CaptionStyleCompat.EDGE_TYPE_DROP_SHADOW, SubtitleAppearance(edge = "shadow").captionStyle().edgeType)
        assertEquals(android.graphics.Typeface.MONOSPACE, SubtitleAppearance(font = "mono").captionStyle().typeface)
    }

    @Test fun aLookThatIsLostSaysOnWhichScenes() {
        for (example in examples("vanishes")) {
            val scenes = example.getJSONArray("scenes").let { all -> List(all.length()) { all.getString(it) } }
            assertEquals("$example", scenes, look(example.getJSONObject("look")).vanishesIn())
        }
    }

    @Test fun outraCorReadsAndMovesAColourAsTheTable() {
        val tint = golden.getJSONObject("tint")
        for (example in examples("colours", tint)) {
            val read = Tint.of(example.getString("colour"))
            val of = example.getJSONObject("tint")
            assertEquals(listOf("hue", "saturation", "light").map(of::getInt), listOf(read.hue, read.saturation, read.light).map { Math.round(it).toInt() })
            assertEquals(example.getString("colour"), read.color())
        }
        for (example in examples("moves", tint)) {
            val end = examples("moves", example).fold(Tint.of(example.getString("from"))) { now, move ->
                val part = move.keys().next()
                val to = move.getInt(part)
                when (part) {
                    "hue" -> now.turned(to)
                    "light" -> now.copy(light = to.toDouble())
                    else -> now.copy(saturation = to.toDouble())
                }
            }
            assertEquals("$example", example.getString("colour"), end.color())
        }
        val ranges = tint.getJSONObject("ranges")
        val page = page(SubtitleAppearance(), "Cor do texto", television = false)
        assertEquals(listOf("hue", "saturation", "light").map { ranges.getJSONObject(it).run { Triple(getInt("min"), getInt("max"), getInt("step")) } },
            page.content().map { it.ruler!!.run { Triple(range.first, range.last, step) } })
    }

    @Test fun theLinesSitLowAHigherOrAtTheTopAndClearTheBarsWhileTheyShow() {
        assertEquals(CuePlacement(.06f, null), SubtitleAppearance().placement())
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
        for (scale in listOf(50f, 100f, 150f, 200f)) {
            val look = SubtitleAppearance(scale = scale, position = "80%")
            val text = Paint().apply { textSize = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * look.scale / 100 * 1000 }
            assertTrue("$scale", look.placement().bottomFraction * 1000 + 3 * text.fontSpacing < 1000)
            assertEquals(80, look.height)
        }
    }

    @Test fun heightChangesDialogueAndLeavesAPositionedSignAlone() {
        var look = SubtitleAppearance()
        row({ look }, open = true) { look = it }.ruler("Altura da legenda").move(38)
        assertEquals(.38f, look.placement().bottomFraction)
        val sign = Cue.Builder().setText("Saída").setLine(.1f, Cue.LINE_TYPE_FRACTION).build()
        assertEquals(sign, look.copy(position = "top").placement().place(listOf(sign)).single())
    }

    private fun row(look: () -> SubtitleAppearance, open: Boolean = false, television: Boolean = true, customize: () -> Unit = {},
                    change: (SubtitleAppearance) -> Unit = {}) = appearanceRow(look, open, television, customize, change)
    private fun MenuRow.ruler(name: String) = lists.mapNotNull { it.ruler }.single { it.name == name }
    private fun page(look: SubtitleAppearance, name: String, television: Boolean, change: (SubtitleAppearance) -> Unit = {}): PanelPage {
        var now = look
        return row({ now }, open = true, television) { now = it; change(it) }.lists.single { it.title == name }.choices.last().page!!
    }

    @Test fun aparenciaOffersThePresetsThenPersonalizarWithSlidersColoursAndLists() {
        var look = SubtitleAppearance()
        var open = false
        fun row() = row({ look }, open, customize = { open = true }) { look = it }
        fun names() = row().lists.map { it.ruler?.name ?: it.title }
        assertEquals("Padrão", row().value)
        assertEquals("Legendas em imagem ou gravadas no vídeo não aceitam mudanças de estilo.", row().lists.single().note)
        assertEquals(listOf("Padrão", "Branca", "Grande e legível", "Amarelo clássico", "Com fundo", "Personalizar"),
            row().lists.single().choices.map { it.label })
        row().lists.single().choices.last().pick()
        assertEquals(listOf(APPEARANCE, "Tamanho", "Altura da legenda", "Fonte", "Cor do texto", "Borda", "Espessura do contorno",
            "Cor da borda", "Opacidade do fundo"), names())
        row().ruler("Tamanho").run {
            assertEquals("100%", said(value))
            assertEquals("87,5%", said(875))
            move(1425)
        }
        assertEquals(142.5f, look.scale)
        assertEquals("Personalizada", row().value)
        assertEquals("Personalizada", row().lists.first().choices.single { it.selected }.label)
        // Only what the look draws can be changed.
        row().ruler("Opacidade do fundo").move(40)
        assertTrue("Cor do fundo" in names())
        row().lists.single { it.title == "Borda" }.choices.single { it.label == "Nenhuma" }.pick()
        assertTrue(names().none { it == "Espessura do contorno" || it == "Cor da borda" })
        row().lists.first().choices.single { it.label == "Amarelo clássico" }.pick()
        assertEquals(SubtitleAppearance(color = "#FFEB3B", edge = "shadow"), look)
    }

    @Test fun outraCorIsHueAndBrightnessOnTheTvAndKeepsTheHueThroughBlack() {
        var look = SubtitleAppearance()
        val page = page(look, "Cor do texto", television = true) { look = it }
        assertEquals(listOf("Matiz", "Brilho"), page.content().map { it.ruler!!.name })
        fun move(name: String, to: Int) = page.content().single { it.ruler!!.name == name }.ruler!!.move(to)
        move("Matiz", 210)
        assertEquals("#2E97FF", look.color)
        move("Brilho", 0)
        assertEquals("#000000", look.color)
        assertEquals("Esta legenda pode sumir em cenas escuras.", page.content().first().note)
        assertEquals(210, page.content().first().ruler!!.value)
        move("Brilho", 50)
        assertEquals("#0080FF", look.color)
        val own = row({ look }).lists.single { it.title == "Cor do texto" }.choices.last()
        assertEquals("Outra cor · #0080FF", own.label)
        assertTrue(own.selected)
    }

    @Test fun theCuesMoveWithTheLookAndASampleStandsInWhileAparenciaIsOpen() {
        val playback = TitlePlayback(FinderPlaybackPlan(LanguageLists(listOf("en"), subtitles = listOf("pt")), false, SubtitleAppearance(position = "top")))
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
        val playback = TitlePlayback(FinderPlaybackPlan(LanguageLists(listOf("en"), subtitles = listOf("pt")), false, look))
        val player = titleView(RuntimeEnvironment.getApplication(), playback)
        playback.style(player)
        val view = requireNotNull(player.subtitleView)
        view.setCues(playback.dress(listOf(cue)))
        val size = MeasureSpec.makeMeasureSpec(600, MeasureSpec.EXACTLY)
        view.measure(size, size)
        view.layout(0, 0, 600, 600)
        val bitmap = Bitmap.createBitmap(600, 600, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        return IntArray(600 * 600).also { bitmap.getPixels(it, 0, 600, 0, 0, 600, 600) }
    }

    @Test fun fourRowsMoveDownOnlyAsFarAsNeededWithoutShrinking() {
        val look = SubtitleAppearance(scale = 200f, position = "80%")
        val cue = Cue.Builder().setText("Primeira\nSegunda\nTerceira\nQuarta").build()
        fun ink(position: String) = rendered(look.copy(position = position), cue)
            .let { pixels -> pixels.indices.filter { pixels[it] != 0 }.map { it / 600 } }
        val high = ink("80%")
        val low = ink("6%")
        assertTrue(low.isNotEmpty())
        assertEquals(low.size, high.size)
        assertTrue(high.first() < low.first())
        assertTrue(high.first() in 1..40)
    }

    @Test fun bottomDialogueUsesTheSelectedHeightEvenWithExplicitFileStyling() {
        val text = android.text.SpannableString("Inverno")
        text.setSpan(android.text.style.ForegroundColorSpan(android.graphics.Color.RED), 0, 7, 33)
        val original = Cue.Builder().setText(text).setPosition(.5f).setLine(.98f, Cue.LINE_TYPE_FRACTION).build()
        val look = SubtitleAppearance(position = "23%", color = "#4DD0E1")
        val moved = look.placement().place(listOf(original)).single()
        assertEquals(.77f, moved.line)
        assertEquals(Cue.ANCHOR_TYPE_END, moved.lineAnchor)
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
        // Amarelo clássico: yellow letters; Com fundo: a solid-looking box behind the letters.
        fun preset(label: String) = SUBTITLE_PRESETS.single { it.label == label }.values
        assertTrue(rendered(preset("Amarelo clássico")).count { it == yellow } > 0)
        val boxed = rendered(preset("Com fundo"))
        val plain = rendered(preset("Padrão"))
        assertTrue(boxed.count { it != 0 } > plain.count { it != 0 } * 2)
        assertTrue(rendered(SubtitleAppearance(background = 100)).count { it == black } > plain.count { it == black })
        // Grande e legível draws more than Padrão.
        assertTrue(rendered(preset("Grande e legível")).count { it != 0 } > plain.count { it != 0 })
    }

    @Test fun theOutlineIsAsWideAsSheChoseInItsOwnColour() {
        val blue = 0xFF0D2B52.toInt()
        fun outline(width: Int) = rendered(SubtitleAppearance(edgeWidth = width, edgeColor = "#0D2B52")).count { it == blue }
        val widths = listOf(25, 100, 200, 300).map(::outline)
        assertEquals(widths.sorted(), widths)
        assertTrue("$widths", widths.last() > widths[1] * 1.5)
    }

    @Test fun noAltoDrawsTheLineInTheTopOfThePicture() {
        fun rows(pixels: IntArray) = pixels.indices.filter { pixels[it] != 0 }.map { it / 600 }
        assertTrue(rows(rendered(SubtitleAppearance(position = "top"))).max() < 200)
        assertTrue(rows(rendered(SubtitleAppearance())).min() > 400)
        assertTrue(rows(rendered(SubtitleAppearance(position = "higher"))).max() < rows(rendered(SubtitleAppearance())).min())
    }
}
