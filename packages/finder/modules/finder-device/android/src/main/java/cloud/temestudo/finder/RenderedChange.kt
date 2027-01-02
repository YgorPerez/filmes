package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.common.Player

/** A decoded window belongs to one seek and track selection. Recheck the output at presentation. */
internal class RenderedChange(private val place: PreviewPlace, film: PreviewEvidence?, candidate: PreviewEvidence?) {
    private val frame = place.copy(atMs = film?.samples?.firstOrNull { it.ms >= place.atMs }?.ms ?: place.atMs)
    private val verdict = CandidatePace().preview(frame)(frame, film, candidate)

    fun present(now: PreviewPair, ceiling: Int, output: Presentation, filmMs: Long, candidateMs: Long) =
        check(now.place, now.film.height, now.candidate.height, ceiling,
            output.attached && output.rendered && !output.lowMemory && !output.waiting &&
            output.heldMs >= CANDIDATE_HELD_MS && now.candidate.duration - candidateMs >= CANDIDATE_HELD_MS &&
            now.film.duration == now.candidate.duration && now.film.height == output.from && now.candidate.height == output.to &&
            candidateMs == place.atMs && filmMs in (candidateMs - 16)..(candidateMs + 16))

    fun check(now: PreviewPlace, from: Int, to: Int, ceiling: Int, ready: Boolean): String = when {
        !ready -> "renderer"
        now.network !in listOf("wifi", "wired") -> "network"
        now != place -> "stale"
        from <= 0 || to <= 0 || to > ceiling -> "output"
        else -> verdict
    }
}

internal data class Presentation(
    val attached: Boolean, val rendered: Boolean, val lowMemory: Boolean, val waiting: Boolean,
    val heldMs: Long, val from: Int?, val to: Int?,
)

internal data class PreviewTracks(
    val key: String, val original: String, val video: String, val audio: String, val captions: PreviewCaptions?,
    val height: Int, val duration: Long,
)

/** Only embedded text whose actual packet and end time are known can cross a file boundary. */
internal fun Player.previewTracks(key: String?, file: PlayerFile?, originals: List<String>, at: Long): PreviewTracks? {
    if (key == null || duration <= at || playerError != null || playbackState != Player.STATE_READY) return null
    fun selected(type: Int) = currentTracks.available(type).singleOrNull { it.group.isTrackSelected(it.index) }?.format
    val video = selected(C.TRACK_TYPE_VIDEO) ?: return null
    val audio = selected(C.TRACK_TYPE_AUDIO) ?: return null
    val original = language(audio.language ?: return null)
    if (!namesLanguage(original) || originals.none { language(it) == original } || audio.audioRole != null ||
        audio.roleFlags and C.ROLE_FLAG_DUB != 0 || video.width <= 0 || video.height <= 0) return null
    val captions = if (!currentTracks.isTypeSelected(C.TRACK_TYPE_TEXT)) null else {
        val text = selected(C.TRACK_TYPE_TEXT) ?: return null
        val lines = file?.styled?.tracks?.get(text.id ?: return null)?.lines ?: return null
        PreviewCaptions(text.language ?: return null, lines.filter { at in it.start until it.start + it.duration }
            .map { PreviewCue(it.start, it.start + it.duration, it.text) })
    }
    return PreviewTracks(key, original, video.sampleMimeType ?: return null, audio.sampleMimeType ?: return null,
        captions, pictureQuality(video.width, video.height), duration)
}

internal data class PreviewPair(val film: PreviewTracks, val candidate: PreviewTracks, val place: PreviewPlace)
