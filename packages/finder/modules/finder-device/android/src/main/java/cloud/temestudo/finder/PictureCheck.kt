package cloud.temestudo.finder

import android.media.MediaCodecInfo.CodecProfileLevel
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.mediacodec.MediaCodecUtil

// A file whose picture this device does not decode plays its sound over a black screen, for Media3 plays the tracks it
// can (#3916). It is not played, on any way in: what the file says is asked of the decoders as its tracks are known
// ([noPicture]), and a picture that does not come after that is waited for a few seconds ([PictureWatch]).

/**
 * Whether a decoder reads what [format] holds, when none reads it as large or as fast as it is. A size or a level above
 * what the decoder says may play. More than 8 bits, or another colour layout, does not unless it says so.
 */
internal fun decodes(format: Format): Boolean {
    val decoders = MediaCodecUtil.getDecoderInfosSoftMatch(MediaCodecSelector.DEFAULT, format, false, false)
    if (decoders.any { it.isFormatFunctionallySupported(format) }) return true
    val profile = MediaCodecUtil.getCodecProfileAndLevel(format)?.first ?: return decoders.isNotEmpty()
    val mime = format.sampleMimeType ?: return false
    // The one with a layer that an HEVC or AVC decoder reads has that decoder above.
    if (mime == MimeTypes.VIDEO_DOLBY_VISION) return false
    if (!isDeep(mime, profile)) return decoders.isNotEmpty()
    return decoders.any { decoder -> decoder.profileLevels.any { isDeep(mime, it.profile) && it.profile >= profile } }
}

/** Whether the Dolby Vision record of a file ([said]) is of profile 7, whose first layer is HDR10: seven bits, after two bytes. */
internal fun isTwoLayered(said: ByteArray) = said.size > 2 && said[2].toInt() and 0xFF shr 1 == 7

/** Whether a decoder says it reads both layers of [isTwoLayered]. */
internal fun decodesTwoLayers() = MediaCodecUtil.getDecoderInfos(MimeTypes.VIDEO_DOLBY_VISION, false, false)
    .any { decoder -> decoder.profileLevels.any { it.profile == CodecProfileLevel.DolbyVisionProfileDvheDtb } }

/** A picture of more than 8 bits in each codec, as a file names it. */
private val TEN_BITS = mapOf(MimeTypes.VIDEO_H264 to "avc1.6E0028", MimeTypes.VIDEO_H265 to "hvc1.2.4.L120.B0",
    MimeTypes.VIDEO_AV1 to "av01.0.08M.10", MimeTypes.VIDEO_DOLBY_VISION to "dvhe.05.06")

/**
 * Whether [decodes] takes a picture of more than 8 bits in [mime]: what the server is told, so that it leaves for last
 * the files that would be left here as their tracks are known (#5014).
 */
internal fun decodesTenBits(mime: String) =
    TEN_BITS[mime]?.let { decodes(Format.Builder().setSampleMimeType(mime).setCodecs(it).build()) } == true

/** A profile that not every decoder of [mime] reads. */
private fun isDeep(mime: String, profile: Int) = when (mime) {
    MimeTypes.VIDEO_H264 -> profile == CodecProfileLevel.AVCProfileHigh10 || profile == CodecProfileLevel.AVCProfileHigh422 ||
        profile == CodecProfileLevel.AVCProfileHigh444
    MimeTypes.VIDEO_H265 -> profile != CodecProfileLevel.HEVCProfileMain && profile != CodecProfileLevel.HEVCProfileMainStill
    MimeTypes.VIDEO_AV1 -> profile != CodecProfileLevel.AV1ProfileMain8
    MimeTypes.VIDEO_VP9 -> profile != CodecProfileLevel.VP9Profile0 && profile != CodecProfileLevel.VP9Profile1
    else -> false
}

/** Why a file of these [tracks] would have sound and no picture: it has pictures, and this device decodes none. */
internal fun noPicture(tracks: Tracks): PlaybackException? {
    val pictures = tracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }
    val read = pictures.any { group ->
        (0 until group.length).any { at ->
            when (group.getTrackSupport(at)) {
                C.FORMAT_HANDLED -> true
                C.FORMAT_EXCEEDS_CAPABILITIES -> decodes(group.getTrackFormat(at))
                else -> false
            }
        }
    }
    return if (pictures.isEmpty() || read) null
    else PlaybackException("No decoder for the picture", null, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED)
}

/** Why a file that plays in silence is left: read in another way, it would be as silent. */
internal fun noSound() =
    PlaybackException("No sound", null, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED)

/** [error] is of what the file holds: read in another way, it holds the same. */
internal fun isOfThePicture(error: PlaybackException) = error.errorCode == PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED ||
    error.errorCode == PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES

/**
 * Waits for the first picture of a file that has one, by its tracks or by what the server says of it. Media3 leaves out
 * a track it does not know, and a decoder given more than it says it takes may show nothing. Looked at twice a second.
 */
internal class PictureWatch {
    private var last = 0L
    private var heard = 0L
    private var waited = 0L
    /** It came. */
    var shown = false
    private var drewAt = 0L
    private var judged = 0L
    private var drew = 0
    private var before: Int? = null

    /** With the sound [playing], or the video [held] ahead and standing still: null until it took too long. */
    fun missing(now: Long, playing: Boolean, held: Boolean): PlaybackException? {
        val passed = if (last == 0L) 0 else (now - last).coerceIn(0, MOST_LOOK_MS)
        last = now
        if (shown) return null
        if (playing) heard += passed
        waited = if (held) waited + passed else 0
        return if (heard < SOUND_MS && waited < HELD_MS) null
        else PlaybackException("No picture came", null, PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES)
    }

    /**
     * The picture came and does not follow the sound (#4094): a decoder in software shows the first frame of a file too
     * large for it, and then about one a second. [drawn] is what it put on the screen so far, or null when that is not to
     * be judged now. Null until it went on for too long.
     */
    fun crawling(now: Long, drawn: Int?): PlaybackException? {
        val passed = if (drewAt == 0L) 0 else (now - drewAt).coerceIn(0, MOST_LOOK_MS)
        val more = drawn?.minus(before ?: drawn)
        drewAt = now
        before = drawn
        // Out of sight, paused, or another decoder, that counts from zero.
        if (!shown || more == null || more < 0) return null.also { startOver() }
        judged += passed
        drew += more
        if (judged < CRAWL_MS) return null
        val crawls = drew * 1000L < FEWEST_A_SECOND * judged
        startOver()
        return if (crawls) PlaybackException("The picture does not follow", null, PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES)
        else null
    }

    private fun startOver() {
        judged = 0
        drew = 0
    }

    companion object {
        /** Under this many frames a second it is no film. */
        const val FEWEST_A_SECOND = 5
        private const val CRAWL_MS = 10_000L
        /** Film held ahead that a decoder would have shown something of. */
        const val AHEAD_MS = 4_000L
        private const val SOUND_MS = 5_000L
        /** A slow decoder goes over seconds of film before the place it was sent to. */
        private const val HELD_MS = 15_000L
        /** What a look counts for after the app was held up. */
        private const val MOST_LOOK_MS = 1_000L
    }
}
