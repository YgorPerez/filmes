package cloud.temestudo.finder

import org.json.JSONArray
import org.json.JSONObject

/**
 * The player's panels open in the phones' remotes (#3765, #3766), each with the pages its phone went into, as [PlayerPanel]
 * keeps its own. The rows are the ones the TV would draw, and nothing opens on it. `packages/finder/remote-panels.ts`
 * describes the frames. Main thread only.
 */
internal class RemotePanels(
    /** The panel of a name, as the player opens it; none while it opens none. */
    private val panel: (String) -> Source?,
    /** What the rows are of: another one of it refuses the rows of the one before. */
    private val version: () -> Int,
    private val send: (JSONObject) -> Unit
) {
    class Source(val title: String, val content: () -> List<PanelSection>)

    private class Open(val name: String) {
        /** Kept while it is open: Episódios has its own Temporada in each phone. */
        var first: Source? = null
        val pages = ArrayDeque<PanelPage>()
        /** The numbers the phone has are good for the rows of this [meaning]. */
        var sample = 0L
        var meaning = ""
        var said = ""
    }

    /** What a number of the frame does. Its [name] says what it is, without its check or its value. */
    private class Action(val name: String, val take: (JSONObject) -> Unit)

    private class Shown(val title: String, val back: String?, val sections: JSONArray, val actions: List<Action>, version: Int) {
        val meaning = actions.joinToString("\n", "$version\n$title\n") { it.name }
    }

    private val open = mutableMapOf<String, Open>()
    private var samples = 0L

    fun receive(frame: JSONObject) {
        val phone = frame.optString("controller").ifEmpty { return }
        val name = frame.optString("name")
        when (frame.optString("do")) {
            "open" -> tell(phone, Open(name).also { open[phone] = it }, always = true)
            "close" -> if (open[phone]?.name == name) open.remove(phone)
            "back" -> answer(phone, frame) { now, _ -> now.pages.removeLastOrNull() }
            "take" -> answer(phone, frame) { _, shown -> shown.actions.getOrNull(frame.optInt("row", -1))?.take?.invoke(frame) }
        }
    }

    private fun answer(phone: String, frame: JSONObject, act: (Open, Shown) -> Unit) {
        val now = open[phone]?.takeIf { it.name == frame.optString("name") } ?: return ended(phone, frame.optString("name"))
        val shown = read(now) ?: return close(phone)
        // What she saw is no longer what the row is: she gets the rows there are now.
        if (frame.optLong("sample") != now.sample || shown.meaning != now.meaning) return tell(phone, now, always = true)
        act(now, shown)
        // The row may have closed it, as a quality does.
        if (open[phone] === now) tell(phone, now)
    }

    /** What the player shows changed: each phone hears its panel again, when it is another. */
    fun follow() = open.toList().forEach { (phone, now) -> tell(phone, now) }

    /** Another source plays: the pages about the one before give way to the first. */
    fun first() = open.values.forEach { now ->
        if (now.name in OF_THE_SOURCE && !changesTheLook(now.pages.lastOrNull()?.title)) now.pages.clear()
    }

    /** The player closes its panel, and so the ones of the phones. */
    fun close() = open.keys.toList().forEach(::close)

    /** Only [phones] are still there to hear it. */
    fun keep(phones: Set<String>) { open.keys.retainAll(phones) }

    private fun close(phone: String) {
        ended(phone, open.remove(phone)?.name ?: return)
    }

    private fun ended(phone: String, name: String) =
        send(JSONObject().put("type", "panel").put("controller", phone).put("name", name).put("closed", true))

    private fun tell(phone: String, now: Open, always: Boolean = false) {
        val shown = read(now) ?: return close(phone)
        if (shown.meaning != now.meaning) {
            now.meaning = shown.meaning
            now.sample = ++samples
        }
        val frame = JSONObject().put("type", "panel").put("controller", phone).put("name", now.name)
            .put("sample", now.sample).put("title", shown.title).put("back", shown.back).put("sections", shown.sections).fitting()
        val said = frame.toString()
        if (!always && said == now.said) return
        now.said = said
        send(frame)
    }

    /** The rows there are now: of the last page that still has some, as the player's panel leaves an empty one. */
    private fun read(now: Open): Shown? {
        val there = panel(now.name) ?: return null
        val first = now.first ?: there.also { now.first = it }
        while (true) {
            val page = now.pages.lastOrNull()
            val sections = page?.content?.invoke() ?: first.content()
            if (sections.isEmpty() && page == null) return null
            if (sections.isEmpty()) {
                now.pages.removeLast()
                continue
            }
            val back = if (page == null) null else now.pages.getOrNull(now.pages.size - 2)?.title ?: first.title
            val actions = mutableListOf<Action>()
            val described = JSONArray(sections.map { describe(it, actions, now) })
            return Shown(page?.title ?: first.title, back, described, actions, version())
        }
    }

    private fun describe(section: PanelSection, actions: MutableList<Action>, now: Open): JSONObject {
        fun number(name: String, take: (JSONObject) -> Unit): Int {
            actions += Action(section.title + "/" + name, take)
            return actions.size - 1
        }
        fun row(choice: PanelChoice) = JSONObject()
            .put("row", number(listOfNotNull(choice.section, choice.label, choice.enabled).joinToString("/")) {
                val page = choice.page
                if (page != null) now.pages += page else if (choice.enabled) choice.pick()
            })
            .put("label", choice.label).put("note", choice.note).put("section", choice.section)
            .said("selected", choice.selected).said("disabled", !choice.enabled).said("unsure", choice.unsure)
            .said("opens", choice.page != null)
            .put("spoken", choice.page?.spoken ?: choice.language?.label ?: "${choice.label}, procurar uma fonte".takeIf { choice.unsure })
            .put("mark", choice.language?.mark?.let(::mark)).put("card", choice.card?.let(::card))
            // A remote from before knows no arrow: its row still picks the language.
            .put("versions", choice.versions?.let { page -> number(page.spoken) { now.pages += page } })
        fun rows(choices: List<PanelChoice>) = choices.takeIf { it.isNotEmpty() }?.let { JSONArray(it.map(::row)) }
        return JSONObject().put("title", section.title).put("note", section.note)
            .put("facts", section.facts.takeIf { it.isNotEmpty() }?.let { JSONArray(it.map(::fact)) })
            .put("card", section.card?.let { card(it).put("spoken", it.spoken) }).put("rows", rows(section.choices))
            .put("slider", section.ruler?.let { ruler ->
                JSONObject().put("row", number(ruler.name) { frame ->
                    if (!frame.has("value")) return@number
                    val steps = (frame.getInt("value").coerceIn(ruler.range) - ruler.range.first) / ruler.step
                    ruler.move(ruler.range.first + steps * ruler.step)
                }).put("name", ruler.name).put("min", ruler.range.first).put("max", ruler.range.last).put("step", ruler.step)
                    .put("value", ruler.value).put("said", ruler.said(ruler.value))
                    .put("parts", ruler.parts.takeIf { it > 1 })
            }).put("under", rows(section.ruler?.under?.invoke().orEmpty()))
            .put("stepper", section.stepper?.let { stepper ->
                JSONObject().put("row", number(stepper.less + stepper.more) { frame ->
                    val by = frame.optInt("by")
                    // One whose value is not all that changes moves once, as its button does.
                    repeat(if (stepper.read == null) minOf(1, kotlin.math.abs(by)) else kotlin.math.abs(by)) {
                        if (by < 0) stepper.down() else stepper.up()
                    }
                }).put("value", stepper.value).put("less", stepper.less).put("more", stepper.more)
                    .put("lessSpoken", stepper.lessSpoken).put("moreSpoken", stepper.moreSpoken).said("holds", stepper.read != null)
            }).put("credit", section.credit?.let { JSONObject().put("text", it.text).put("url", it.url) })
    }

    /** A line of Detalhes. `marked`: how much of the value, from its start, is in the mark's ink. */
    private fun fact(fact: PanelFact) = JSONObject().put("value", fact.value).put("label", fact.label)
        .put("notes", fact.notes.takeIf { it.isNotEmpty() }?.let(::JSONArray))
        .put("kind", fact.kind.takeIf { it != PanelFact.Kind.BODY }?.name?.lowercase())
        .put("marked", fact.mark?.let { it.last + 1 }).put("seal", fact.seal)

    private fun mark(mark: LanguageMark) = JSONObject().put("code", mark.code).put("flag", mark.flag)

    private fun card(card: SourceCard) = JSONObject().put("quality", card.quality).put("hdr", card.hdr).put("size", card.size)
        .put("languages", JSONArray(card.languages.map(::mark))).put("more", card.more.takeIf { it > 0 })
        .said("guessed", card.guessed).said("dubbed", card.dubbed).put("channels", card.channels).put("notes", JSONArray(card.notes))

    /** A fact is in the frame only when it holds. */
    private fun JSONObject.said(key: String, holds: Boolean) = apply { if (holds) put(key, true) }

    /** The server closes a connection over a longer frame: the end of the longest list is left out. */
    private fun JSONObject.fitting() = apply {
        while (toString().length > LIMIT) {
            val sections = getJSONArray("sections")
            val longest = List(sections.length()) { sections.getJSONObject(it).optJSONArray("rows") }.filterNotNull()
                .maxByOrNull { it.length() }?.takeIf { it.length() > 0 } ?: return@apply
            repeat(minOf(10, longest.length())) { longest.remove(longest.length() - 1) }
        }
    }

    companion object {
        /** What `frontend/server/panel-frames.ts` takes, with room to spare. */
        private const val LIMIT = 60_000
        /** The panels a remote may open, by the names of `remote-panels.ts`, in the player's order. */
        val NAMES = listOf("voice", "subtitles", "quality", "episodes", "details", "options")
        /** Those whose pages list what one source has. */
        private val OF_THE_SOURCE = setOf("voice", "subtitles", "quality")
    }
}
