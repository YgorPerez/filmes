package cloud.temestudo.finder

import android.media.MediaCodecList
import android.util.Log
import androidx.media3.common.MimeTypes
import androidx.media3.decoder.ffmpeg.FfmpegLibrary
import org.json.JSONArray
import org.json.JSONObject

// What the device tells the resolver so it ranks by what plays here and keeps playing (#2588, the
// web's #2575): the codecs Media3 decodes and what the torrent engine saw of each file.

private val VIDEO = listOf("H.264" to MimeTypes.VIDEO_H264, "HEVC" to MimeTypes.VIDEO_H265, "AV1" to MimeTypes.VIDEO_AV1)
/** Besides [VIDEO], what a file may need more than 8 bits for: a Dolby Vision decoder reads the ones with no other layer. */
private val DEEP = VIDEO + ("DV" to MimeTypes.VIDEO_DOLBY_VISION)
private val AUDIO = listOf(
    "AC-3" to MimeTypes.AUDIO_AC3, "E-AC-3" to MimeTypes.AUDIO_E_AC3,
    "DTS" to MimeTypes.AUDIO_DTS, "TrueHD" to MimeTypes.AUDIO_TRUEHD,
)

/**
 * `capabilities` in the release's names (`frontend/server/addons/release.ts`): the video codecs and
 * the audio codecs besides AAC and Opus that [decodes] says a decoder reads, and those of video that it reads in
 * [tenBits] (#5014), left out when that cannot be told: none would send for last files that play here. Media3 opens every
 * container itself and converts no audio, so nothing else is said. No video decoder found says
 * nothing of video, which the resolver reads as any.
 */
internal fun deviceCapabilities(decodes: (String) -> Boolean, tenBits: (String) -> Boolean): JSONObject {
    val video = VIDEO.filter { decodes(it.second) }.map { it.first }
    val audio = AUDIO.filter { decodes(it.second) }.map { it.first }
    return JSONObject().apply {
        if (video.isNotEmpty()) {
            put("video", JSONArray(video))
            runCatching { DEEP.filter { tenBits(it.second) }.map { it.first } }
                .onSuccess { put("tenBits", JSONArray(it)) }
                .onFailure { Log.w("Finder", "decoders of 10 bits: ${it.javaClass.simpleName}") }
        }
        put("audio", JSONArray(audio))
    }
}

/** What this device decodes: a platform decoder, or the FFmpeg audio decoder the player falls back to. */
internal fun mediaCapabilities(): JSONObject {
    val platform = runCatching {
        MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.filter { !it.isEncoder }
            .flatMap { it.supportedTypes.map(String::lowercase) }.toSet()
    }.getOrDefault(emptySet())
    return deviceCapabilities({ mime ->
        mime in platform || (MimeTypes.isAudio(mime) && runCatching { FfmpegLibrary.supportsFormat(mime) }.getOrDefault(false))
        // A link's own headers go with it, and a list of pieces plays (#3602).
    }, ::decodesTenBits).put("linkHeaders", true).put("skipUnplayable", true)
}

/** A file of a torrent: its size and the useful bytes of it that came. */
internal data class TorrentFile(val length: Long, val received: Long)

/** Peers the engine held and the bytes a second it received from them. */
internal data class TorrentObservation(val peers: Int, val throughput: Long, /** Pieces that came corrupt. */ val bad: Int = 0,
                                       /** How many peers the engine knows, connected or not. */ val known: Int = 0, /** All the bytes the torrent received. */ val downloaded: Long = 0,
                                       /** How many of the peers sent lately. */ val sending: Int = 0, val files: List<TorrentFile> = emptyList()) {
    companion object {
        /** A torrent no peer answered for. */
        val NO_PEERS = TorrentObservation(0, 0)

        /** The engine's `stats.json`, as `{ peers, downloadSpeed }`; null when it says neither. */
        fun of(stats: JSONObject): TorrentObservation? {
            if (!stats.has("peers") && !stats.has("downloadSpeed")) return null
            return TorrentObservation(stats.optInt("peers").coerceAtLeast(0), stats.optDouble("downloadSpeed", 0.0).toLong().coerceAtLeast(0),
                stats.optInt("badPieces"), stats.optInt("swarmSize"), stats.optLong("downloaded"),
                stats.optInt("sending"),
                stats.optJSONArray("files")?.let { files -> List(files.length()) { i ->
                    val file = files.optJSONObject(i)
                    TorrentFile(file?.optLong("length") ?: 0, file?.optLong("received") ?: 0)
                } }.orEmpty())
        }
    }
}

/**
 * What this play saw of each torrent file it played or tried, by playback file id (`observed`): the
 * resolver ranks a file without peers, or too slow for its height, behind one that has them. Written
 * from the engine's threads, read on the main one. The resolver reads at most 50.
 */
internal class Observations {
    private val seen = LinkedHashMap<String, TorrentObservation>()

    fun record(file: String, observation: TorrentObservation) = synchronized(this) {
        if (!file.matches(FILE_ID)) return@synchronized
        seen.remove(file)
        seen[file] = observation
        while (seen.size > LIMIT) seen.remove(seen.keys.first())
    }

    fun clear() = synchronized(this) { seen.clear() }

    /** `observed` for the resolver, or null with nothing seen. */
    fun json(): JSONObject? = synchronized(this) {
        if (seen.isEmpty()) return@synchronized null
        JSONObject().apply {
            seen.forEach { (file, o) -> put(file, JSONObject().put("peers", o.peers).put("throughput", o.throughput)) }
        }
    }

    private companion object {
        const val LIMIT = 50
        val FILE_ID = Regex("[a-f0-9]{64}")
    }
}
