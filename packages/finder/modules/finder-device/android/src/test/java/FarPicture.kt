package cloud.temestudo.finder

import java.nio.ByteBuffer

/**
 * A Matroska film of 20 s with a place to jump to at 4 s, as a subtitle's cue makes, where no whole picture begins: the
 * next one is at 6 s, after [megabytes] of pictures that need the one before. Nothing comes before 4 s: a whole picture
 * there, already read when the tracks are chosen, would do to begin from, and the test would depend on who was faster.
 */
internal fun farPicture(megabytes: Int): ByteArray {
    val far = cluster(4_000) {
        repeat(megabytes) { block(it * 2_000 / megabytes, key = false, size = 1024 * 1024) }
        block(2_000, key = true)
        for (at in 2_100..15_900 step 100) block(at, key = false)
    }
    val head = element(0x1549A966, element(0x2AD7B1, number(1_000_000)), element(0x4489, ByteBuffer.allocate(4).putFloat(20_000f).array())) +
        element(0x1654AE6B, element(0xAE, element(0xD7, number(1)), element(0x73C5, number(1)), element(0x83, number(1)),
            element(0x86, "V_MPEG4/ISO/AVC".toByteArray()), element(0x63A2, avc), element(0xE0, element(0xB0, number(1280)), element(0xBA, number(720)))))
    fun cues(after: Int) = element(0x1C53BB6B, cue(4_000, after))
    val before = head + cues(head.size + cues(0).size)
    return element(0x1A45DFA3, element(0x4282, "matroska".toByteArray()), element(0x4287, number(4)), element(0x4285, number(2))) +
        element(0x18538067, before, far)
}

private fun number(value: Int) = ByteBuffer.allocate(4).putInt(value).array()

private fun element(id: Int, vararg parts: ByteArray): ByteArray {
    val name = number(id).dropWhile { it == 0.toByte() }.toByteArray()
    val size = ByteBuffer.allocate(8).putLong((1L shl 56) or parts.sumOf { it.size }.toLong()).array()
    // Of its exact size: a copy of a far picture is 40 MB.
    return ByteBuffer.allocate(name.size + size.size + parts.sumOf { it.size }).apply {
        put(name)
        put(size)
        parts.forEach(::put)
    }.array()
}

/**
 * A film of 20 s with whole pictures at 0, 6 and 12 s, each in the index, which also has an entry for the subtitle that
 * begins at 4 s, as mkvmerge writes it (#5003). [pictures] false leaves the subtitle's alone.
 */
internal fun subtitleInTheIndex(pictures: Boolean = true): ByteArray {
    val clusters = listOf(0 to 4_000, 4_000 to 6_000, 6_000 to 12_000, 12_000 to 20_000).map { (from, to) ->
        cluster(from) {
            for (at in from until to step 100) block(at - from, key = at % 6_000 == 0 && at <= 12_000)
            if (from == 4_000) made += element(0xA0, element(0xA1, byteArrayOf(0x82.toByte(), 0, 0, 0), "Oi".toByteArray()), element(0x9B, number(1_000)))
        }
    }
    val head = element(0x1549A966, element(0x2AD7B1, number(1_000_000)), element(0x4489, ByteBuffer.allocate(4).putFloat(20_000f).array())) +
        element(0x1654AE6B, element(0xAE, element(0xD7, number(1)), element(0x73C5, number(1)), element(0x83, number(1)),
            element(0x86, "V_MPEG4/ISO/AVC".toByteArray()), element(0x63A2, avc), element(0xE0, element(0xB0, number(1280)), element(0xBA, number(720)))),
            element(0xAE, element(0xD7, number(2)), element(0x73C5, number(2)), element(0x83, number(17)), element(0x86, "S_TEXT/UTF8".toByteArray())))
    fun cues(after: Int): ByteArray {
        val at = clusters.runningFold(after) { sum, it -> sum + it.size }
        return element(0x1C53BB6B, *listOfNotNull(cue(0, at[0]).takeIf { pictures }, cue(4_000, at[1], track = 2), cue(6_000, at[2]).takeIf { pictures },
            cue(12_000, at[3]).takeIf { pictures }).toTypedArray())
    }
    return element(0x1A45DFA3, element(0x4282, "matroska".toByteArray()), element(0x4287, number(4)), element(0x4285, number(2))) +
        element(0x18538067, head + cues(head.size + cues(0).size), *clusters.toTypedArray())
}

