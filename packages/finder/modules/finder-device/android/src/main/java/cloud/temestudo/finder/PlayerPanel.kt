package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.StateListDrawable
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.LeadingMarginSpan
import android.text.style.TextAppearanceSpan
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat

/**
 * One row of the side panel: a choice that is on or off, as the web's `PanelChoice`. [note] is a
 * line under the label. A [section] heads the run of choices that share it (a resolution). A choice
 * with a [page] opens it over this one. One with a [card] is drawn as the card, and its label is not
 * shown (#3646). An [unsure] one is grey, but can be picked: a language no source is known to have (#3572).
 * One with a [language] has its flag and code before the label (#3655). Without [checks], none of its list
 * is ever picked, and no room is kept for the check.
 */
internal class PanelChoice(
    val label: String,
    val selected: Boolean,
    val note: String? = null,
    val section: String? = null,
    val enabled: Boolean = true,
    val page: PanelPage? = null,
    val unsure: Boolean = false,
    val card: SourceCard? = null,
    val language: SpokenLanguage? = null,
    val checks: Boolean = true,
    /** The colour it picks, shown at its end. */
    val swatch: Int? = null,
    /** The page its arrow opens, beside the row that picks: the other versions of a language (#3939). */
    val versions: PanelPage? = null,
    /** What the row is known by in its list, for one that a pick may move; its place there otherwise. */
    val key: String? = null,
    val line: LanguageLine? = null,
    val pick: () -> Unit
)

/** A row's language: its [mark], and the row's label as the screen reader says it. */
internal class SpokenLanguage(val mark: LanguageMark, val label: String)

/**
 * A second page of the panel, such as "Aparência" (#3655): its [title], what the screen reader says of the
 * line that opens it, and its [content], read again after each pick. It closes when it has none left.
 */
internal class PanelPage(val title: String, val spoken: String, val content: () -> List<PanelSection>)

/**
 * A value moved in steps, such as the subtitle delay. With [read], holding a button repeats the step (#3549): only
 * the value changes on the screen, and the button under the finger stays. [lessSpoken] and [moreSpoken] are what the
 * screen reader says of a button that shows only a sign.
 */
internal class PanelStepper(
    val value: String, val less: String, val more: String, val down: () -> Unit, val up: () -> Unit,
    val lessSpoken: String? = null, val moreSpoken: String? = null, val read: (() -> String)? = null
)

/** How often a held step repeats: a second of subtitle delay in each second. */
private const val HOLD_STEP_MS = 100L

/**
 * A value of [range] on a slider, by [step]. [under] are the rows below it, which [move] may change. With [reshapes], it may
 * change other sections too (#3945). [parts] of the value make one in [said], for a step that is no whole number.
 */
internal class PanelRuler(
    val name: String, val tag: String, val range: IntRange, val step: Int, val value: Int,
    val said: (Int) -> String, val move: (Int) -> Unit, val parts: Int = 1, val reshapes: Boolean = false,
    val under: () -> List<PanelChoice> = { emptyList() }
)

/** Where a button of the panel leads, such as Ver mais detalhes (#3466). */
internal class PanelWay(val label: String, val go: () -> Unit)

/** A line that credits a source and links to it, such as the one OpenSubtitles.com requires. */
internal class PanelLink(val text: String, val url: String)

/**
 * The credit the terms of OpenSubtitles.com ask of a free key wherever its subtitles are picked
 * (map #2650), in its own English wording.
 */
internal val OPENSUBTITLES_CREDIT = PanelLink("Subtitles provided by OpenSubtitles.com", "https://opensubtitles.com")

/** How strong the ink of an unsure row is, of 255: as a disabled row's. */
private const val UNSURE_ALPHA = 140

/** A titled group of the side panel. [key] lets a button open the panel on it. */
internal class PanelSection(
    val key: String,
    val title: String,
    val choices: List<PanelChoice> = emptyList(),
    val stepper: PanelStepper? = null,
    val note: String? = null,
    /** Lines that only tell, such as Detalhes'. */
    val facts: List<PanelFact> = emptyList(),
    /** What plays, as the card of its Fonte: it only tells (Detalhes). */
    val card: SourceCard? = null,
    /** A button that leaves the panel for somewhere else, over the rest. */
    val way: PanelWay? = null,
    /** Under the choices: who provided them, linked on the phone, with its address on TV. */
    val credit: PanelLink? = null,
    val ruler: PanelRuler? = null
)

