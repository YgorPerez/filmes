package cloud.temestudo.finder

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import java.nio.ByteBuffer
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The level of the title's own sound (#3556), from 0% to 200%, kept on the device for the profile and the title,
 * one for a whole série. The device's volume is not touched. Up to 100% the player's volume does it, at once and
 * with the samples as they are; over it, [LoudSound] raises them. Main thread, but for [boost] and [heard].
 */
internal class TitleVolume(context: Context? = null, person: String = "", film: String = "") {
    private val saved = context?.getSharedPreferences(FILE, Context.MODE_PRIVATE)
    private val key = "$person/$film"
    private val main = Handler(Looper.getMainLooper())
    private var player: ExoPlayer? = null

    var level = (saved?.getInt(key, 100) ?: 100).coerceIn(0, MAX)
        private set
    private var muted = false
    /** The sound goes undecoded to a soundbar or receiver, which alone can change its level. */
    var undecoded = false
        private set
    val silent get() = !undecoded && (muted || level == 0)
    /** The level as a screen reader says it. */
    val said get() = if (muted) "mudo, $level%" else "$level%"
    /** How much [LoudSound] raises the samples; 1 leaves them as the file has them. */
    @Volatile var boost = 1f
        private set
    /** Told each change, for the bar's icon. */
    var changed: () -> Unit = {}
    /** Told when the sound starts or stops going undecoded: the panel is another. */
    var rerouted: () -> Unit = {}

    init { boost = maxOf(level, 100) / 100f }

    /** The source's new player takes the level of the one before it. */
    fun attach(media: ExoPlayer) {
        player = media
        undecoded = false
        apply()
    }

    fun move(to: Int) {
        muted = false
        level = to.coerceIn(0, MAX)
        // No sound at all is Mudo by another way, and a title never opens muted.
        saved?.edit()?.run { if (level == 0 || level == 100) remove(key) else putInt(key, level) }?.apply()
        apply()
    }

    fun toggleMute() {
        // From 0% there is no level to come back to but the file's.
        if (level == 0) return move(100)
        muted = !muted
        apply()
    }

    /** What the player hands to the audio output, told by its playback thread. */
    fun heard(format: Format) {
        val direct = format.sampleMimeType != MimeTypes.AUDIO_RAW
        main.post {
            if (direct == undecoded) return@post
            undecoded = direct
            apply()
            rerouted()
        }
    }

    private fun apply() {
        boost = maxOf(level, 100) / 100f
        // A receiver may or may not obey the volume of a sound it decodes: it always gets the whole of it.
        player?.volume = if (undecoded) 1f else if (silent) 0f else minOf(level, 100) / 100f
        changed()
    }

    fun section(title: String = LABEL) = PanelSection("volume", title,
        note = if (undecoded) UNDECODED else null,
        ruler = if (undecoded) null else PanelRuler(FULL_NAME, "volume-level", 0..MAX, STEP, level,
            { said }, ::move) {
            listOfNotNull(
                PanelChoice("Mudo", silent) { toggleMute() },
                PanelChoice("Voltar a 100%", false) { move(100) }.takeIf { level != 100 })
        })

    companion object {
        private const val FILE = "volume"
        const val LABEL = "Volume"
        const val MAX = 200
        const val STEP = 10
        const val FULL_NAME = "Volume do filme"
        const val UNDECODED = "O som vai direto para a soundbar ou o receiver. Mude o volume por lá."

        /** Leaving the Casa takes what each profile watched with it. */
        fun forget(context: Context) = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().clear().apply()
    }
}

/** Tells [volume] what each sound the player opens is: decoded here, or passed on as it is in the file. */
internal class RoutedSink(sink: AudioSink, private val volume: () -> TitleVolume?) : ForwardingAudioSink(sink) {
    override fun configure(inputFormat: Format, specifiedBufferSize: Int, outputChannels: IntArray?) {
        super.configure(inputFormat, specifiedBufferSize, outputChannels)
        volume()?.heard(inputFormat)
    }
}

/**
 * Raises the decoded sound by [boost] and holds its peaks under full scale. At 1 it hands on the samples it was
 * given. All channels go down together, so a voice stays where it is, and the gain starts down before the peak,
 * as far as the buffer at hand reaches. Media3 runs its processors on 16-bit PCM, and skips them for a sound it
 * passes on undecoded.
 */
internal class LoudSound(private val boost: () -> Float) : BaseAudioProcessor() {
    /** On its way to [boost], a little each frame, so a press makes no click. */
    private var level = 1f
    /** What the last frame was multiplied by. */
    private var gain = 1f
    private var limits = FloatArray(0)

    override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat {
        if (inputAudioFormat.encoding != C.ENCODING_PCM_16BIT) throw AudioProcessor.UnhandledAudioFormatException(inputAudioFormat)
        return inputAudioFormat
    }

    override fun onFlush() {
        level = boost()
        gain = level
    }

    override fun queueInput(input: ByteBuffer) {
        val size = input.remaining()
        if (size == 0) return
        val output = replaceOutputBuffer(size)
        val wanted = boost()
        if (wanted == 1f && level == 1f) {
            gain = 1f
            output.put(input).flip()
            return
        }
        val channels = inputAudioFormat.channelCount
        val frames = size / (2 * channels)
        val step = 1000f / (RAMP_MS * inputAudioFormat.sampleRate)
        val release = 1000f / (RELEASE_MS * inputAudioFormat.sampleRate)
        if (limits.size < frames) limits = FloatArray(frames)
        val start = input.position()
        for (frame in 0 until frames) {
            level += (wanted - level).coerceIn(-step, step)
            var peak = 0
            for (c in 0 until channels) peak = maxOf(peak, abs(input.getShort(start + 2 * (frame * channels + c)).toInt()))
            limits[frame] = if (peak == 0) level else minOf(level, FULL / peak)
        }
        for (frame in frames - 2 downTo 0) limits[frame] = minOf(limits[frame], limits[frame + 1] + step)
        for (frame in 0 until frames) {
            gain = minOf(limits[frame], gain + (limits[frame] - gain) * release)
            for (c in 0 until channels) output.putShort((input.getShort() * gain).roundToInt().toShort())
        }
        output.flip()
    }

    override fun onReset() { limits = FloatArray(0) }

    private companion object {
        const val FULL = 32767f
        /** The time the gain takes to go down by 1. */
        const val RAMP_MS = 5f
        /** About how long it takes to come back after a peak. */
        const val RELEASE_MS = 200f
    }
}
