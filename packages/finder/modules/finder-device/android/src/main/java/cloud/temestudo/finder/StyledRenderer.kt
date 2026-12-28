package cloud.temestudo.finder

import android.graphics.Bitmap
import android.graphics.fonts.Font
import android.os.Build
import io.github.peerless2012.ass.Ass
import io.github.peerless2012.ass.AssTexType
import java.nio.ByteBuffer

// TrueType, OpenType, TrueType Collection and legacy Apple TrueType.
private val FONT_HEADERS = setOf(0x0001_0000, 0x4f54_544f, 0x7474_6366, 0x7472_7565)

internal data class Ink(val left: Int, val top: Int, val bitmap: Bitmap)

internal data class StyledDrawing(val images: List<Ink>, val covered: Set<String>)

/** One native session per selected script. All calls including teardown are on the same worker. */
internal class StyledRenderer(private val file: StyledFile) : AutoCloseable {
    private val library = Ass()
    private val renderer by lazy { library.createRender() }
    private val track = library.createTrack()
    private var fontsReady = false
    private var active = emptyList<StyledLine>()
    private var images = emptyList<Ink>()

    /** Only what the author placed or timed: the dialogue follows her look, Padrão too (#3944). */
    fun frame(script: StyledTrack, time: Long, width: Int, height: Int): StyledDrawing {
        if (!fontsReady) {
            check(file.fonts.isNotEmpty()) { "ass_no_fonts" }
            for ((name, bytes) in file.fonts) {
                // On older TVs there is no public font parser for a memory buffer.
                check(bytes.size >= 12 && ByteBuffer.wrap(bytes).int in FONT_HEADERS) { "ass_font_invalid" }
                if (Build.VERSION.SDK_INT >= 29) {
                    val buffer = ByteBuffer.allocateDirect(bytes.size).apply { put(bytes); flip() }
                    runCatching { Font.Builder(buffer).build() }.onFailure { error("ass_font_invalid") }
                }
                library.addFont(name, bytes)
            }
            renderer.setCacheLimit(2048, 16)
            renderer.setTrack(track)
            fontsReady = true
            track.readBuffer(script.header)
        }
        renderer.setFrameSize(width, height)
        val next = script.lines.filter { time >= it.start && time < it.start + it.duration && !it.dialogue }
        if (next != active) {
            track.clearEvent()
            for (line in next) track.readChunk(line.start, line.duration, line.packet.toByteArray())
            active = next
        }
        val frame = renderer.renderFrame(time, AssTexType.BITMAP_RGBA)
        if (frame == null) images = emptyList()
        else if (frame.changed != 0) images = frame.images.orEmpty().mapNotNull { tex ->
            tex.bitmap?.let { Ink(tex.x, tex.y, it) }
        }
        return StyledDrawing(images, if (images.isEmpty()) emptySet() else active.map { it.text }.toSet())
    }

    override fun close() {
        if (fontsReady) renderer.release()
        track.release()
        library.release()
    }
}