/**
 * How wide the side panel is, in dp, on a screen [screenDp] wide (#2098). On TV, up to 420. On the
 * phone, as the web's (`max-w-80`) up to 320, and always less than half: the film and its controls
 * stand in the rest (#3648). A narrow screen gets a narrower panel, whose rows wrap.
 */
internal fun panelWidthDp(screenDp: Int, television: Boolean): Int =
    if (television) minOf(420, (screenDp * .92f).toInt())
    else minOf(320, screenDp / 2 - 42 - 16).coerceAtLeast(0)

/**
 * The player's one side panel (#1941): Voz, Legenda, Velocidade, and Opções as a menu of
 * submenus (#2053), the same on phone and TV. It lives in the player's own layout, not in a
 * dialog, so the D-pad moves through its rows and Back closes it. The head (Voltar ao menu in a
 * submenu, the title, the × of Fechar) stays put while the list scrolls, as the web's `PanelFrame`.
 */
internal class PlayerPanel(context: Context, private val television: Boolean = false, private val closed: () -> Unit) : FrameLayout(context) {
    private val body = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(20), dp(4), dp(20), dp(28))
    }
    private val scroll = ScrollView(context).apply {
        isFillViewport = true
        isVerticalScrollBarEnabled = false
        addView(body)
    }
    private val toMenu = Button(context).apply {
        iconStyle(R.drawable.player_back, dp(48), "Voltar ao menu")
        setOnClickListener { back() }
    }
    private val title = TextView(context).apply {
        typeface = cinemaFont("archivo-strong")
        textToken(R.dimen.finder_text_title_s)
        setTextColor(token(R.color.finder_fg))
        maxLines = 2
        ellipsize = android.text.TextUtils.TruncateAt.END
        setPadding(dp(6), 0, dp(8), 0)
    }
    private var sections: () -> List<PanelSection> = { emptyList() }
    /** Opções' rows, while the panel is a menu; [submenu] is the row open in it. */
    private var menu: (() -> List<MenuRow>)? = null
    private var submenu: String? = null
    private var heading = ""
    /** The section the panel opened on. */
    private var home: String? = null
    /** The pages open over the first one, each with the row that opened it. */
    private val pages = ArrayDeque<Pair<PanelPage, String>>()
    /** The rows on screen that open a page, by their tag. */
    private val openers = mutableMapOf<String, PanelPage>()
    val isOpen get() = visibility == VISIBLE
    /** The second page on screen, by its title. */
    val page get() = pages.lastOrNull()?.first?.title
    /** Told the submenu or the page on screen, or null when none is. */
    var onPage: (String?) -> Unit = {}

    init {
        visibility = GONE
        setBackgroundColor(token(R.color.finder_raised))
        // Above the controls' buttons, whose own elevation would draw them over the panel.
        translationZ = dp(24).toFloat()
        isClickable = true
        val head = LinearLayout(context).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(8))
            addView(toMenu)
            addView(title, LinearLayout.LayoutParams(0, -2, 1f))
            addView(Button(context).apply {
                iconStyle(R.drawable.player_close, dp(48), "Fechar")
                tag = "close"
                setOnClickListener { close() }
            })
        }
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            addView(head, LinearLayout.LayoutParams(-1, -2))
            addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        }, LayoutParams(-1, -1))
    }

    /** Opens [content] under [title], on [focus]'s section or the first one. [content] is read again after each pick. */
    fun open(title: String, content: () -> List<PanelSection>, focus: String? = null) {
        sections = content
        menu = null
        submenu = null
        pages.clear()
        home = focus
        onPage(null)
        heading = title
        visibility = VISIBLE
        build(focus, null)
    }

    /**
     * Opens [rows] as a menu: a row with a list opens it as a submenu, the others act and close
     * the panel. With [row], it opens on that row's list, and back still leads to the menu.
     */
    fun openMenu(title: String, row: String? = null, rows: () -> List<MenuRow>) {
        menu = rows
        heading = title
        pages.clear()
        home = null
        visibility = VISIBLE
        submenu = row?.takeIf { label -> rows().any { it.label == label && it.opens } }
        onPage(submenu)
        if (submenu != null) build(null, null) else buildMenu(null)
    }

    fun close() {
        if (!isOpen) return
        visibility = GONE
        menu = null
        submenu = null
        pages.clear()
        onPage(null)
        body.removeAllViews()
        closed()
    }

    /** Back: from a page to the row that opened it, from a submenu to its row in the menu, else closes the panel. */
    fun back() {
        pages.removeLastOrNull()?.let { (_, row) ->
            onPage(pages.lastOrNull()?.first?.title ?: submenu)
            return build(null, row)
        }
        val row = submenu
        if (row == null || menu == null) return close()
        submenu = null
        onPage(null)
        buildMenu(row)
    }

    /** Another title or source plays: the pages, which are about the one before, give way to the first. */
    fun first() {
        val row = pages.firstOrNull()?.second ?: return
        pages.clear()
        onPage(submenu)
        build(null, row)
    }

    /** Rebuilds after the state changed, keeping the focus on the same row, or as the panel opens when no row has it. */
    fun refresh() {
        if (!isOpen) return
        val focused = body.findFocus()?.tag as? String
        if (menu != null && submenu == null && pages.isEmpty()) buildMenu(focused?.removePrefix("menu:"))
        else build(home.takeIf { focused == null }, focused)
    }

    /** As [renew], for a row whose list may be the one open. */
    fun renewList(label: String) = if (submenu == label) refresh() else renew(label)

    /**
     * Reads the menu's row [label] again when it changes by itself, as a download's progress does.
     * Only that row changes: the scroll, the focus and a press on another row stay.
     */
    fun renew(label: String) {
        if (submenu != null) return
        val row = menu?.invoke()?.firstOrNull { it.label == label } ?: return
        val shown = body.findViewWithTag<View>("menu:$label") ?: return
        val value = shown.findViewWithTag<TextView>("value")
        if (value != null && row.value != null && shown.isClickable == row.live) {
            value.text = row.value
            shown.contentDescription = row.spoken()
            return
        }
        val at = body.indexOfChild(shown)
        val focused = shown.isFocused
        val fresh = menuRow(row)
        body.addView(fresh, at)
        if (focused) fresh.requestFocus()
        body.removeView(shown)
    }

    /** → opens the focused row of the menu or a page and ← leaves a submenu or a page, as on the web, unless the row itself takes the arrows. */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (isOpen && event.action == KeyEvent.ACTION_DOWN) {
            val focused = findFocus()
            val sideways = event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT || event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT
            // The slider keeps both arrows, at its ends too.
            if (sideways && focused is android.widget.SeekBar) {
                super.dispatchKeyEvent(event)
                return true
            }
            val row = (focused?.tag as? String)?.removePrefix("menu:")
            // ← goes from a stepper's + to its −, and stops there.
            if (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT && row != null) {
                if (row.endsWith(":less")) return true
                if (row.endsWith(":more")) {
                    body.findViewWithTag<View>(row.removeSuffix(":more") + ":less")?.requestFocus()
                    return true
                }
            }
            if (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && row != null && menu?.invoke()?.any { it.label == row && it.opens } == true) {
                findFocus()?.performClick()
                return true
            }
            val page = openers[focused?.tag]
            if (event.keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && page != null) {
                opened(page, focused?.tag as String)
                return true
            }
            if (event.keyCode == KeyEvent.KEYCODE_DPAD_LEFT && (submenu != null || pages.isNotEmpty())) {
                back()
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    /** While open, the D-pad stays in the panel: the controls behind it are out of reach. */
    override fun focusSearch(focused: View?, direction: Int): View? {
        val next = super.focusSearch(focused, direction)
        if (!isOpen || next == null) return next
        return if (generateSequence(next.parent) { it.parent }.any { it === this }) next else focused
    }

    private fun head(text: String, back: Boolean) {
        title.text = text
        toMenu.contentDescription = if (pages.isEmpty()) "Voltar ao menu"
            else "Voltar a " + (pages.getOrNull(pages.size - 2)?.first?.title ?: submenu ?: heading)
        toMenu.visibility = if (back) VISIBLE else GONE
        title.setPadding(if (back) dp(6) else dp(8), 0, dp(8), 0)
    }

    private fun buildMenu(focus: String?) {
        body.removeAllViews()
        head(heading, false)
        val rows = menu?.invoke().orEmpty()
        var target: View? = null
        for (row in rows) {
            val view = menuRow(row)
            body.addView(view)
            if (target == null && (focus == null || row.label == focus)) target = view
        }
        (target ?: body.getChildAt(0))?.requestFocus()
        scroll.scrollTo(0, 0)
    }

    private fun groups() = pages.lastOrNull()?.first?.content?.invoke()
        ?: submenu?.let { open -> menu?.invoke()?.firstOrNull { it.label == open }?.lists.orEmpty() }
        ?: sections()

    /** The rows and the words of [groups], without the values of their sliders. */
    private fun shape(groups: List<PanelSection>) = groups.map { group ->
        listOf(group.title, group.note, group.ruler?.name) + group.choices.flatMap { listOf(it.label, it.selected) }
    }
    private var built: List<Any?> = emptyList()

    /** What [slider] changed around it is drawn again, with the slider still where it is on the screen. */
    private fun reshape(slider: View) {
        if (shape(groups()) == built) return
        build(null, slider.tag as String, slider.top - scroll.scrollY)
    }

    /** [keep]: how far down the screen the row stays. */
    private fun build(section: String?, row: String?, keep: Int? = null) {
        val open = submenu
        val over = pages.lastOrNull()?.first
        val groups = groups()
        if (over != null && groups.isEmpty()) return back()
        body.removeAllViews()
        openers.clear()
        built = shape(groups)
        val inner = over != null || open != null
        head(over?.title ?: open ?: heading, inner)
        var target: View? = null
        var onChosen = false
        for (group in groups) {
            // A list named as the panel needs no heading of its own.
            if (group.title != title.text.toString()) body.addView(heading(group.title))
            group.note?.let { body.addView(note(it)) }
            group.way?.let { way ->
                val button = Button(context).apply {
                    cinemaStyle()
                    text = way.label
                    tag = "way:" + group.key
                    setOnClickListener { way.go() }
                }
                body.addView(button, LinearLayout.LayoutParams(-1, dp(48)).apply { topMargin = dp(4); bottomMargin = dp(8) })
                if (row == button.tag) target = button
            }
            group.facts.forEach { body.addView(fact(it)) }
            group.card?.let { card ->
                body.addView(SourceCardView(context, card, null, television, ::ink).apply { background = rowBackground(false, outlined = true) },
                    LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(4) })
            }
            val focusHere = group.key == section || inner
            var shownSection: String? = null
            group.choices.forEachIndexed { index, choice ->
                if (choice.section != null && choice.section != shownSection) body.addView(heading(choice.section, caps = false))
                shownSection = choice.section
                // A row that opens a page keeps its tag when a pick moves it.
                val id = group.key + ":" + (choice.page?.title ?: choice.key ?: index)
                val view = row(choice, id)
                body.addView(choice.versions?.let { withArrow(view, it, id) } ?: view)
                if (target == null && (id == row || (row == null && focusHere && (choice.selected || index == 0))))
                    target = view
                // The first checked row of the list takes the focus.
                if (row == null && focusHere && choice.selected && !onChosen) {
                    target = view
                    onChosen = true
                }
            }
            group.credit?.let { body.addView(credit(it)) }
            group.ruler?.let {
                val slider = rulerView(it, group.key)
                it.under().forEachIndexed { index, choice ->
                    val view = row(choice, group.key + ":" + index)
                    body.addView(view)
                    if (row == view.tag) target = view
                }
                if (row == slider.tag || (target == null && row == null && group.key == section)) target = slider
            }
            group.stepper?.let { stepper ->
                val line = LinearLayout(context).apply { gravity = Gravity.CENTER_VERTICAL }
                val shown = TextView(context).apply {
                    text = stepper.value
                    gravity = Gravity.CENTER
                    typeface = cinemaFont("archivo-strong")
                    textToken(R.dimen.finder_text_body_l)
                    setTextColor(token(R.color.finder_fg))
                    fontFeatureSettings = "tnum"
                    minWidth = dp(84)
                    setPadding(dp(12), 0, dp(12), 0)
                    accessibilityLiveRegion = ACCESSIBILITY_LIVE_REGION_POLITE
                }
                fun step(label: String, spoken: String?, id: String, action: () -> Unit) = Button(context).apply {
                    cinemaStyle()
                    text = label
                    contentDescription = spoken
                    minWidth = dp(48)
                    tag = id
                    val read = stepper.read
                    setOnClickListener {
                        action()
                        if (read == null) refresh() else shown.text = read()
                    }
                    if (read != null) setOnLongClickListener {
                        val again = object : Runnable {
                            override fun run() {
                                if (!isPressed || !isAttachedToWindow) return
                                action()
                                shown.text = read()
                                postDelayed(this, HOLD_STEP_MS)
                            }
                        }
                        again.run()
                        true
                    }
                    layoutParams = LinearLayout.LayoutParams(-2, dp(48))
                }
                val down = step(stepper.less, stepper.lessSpoken, group.key + ":less", stepper.down)
                val up = step(stepper.more, stepper.moreSpoken, group.key + ":more", stepper.up)
                line.addView(down)
                line.addView(shown)
                line.addView(up)
                body.addView(line)
                if (row == group.key + ":less") target = down
                if (row == group.key + ":more") target = up
                if (target == null && row == null && focusHere) target = down
            }
        }
        // The row is gone, such as a language that "Só estes" shows only while it is on: the one that is on takes the focus.
        if (target == null && row != null) return build(home, null)
        val first = target ?: (0 until body.childCount).map { body.getChildAt(it) }.firstOrNull { it.isFocusable }
            ?: findViewWithTag("close")
        first.requestFocus()
        // The checked row sits in view below the head, with what comes before it when both fit.
        val line = (first.parent as? View)?.takeIf { it.parent === body } ?: first
        if (keep != null) post { scroll.scrollTo(0, line.top - keep) }
        else post { scroll.smoothScrollTo(0, if (line.bottom + dp(28) <= scroll.height) 0 else (line.top - dp(60)).coerceAtLeast(0)) }
    }

    private fun opened(page: PanelPage, row: String) {
        pages += page to row
        onPage(page.title)
        build(null, null)
    }

    /** [ruler]'s heading and slider. What is under it is read again as it moves; the slider stays, held or not. */
    private fun rulerView(ruler: PanelRuler, key: String): View {
        fun title(value: Int) = ruler.name + " · " + ruler.said(value)
        val label = heading(title(ruler.value), caps = false)
        body.addView(label)
        val slider = android.widget.SeekBar(context)
        slider.tag = ruler.tag
        slider.contentDescription = ruler.name
        // Without it a screen reader says how far along the slider is, half of it at 100%.
        ViewCompat.setStateDescription(slider, ruler.said(ruler.value))
        slider.max = (ruler.range.last - ruler.range.first) / ruler.step
        slider.progress = (ruler.value - ruler.range.first) / ruler.step
        slider.keyProgressIncrement = 1
        body.addView(slider)
        var under = ruler.under().size
        slider.setOnSeekBarChangeListener(object : android.widget.SeekBar.OnSeekBarChangeListener {
            // Under a finger the slider stays, and the rest waits for it to go.
            private var held = false
            override fun onStartTrackingTouch(bar: android.widget.SeekBar) { held = true }
            override fun onStopTrackingTouch(bar: android.widget.SeekBar) {
                held = false
                if (ruler.reshapes) reshape(bar)
            }
            override fun onProgressChanged(bar: android.widget.SeekBar, value: Int, user: Boolean) {
                if (!user) return
                val now = ruler.range.first + value * ruler.step
                ruler.move(now)
                label.text = title(now)
                ViewCompat.setStateDescription(bar, ruler.said(now))
                val at = body.indexOfChild(bar) + 1
                body.removeViews(at, under)
                val rows = ruler.under()
                rows.forEachIndexed { index, choice -> body.addView(row(choice, "$key:$index"), at + index) }
                under = rows.size
                if (ruler.reshapes && !held) reshape(bar)
            }
        })
        return slider
    }

    private fun opened(label: String) {
        submenu = label
        onPage(label)
        build(null, null)
    }

    /** A row of Opções: icon, label, the current value and › when it opens a list. */
    private fun menuRow(row: MenuRow) = LinearLayout(context).apply {
        tag = "menu:" + row.label
        isFocusable = true
        gravity = Gravity.CENTER_VERTICAL
        minimumHeight = dp(52)
        setPadding(dp(14), dp(8), dp(10), dp(8))
        contentDescription = row.spoken()
        background = rowBackground(false)
        val colors = ColorStateList(arrayOf(press, focus, intArrayOf()), intArrayOf(
            token(R.color.finder_on_brand), token(R.color.finder_canvas), token(R.color.finder_fg)))
        val quiet = ColorStateList(arrayOf(press, focus, intArrayOf()), intArrayOf(
            token(R.color.finder_on_brand), token(R.color.finder_canvas), token(R.color.finder_fg2)))
        fun icon(id: Int, tint: ColorStateList) = ImageView(context).apply {
            setImageResource(id)
            imageTintList = tint
            isDuplicateParentStateEnabled = true
        }
        // Keep the full label and value available to TalkBack even when the visual text wraps.
        fun label(value: String, tint: ColorStateList, font: String, lines: Int) = TextView(context).apply {
            text = value
            typeface = cinemaFont(font)
            textToken(R.dimen.finder_text_body_l)
            setTextColor(tint)
            maxLines = lines
            ellipsize = android.text.TextUtils.TruncateAt.END
            isDuplicateParentStateEnabled = true
        }
        addView(icon(row.icon, colors), LinearLayout.LayoutParams(dp(22), dp(22)).apply { marginEnd = dp(14) })
        if (!television && row.value != null) {
            // Long track and release names get the full text column on a phone.
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                isDuplicateParentStateEnabled = true
                addView(label(row.label, colors, "archivo-strong", 2))
                addView(label(row.value, quiet, "archivo-regular", 3).apply {
                    tag = "value"
                    textToken(R.dimen.finder_text_body_m)
                })
            }, LinearLayout.LayoutParams(0, -2, 1f))
        } else {
            addView(label(row.label, colors, "archivo-strong", 2), LinearLayout.LayoutParams(0, -2, 1f))
            row.value?.let { addView(label(it, quiet, "archivo-regular", 1).apply { tag = "value" }, LinearLayout.LayoutParams(-2, -2).apply { marginStart = dp(12) }) }
        }
        if (row.opens) addView(icon(R.drawable.player_chevron, quiet), LinearLayout.LayoutParams(dp(22), dp(22)).apply { marginStart = dp(4) })
        if (row.live) setOnClickListener {
            if (row.opens) opened(row.label)
            else {
                close()
                row.act?.invoke()
            }
        }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }

    private val MenuRow.live get() = opens || act != null
    private fun MenuRow.spoken() = listOfNotNull(label, value).joinToString(", ")

    private val focus = intArrayOf(android.R.attr.state_focused)
    private val press = intArrayOf(android.R.attr.state_pressed)

    private fun rowBackground(selectable: Boolean, outlined: Boolean = false) = StateListDrawable().apply {
        fun fill(color: Int) = GradientDrawable().apply {
            cornerRadius = resources.getDimension(R.dimen.finder_radius_md)
            setColor(color)
        }
        addState(press, fill(token(R.color.finder_brand)))
        addState(focus, fill(token(R.color.finder_fg)))
        if (selectable) addState(intArrayOf(android.R.attr.state_selected), fill(token(R.color.finder_brand_tint)))
        addState(intArrayOf(), fill(token(R.color.finder_raised).seenThrough(0f)).apply {
            if (outlined) setStroke(dp(1), token(R.color.finder_line))
        })
    }

    /**
     * A title in the panel. A section's ("Voz") is in caps; a heading inside a list, a resolution or a
     * language, keeps its case, so "96p" reads as everywhere else (#2189).
     */
    private fun heading(label: String, caps: Boolean = true) = TextView(context).apply {
        text = label
        typeface = cinemaFont("archivo-strong")
        textToken(R.dimen.finder_text_overline)
        isAllCaps = caps
        letterSpacing = .08f
        setTextColor(token(R.color.finder_fg2))
        setPadding(dp(4), dp(18), 0, dp(6))
    }

    /** On TV, where a link cannot be followed, the address goes under the sentence. */
    private fun credit(link: PanelLink) = TextView(context).apply {
        text = if (television) link.text + "\n" + link.url else link.text
        typeface = cinemaFont("archivo-regular")
        textToken(R.dimen.finder_text_body_m)
        setTextColor(token(R.color.finder_fg2))
        setPadding(dp(4), dp(12), 0, dp(6))
        if (!television) {
            paintFlags = paintFlags or android.graphics.Paint.UNDERLINE_TEXT_FLAG
            minHeight = dp(44)
            gravity = Gravity.CENTER_VERTICAL
            contentDescription = link.text + ", link"
            setOnClickListener {
                context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(link.url))
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }

    private fun note(label: String) = TextView(context).apply {
        text = label
        typeface = cinemaFont("archivo-regular")
        textToken(R.dimen.finder_text_body_m)
        setTextColor(token(R.color.finder_fg2))
        setPadding(dp(4), 0, 0, dp(6))
    }

    /** A long release name breaks after its dots, not mid-word. */
    private fun breaking(name: String) = name.replace(".", ".\u200B")

    /**
     * A line of Detalhes: its label over its value, and its notes under. It takes the focus, so
     * the D-pad scrolls through a long one on TV.
     */
    private fun fact(fact: PanelFact) = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        isFocusable = true
        background = rowBackground(false)
        setPadding(dp(4), dp(6), dp(4), dp(6))
        val fg = ColorStateList(arrayOf(focus, intArrayOf()), intArrayOf(token(R.color.finder_canvas), token(R.color.finder_fg)))
        val quiet = ColorStateList(arrayOf(focus, intArrayOf()), intArrayOf(token(R.color.finder_canvas), token(R.color.finder_fg2)))
        fun line(value: CharSequence, size: Int, font: String, tint: ColorStateList) = TextView(context).apply {
            text = value
            typeface = cinemaFont(font)
            textToken(size)
            setTextColor(tint)
            isDuplicateParentStateEnabled = true
            breakStrategy = android.graphics.text.LineBreaker.BREAK_STRATEGY_BALANCED
        }
        fact.label?.let { addView(line(it, R.dimen.finder_text_body_m, "archivo-regular", quiet)) }
        val value = android.text.SpannableString(if (fact.kind == PanelFact.Kind.FILE) breaking(fact.value) else fact.value)
        fact.mark?.let { value.setSpan(android.text.style.ForegroundColorSpan(token(R.color.finder_mark_ink)), it.first,
            it.last + 1, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE) }
        val shown = when (fact.kind) {
            PanelFact.Kind.TITLE -> line(value, R.dimen.finder_text_title_m, "archivo-title", fg)
            PanelFact.Kind.SUBTITLE -> line(value, R.dimen.finder_text_title_s, "archivo-strong", fg)
            PanelFact.Kind.QUIET -> line(value, R.dimen.finder_text_body_m, "archivo-regular", quiet)
            PanelFact.Kind.BODY, PanelFact.Kind.FILE -> line(value, R.dimen.finder_text_body_l, "archivo-regular", fg)
        }
        addView(if (fact.seal == null) shown else WrappingLine(context).apply {
            if (fact.value.isNotEmpty()) add(shown)
            add(line(fact.seal, R.dimen.finder_text_body_m, "archivo-title", ColorStateList.valueOf(token(R.color.finder_fg))).apply {
                sealStyle()
                contentDescription = ageRatingLabel(fact.seal)
            })
        })
        fact.notes.forEach { addView(line(breaking(it), R.dimen.finder_text_body_m, "archivo-regular", quiet)) }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }

    /** The label, then the [PanelChoice.note] in a smaller size, under the label. */
    private fun rowText(choice: PanelChoice, check: String, indent: Int): CharSequence {
        if (choice.note == null) return check + choice.label
        val text = SpannableStringBuilder(check + choice.label)
        val small = resources.getDimensionPixelSize(R.dimen.finder_text_body_m)
        text.append("\n").append(choice.note, TextAppearanceSpan(null, 0, small, ink(R.color.finder_fg2), null),
            Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        if (indent > 0) {
            // Each \n starts a paragraph, whose first line would lose the margin.
            val below = text.indexOf("\n") + 1
            text.setSpan(LeadingMarginSpan.Standard(0, indent), 0, below, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            text.setSpan(LeadingMarginSpan.Standard(indent), below, text.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
        }
        return text
    }

    /** A [color] on a row, dark while the row has the focus. */
    private fun ink(color: Int) = ColorStateList(arrayOf(press, focus, intArrayOf()),
        intArrayOf(token(R.color.finder_on_brand), token(R.color.finder_canvas), token(color)))

    private fun row(choice: PanelChoice, id: String): View = choice.card?.let { cardRow(choice, it, id) }
        ?: choice.language?.let { languageRow(choice, it, id) } ?: textRow(choice, id)

    /**
     * [row] with the arrow of its [versions] at its end. → on the row opens them, as on the web, so the D-pad has one
     * stop for each language; a finger and TalkBack have the arrow.
     */
    private fun withArrow(row: View, versions: PanelPage, id: String) = LinearLayout(context).apply {
        gravity = Gravity.CENTER_VERTICAL
        openers[id] = versions
        addView(row, LinearLayout.LayoutParams(0, -2, 1f))
        addView(Button(context).apply {
            iconStyle(R.drawable.player_chevron, dp(48), versions.spoken)
            tag = "$id:versions"
            isFocusable = false
            setOnClickListener { opened(versions, id) }
        })
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }

    /** A subtitle's row: the check, the flag with its code, then the name over its note. The screen reader stops on it once. */
    private fun languageRow(choice: PanelChoice, language: SpokenLanguage, id: String) = object : LinearLayout(context) {
        override fun getAccessibilityClassName(): CharSequence = Button::class.java.name
    }.apply {
        tag = id
        isFocusable = true
        isSelected = choice.selected
        contentDescription = spoken(language.label, choice)
        background = rowBackground(true)
        minimumHeight = dp(48)
        val above = dp(if (choice.note == null) 12 else 8)
        setPadding(dp(16), above, dp(10), above)
        fun words(value: String, size: Int, font: String, color: Int = R.color.finder_fg) = TextView(context).apply {
            text = value
            typeface = cinemaFont(font)
            textToken(size)
            setTextColor(ink(color))
            isDuplicateParentStateEnabled = true
        }
        // As wide as the check of the other rows, so every line starts at the same place.
        addView(words("✓  ", R.dimen.finder_text_body_l, "archivo-strong").apply {
            tag = "check"
            if (!choice.selected) visibility = INVISIBLE
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
        }, LinearLayout.LayoutParams(-2, -2))
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            isDuplicateParentStateEnabled = true
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            // With a large font the name goes under the flag, whole.
            addView(WrappingLine(context).apply {
                add(languageMarkView(context, language.mark, ink(R.color.finder_fg), R.dimen.finder_text_body_m).apply { tag = "language" })
                add(words(choice.label, R.dimen.finder_text_body_l, if (choice.selected) "archivo-strong" else "archivo-regular"))
            })
            baselineAlignedChildIndex = 0
            choice.note?.let { addView(words(it, R.dimen.finder_text_body_m, "archivo-regular", R.color.finder_fg2).apply { tag = "note" }) }
        }, LinearLayout.LayoutParams(0, -2, 1f))
        setOnClickListener {
            choice.pick()
            refresh()
        }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }

    private fun spoken(label: String, choice: PanelChoice) =
        listOfNotNull(label, choice.note, "escolhido".takeIf { choice.selected },
            // The remote has no stop on the arrow, whose words would not be heard.
            "seta para a direita abre as versões".takeIf { television && choice.versions != null }).joinToString(", ")

    private fun cardRow(choice: PanelChoice, card: SourceCard, id: String) = SourceCardView(context, card, choice.selected, television, ::ink).apply {
        tag = id
        background = rowBackground(true)
        setOnClickListener {
            choice.pick()
            refresh()
        }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }

    private fun textRow(choice: PanelChoice, id: String) = Button(context).apply {
        tag = id
        isSelected = choice.selected
        isEnabled = choice.enabled
        if (!choice.enabled) alpha = 0.55f
        isAllCaps = false
        stateListAnimator = null
        elevation = 0f
        gravity = Gravity.CENTER_VERTICAL or Gravity.START
        typeface = cinemaFont(if (choice.selected) "archivo-strong" else "archivo-regular")
        textToken(R.dimen.finder_text_body_l)
        minHeight = dp(48)
        minimumHeight = dp(48)
        // Every label starts at the same place, with or without the check.
        val mark = paint.measureText("✓  ").toInt()
        val check = if (choice.selected) 0 else mark
        text = rowText(choice, if (choice.selected) "✓  " else "", if (choice.selected) mark else 0)
        setPadding(if (choice.checks) dp(16) + check else dp(10), dp(8), dp(16), dp(8))
        contentDescription = spoken(choice.label, choice) + if (choice.unsure) ", procurar uma fonte" else ""
        val on = intArrayOf(android.R.attr.state_selected)
        backgroundTintList = null
        background = rowBackground(true)
        setTextColor(ColorStateList(arrayOf(press, focus, on, intArrayOf()), intArrayOf(
            token(R.color.finder_on_brand), token(R.color.finder_canvas), token(R.color.finder_fg),
            token(R.color.finder_fg).let { if (choice.unsure) it and 0xFFFFFF or (UNSURE_ALPHA shl 24) else it })))
        choice.swatch?.let { color ->
            setCompoundDrawablesRelative(null, null, GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(color)
                setStroke(dp(1), token(R.color.finder_line_strong))
                setBounds(0, 0, dp(22), dp(22))
            }, null)
        }
        choice.page?.let { page ->
            openers[id] = page
            contentDescription = page.spoken + ", abre outra página"
            val chevron = context.getDrawable(R.drawable.player_chevron)!!.mutate().apply { setBounds(0, 0, dp(22), dp(22)) }
            setCompoundDrawablesRelative(null, null, chevron, null)
            compoundDrawableTintList = textColors
        }
        setOnClickListener {
            if (!choice.enabled) return@setOnClickListener
            choice.page?.let { return@setOnClickListener opened(it, id) }
            choice.pick()
            refresh()
        }
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(2) }
    }
}
