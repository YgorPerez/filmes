package cloud.temestudo.finder

import org.json.JSONObject

/** Matroska chapters. Only free-form chapter display names are matched, not the track labels. */
private const val CHAPTERS = 0x1043_a770
private const val MAX_CHAPTER_BYTES = 256 * 1024

private class Element(val bytes: ByteArray, val id: Int = 0, val start: Int = 0,
                      val end: Int = bytes.size, val whole: Boolean = true) {
    fun children() = sequence {
        var at = start
        fun number(identifier: Boolean): Long? {
            if (at >= end) return null
            val first = bytes[at++].toInt() and 255
            val size = first.countLeadingZeroBits() - 23
            if (size !in 1..(if (identifier) 4 else 8) || at + size - 1 > end) return null
            var value = (if (identifier) first else first and (255 shr size)).toLong()
            repeat(size - 1) { value = value * 256 + (bytes[at++].toInt() and 255) }
            return value
        }
        while (at < end) {
            val key = number(true) ?: break
            val size = number(false) ?: break
            val limit = at + size
            val until = minOf(limit, end.toLong()).toInt()
            yield(Element(bytes, key.toInt(), at, until, limit <= end))
            at = until
        }
    }
    fun child(key: Int) = children().firstOrNull { it.id == key }
    fun uint(key: Int) = child(key)?.let {
        if (!it.whole || it.end - it.start !in 1..8) return@let null
        var value = 0L
        for (at in it.start until it.end) value = value * 256 + (bytes[at].toInt() and 255)
        value.takeIf { n -> n >= 0 }
    }
    fun name() = child(0x80)?.child(0x85)?.let {
        String(bytes, it.start, it.end - it.start, Charsets.UTF_8).trimEnd('\u0000').trim()
    }
}

private val names = listOf(
    "intro" to Regex("""^(op|opening|abertura|イントロ|オープニング)($|[\s\d:._-])""", RegexOption.IGNORE_CASE),
    "credits" to Regex("""^(ed|ending|encerramento|créditos|credits|エンディング)($|[\s\d:._-])""", RegexOption.IGNORE_CASE),
    "recap" to Regex("""^(recap|previously|resumo|前回までのあらすじ|あらすじ)($|[\s:._-])""", RegexOption.IGNORE_CASE)
)

internal fun chapterMarkers(head: ByteArray, length: Long, range: (Long, Long) -> ByteArray): JSONObject? {
    if (head.firstOrNull()?.toInt() != 0x1a) return null
    val segment = Element(head).child(0x1853_8067) ?: return null
    val direct = segment.child(CHAPTERS)
    val chapters = direct?.takeIf { it.whole } ?: run {
        val pointer = segment.child(0x114d_9b74)?.children()?.firstOrNull {
            it.id == 0x4dbb && it.uint(0x53ab) == CHAPTERS.toLong()
        }?.uint(0x53ac) ?: return null
        if (pointer >= length - segment.start) return null
        val offset = segment.start + pointer
        val data = range(offset, minOf(length - offset, MAX_CHAPTER_BYTES.toLong()))
        Element(data).child(CHAPTERS)?.takeIf { it.whole } ?: return null
    }
    val edition = chapters.child(0x45b9) ?: return null
    if (edition.uint(0x45dd) == 1L) return null
    val entries = edition.children().filter { it.id == 0xb6 && it.whole }.toList()
    val markers = JSONObject()
    entries.forEachIndexed { index, atom ->
        val name = atom.name() ?: return@forEachIndexed
        val kind = names.firstOrNull { it.second.containsMatchIn(name) }?.first ?: return@forEachIndexed
        if (markers.has(kind) || atom.uint(0x4598) == 0L) return@forEachIndexed
        val start = atom.uint(0x91) ?: return@forEachIndexed
        val end = atom.uint(0x92) ?: entries.getOrNull(index + 1)?.uint(0x91) ?: return@forEachIndexed
        if (end > start) markers.put(kind, JSONObject().put("source", "chapter")
            .put("start", start / 1e9).put("end", end / 1e9))
    }
    return markers.takeIf { it.length() > 0 }
}

/** A shared Matroska edition and its complete ordered list of chapter boundaries.
 * A duration, a release label or the title alone never identifies a cut. */
internal fun previewEdition(head: ByteArray): String? {
    val chapters = Element(head).child(0x1853_8067)?.child(CHAPTERS)?.takeIf { it.whole } ?: return null
    val edition = chapters.children().singleOrNull { it.id == 0x45b9 } ?: return null
    if (edition.uint(0x45dd) == 1L) return null
    val uid = edition.uint(0x45bc)?.takeIf { it > 0 } ?: return null
    val starts = edition.children().filter { it.id == 0xb6 }.map { it.uint(0x91) }.toList()
    if (starts.isEmpty() || null in starts) return null
    return "$uid/$starts"
}