/** A subtitle track of a [subtitledFilm]: when it says something, in ms. */
internal class Said(val starts: List<Int>, val codec: String = "S_TEXT/UTF8", val name: String = "", val forced: Boolean = false)

/**
 * A film of [minutes] with these subtitles, the first one as track 2. [indexed], each of their lines is in the index, as
 * mkvmerge writes it; HandBrake leaves them out. The index is at the end, and the head of the file names it, or another
 * head at the end that does, after [hops] of them. [ends] false leaves the last head with no index to name.
 */
internal fun subtitledFilm(minutes: Int, vararg said: Said, indexed: Boolean = true, hops: Int = 0, ends: Boolean = true): ByteArray {
    val clusters = (0 until minutes * 60_000 step 30_000).map { from ->
        cluster(from) {
            block(0, key = true)
            said.forEachIndexed { i, track ->
                track.starts.filter { it in from until from + 30_000 }.forEach { at ->
                    val place = byteArrayOf((0x82 + i).toByte(), ((at - from) shr 8).toByte(), (at - from).toByte(), 0)
                    made += element(0xA0, element(0xA1, place, "Oi".toByteArray()), element(0x9B, number(1_000)))
                }
            }
        }
    }
    val info = element(0x1549A966, element(0x2AD7B1, number(1_000_000)), element(0x4489, ByteBuffer.allocate(4).putFloat(minutes * 60_000f).array()))
    val tracks = element(0x1654AE6B, element(0xAE, element(0xD7, number(1)), element(0x73C5, number(1)), element(0x83, number(1)),
        element(0x86, "V_MPEG4/ISO/AVC".toByteArray()), element(0x63A2, avc), element(0xE0, element(0xB0, number(1280)), element(0xBA, number(720)))),
        *said.mapIndexed { i, track ->
            element(0xAE, element(0xD7, number(i + 2)), element(0x73C5, number(i + 2)), element(0x83, number(17)),
                element(0x55AA, number(if (track.forced) 1 else 0)), element(0x536E, track.name.toByteArray()), element(0x86, track.codec.toByteArray()), element(0x63A2, number(0)))
        }.toTypedArray())
    val places = clusters.runningFold(head(0x1C53BB6B, 0).size + info.size + tracks.size) { sum, it -> sum + it.size }
    val entries = clusters.indices.map { Triple(it * 30_000, places[it], 1) } +
        if (indexed) said.flatMapIndexed { i, track -> track.starts.map { Triple(it, places[it / 30_000], i + 2) } } else emptyList()
    val index = element(0x1C53BB6B, *entries.sortedBy { it.first }.map { (ms, place, track) -> cue(ms, place, track) }.toTypedArray())
    val after = places.last() + if (ends) index.size else 0
    // The last head names the index, and each one before it the next.
    val heads = List(hops) { hop ->
        if (hop < hops - 1) head(0x114D9B74, after + (hop + 1) * head(0, 0).size) else head(if (ends) 0x1C53BB6B else 0x1254C367, places.last())
    }
    val first = if (hops > 0) head(0x114D9B74, after) else head(0x1C53BB6B, places.last())
    return element(0x1A45DFA3, element(0x4282, "matroska".toByteArray()), element(0x4287, number(4)), element(0x4285, number(2))) +
        element(0x18538067, first, info, tracks, *clusters.toTypedArray(), if (ends) index else ByteArray(0), *heads.toTypedArray())
}

/**
 * A film of [minutes] with two sound tracks, 2 and 3, whose blocks of 100 ms say where they are ([FakeSpeechDecoder]);
 * the ones of track 3 say it is a minute later. Each half minute has a whole picture of [weight] bytes, and each block of
 * track 3 is [heavier] by so many, with a picture each second, for a film of a real bit rate. [text] gives it a text track, 4, with a line every 5 s.
 */
