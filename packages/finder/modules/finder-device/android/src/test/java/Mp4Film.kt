package cloud.temestudo.finder

import java.nio.ByteBuffer

private fun bytes(size: Int, fill: ByteBuffer.() -> Unit) = ByteBuffer.allocate(size).apply(fill).array()

private fun box(name: String, vararg parts: ByteArray) = bytes(8 + parts.sumOf { it.size }) {
    putInt(capacity())
    put(name.toByteArray())
    parts.forEach(::put)
}

/** A box of whole numbers, of four bytes each, after its version. */
private fun table(name: String, vararg values: Int) = box(name, bytes(4 + values.size * 4) {
    putInt(0)
    values.forEach(::putInt)
})

/** A sample of an [mp4Film]: when, in ms, and its bytes. */
private class Sample(val at: Int, val bytes: ByteArray)

/**
 * An MP4 of [minutes] with a picture each half minute, as track 0 of the player, and these subtitles from 1 on, of the
 * kind their codec names. Each line lasts a second, and then an empty sample clears the screen, unless they are not
 * [cleared]. The header comes before the film or, [late], after it.
 */
internal fun mp4Film(minutes: Int, vararg said: Said, cleared: Boolean = true, late: Boolean = false): ByteArray {
    val end = minutes * 60_000
    val text = "Oi".toByteArray()
    val tracks = listOf(List(minutes * 2) { Sample(it * 30_000, ByteArray(100)) }) + said.map { track ->
        val vtt = track.codec == "wvtt"
        val line = if (vtt) box("vttc", box("payl", text)) else byteArrayOf(0, 2) + text
        val clear = if (vtt) box("vtte") else ByteArray(2)
        track.starts.flatMap { listOfNotNull(Sample(it, line), Sample(it + 1_000, clear).takeIf { cleared }) }
    }
    val film = box("mdat", *tracks.flatten().map { it.bytes }.toTypedArray())
    val type = box("ftyp", "isom".toByteArray(), ByteArray(4), "isom".toByteArray())
    fun header(from: Int): ByteArray {
        var place = from + 8
        return box("moov", table("mvhd", 0, 0, 1_000, end, *IntArray(20)), *tracks.mapIndexed { i, samples ->
            val kind = if (i == 0) "avc1" else said[i - 1].codec
            val entry = if (i == 0) box("avc1", bytes(78) {
                putShort(6, 1)
                putShort(24, 1280)
                putShort(26, 720)
            }, box("avcC", avc)) else box(kind, bytes(8) { putShort(6, 1) }, ByteArray(if (kind == "tx3g") 30 else 0))
            // What comes before the first sample is left out by an edit, as FFmpeg writes it.
            val first = samples.first().at
            box("trak", table("tkhd", 0, 0, i + 1, 0, end, *IntArray(15)),
                box("edts", table("elst", 2, first, -1, 0x1_0000, end - first, 0, 0x1_0000)),
                box("mdia", table("mdhd", 0, 0, 1_000, end - first, 0x55C4_0000),
                    box("hdlr", ByteArray(8), (if (i == 0) "vide" else "sbtl").toByteArray(), ByteArray(13)),
                    box("minf", box("stbl", box("stsd", bytes(8) { putInt(4, 1) }, entry),
                        table("stts", samples.size, *samples.flatMapIndexed { n, it -> listOf(1, (samples.getOrNull(n + 1)?.at ?: end) - it.at) }.toIntArray()),
                        table("stsc", 1, 1, 1, 1),
                        table("stsz", 0, samples.size, *samples.map { it.bytes.size }.toIntArray()),
                        table("stco", samples.size, *samples.map { place.also { _ -> place += it.bytes.size } }.toIntArray())))))
        }.toTypedArray())
    }
    return if (late) type + film + header(type.size) else type + header(type.size + header(0).size) + film
}