internal fun talkingFilm(minutes: Int, weight: Int = 100, indexed: Boolean = true, heavier: Int = 0, text: Boolean = false): ByteArray {
    val clusters = (0 until minutes * 60_000 step 30_000).map { from ->
        cluster(from) {
            block(0, key = true, size = weight)
            for (at in 0 until 30_000 step 100) for (track in 2..3) {
                if (heavier > 0 && track == 2 && at % 1_000 == 0 && at > 0) block(at, key = false)
                made += element(0xA3,
                byteArrayOf((0x80 + track).toByte(), (at shr 8).toByte(), at.toByte(), 0x80.toByte()), number(from + at + (track - 2) * 60_000), number(100), ByteArray(if (track == 3) heavier else 0))
            }
            if (text) for (at in 1_000 until 30_000 step 5_000) made += element(0xA0,
                element(0xA1, byteArrayOf(0x84.toByte(), (at shr 8).toByte(), at.toByte(), 0), "Oi".toByteArray()), element(0x9B, number(1_000)))
        }
    }
    fun sound(track: Int) = element(0xAE, element(0xD7, number(track)), element(0x73C5, number(track)), element(0x83, number(2)), element(0x86, "A_AC3".toByteArray()),
        element(0xE1, element(0xB5, ByteBuffer.allocate(4).putFloat(48_000f).array()), element(0x9F, number(6))))
    val info = element(0x1549A966, element(0x2AD7B1, number(1_000_000)), element(0x4489, ByteBuffer.allocate(4).putFloat(minutes * 60_000f).array()))
    val tracks = element(0x1654AE6B, element(0xAE, element(0xD7, number(1)), element(0x73C5, number(1)), element(0x83, number(1)),
        element(0x86, "V_MPEG4/ISO/AVC".toByteArray()), element(0x63A2, avc), element(0xE0, element(0xB0, number(1280)), element(0xBA, number(720)))), sound(2), sound(3),
        if (text) element(0xAE, element(0xD7, number(4)), element(0x73C5, number(4)), element(0x83, number(17)), element(0x22B59C, "eng".toByteArray()),
            element(0x86, "S_TEXT/UTF8".toByteArray())) else ByteArray(0))
    val first = if (indexed) head(0x1C53BB6B, 0).size else 0
    val places = clusters.runningFold(first + info.size + tracks.size) { sum, it -> sum + it.size }
    val index = element(0x1C53BB6B, *clusters.indices.map { cue(it * 30_000, places[it]) }.toTypedArray())
    return element(0x1A45DFA3, element(0x4282, "matroska".toByteArray()), element(0x4287, number(4)), element(0x4285, number(2))) +
        element(0x18538067, if (indexed) head(0x1C53BB6B, places.last()) else ByteArray(0), info, tracks, *clusters.toTypedArray(), if (indexed) index else ByteArray(0))
}

/** A head of the file that says where one part of it is. */
private fun head(id: Int, position: Int) =
    element(0x114D9B74, element(0x4DBB, element(0x53AB, ByteBuffer.allocate(4).putInt(id).array()), element(0x53AC, number(position))))

private fun cue(ms: Int, position: Int, track: Int = 1) =
    element(0xBB, element(0xB3, number(ms)), element(0xB7, element(0xF7, number(track)), element(0xF1, number(position))))

private class Blocks {
    val made = mutableListOf<ByteArray>()
    fun block(ms: Int, key: Boolean, size: Int = 100) {
        val picture = ByteBuffer.allocate(size).putInt(size - 4).put(if (key) 0x65 else 0x41).array()
        made += element(0xA3, byteArrayOf(0x81.toByte(), (ms shr 8).toByte(), ms.toByte(), if (key) 0x80.toByte() else 0), picture)
    }
}

private fun cluster(ms: Int, fill: Blocks.() -> Unit) =
    element(0x1F43B675, element(0xE7, number(ms)), *Blocks().apply(fill).made.toTypedArray())

/** What an H.264 decoder needs to begin, from a real file. */
internal val avc by lazy {
    val file = checkNotNull(Decoders::class.java.classLoader!!.getResource("keyframes.mkv")).readBytes()
    val at = (0 until file.size - 2).first { file[it] == 0x63.toByte() && file[it + 1] == 0xA2.toByte() }
    val first = file[at + 2].toInt() and 0xFF
    val width = Integer.numberOfLeadingZeros(first) - 23
    var size = first and (0xFF shr width)
    for (i in 1 until width) size = (size shl 8) or (file[at + 2 + i].toInt() and 0xFF)
    file.copyOfRange(at + 2 + width, at + 2 + width + size)
}
