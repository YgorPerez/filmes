package cloud.temestudo.finder

import androidx.media3.common.PlaybackException

/**
 * Why a file that began to open was left before its picture (#5013). The [code]s and [words] are the ones of
 * `LEFT_FILE_WORDS` (packages/engine/src/failures/words.ts); LeftFileTest.kt holds both together.
 */
internal enum class LeftFile(val code: String, val words: String) {
    NO_ANSWER("no_answer", "o link não respondeu"),
    REFUSED("refused", "o link foi recusado"),
    DATA_STOPPED("data_stopped", "os dados pararam de chegar"),
    UNPLAYABLE("unplayable", "o formato ou o decodificador falhou"),
    NOBODY("nobody", "ninguém compartilhava o torrent"),
    LATE("late", "o tempo acabou"),
    ANOTHER_FILE("another_file", "outro arquivo abriu antes"),
    WRONG_FILE("wrong_file", "não era o filme ou não tinha o idioma"),
    /** She left, or asked for something else. */
    CLOSED("closed", "a busca por ele foi encerrada"),
    UNKNOWN("unknown", "motivo desconhecido");

    companion object {
        const val STEP = "left_file"
        const val LABEL = "Arquivo deixado antes da imagem"
        fun of(code: String?) = entries.find { it.code == code }

        /** What [error] says of a file; [came]: bytes of it had arrived. */
        fun by(error: Throwable, came: Boolean): LeftFile = when (error) {
            is AnotherFileWon -> ANOTHER_FILE
            is RaceCancelled -> CLOSED
            // People have it, and none sent anything.
            is TorrentQuiet -> NO_ANSWER
            is NobodyAnswered, is TorrentUnavailable -> NOBODY
            is AlternativeFailure -> when {
                error.code.startsWith("network_") || error.code in SILENT -> NO_ANSWER
                error.code == "app_error" -> UNKNOWN
                // The debrid only took too long with it (#4669).
                error.code == "file_stalled" -> LATE
                else -> REFUSED
            }
            is FileBeside.Silent -> NO_ANSWER
            is FileTrial.Stuck -> LATE
            // With time left it opens in another way.
            is FileBeside.NoRoom -> LATE
            is SlowTrial.WrongLength -> WRONG_FILE
            is FileTrial.CannotResume -> UNPLAYABLE
            is PlaybackException -> byPlayer(error, came)
            else -> UNKNOWN
        }

        /** The service, or our server, that did not get to answer for the file. */
        private val SILENT = setOf("provider_unavailable", "gateway_error", "unavailable")

        private fun byPlayer(error: PlaybackException, came: Boolean) = when {
            mediaStatus(error) != null -> REFUSED
            error.errorCode == PlaybackException.ERROR_CODE_TIMEOUT -> LATE
            error.errorCode == PlaybackException.ERROR_CODE_IO_INVALID_HTTP_CONTENT_TYPE ||
                error.errorCode == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE -> UNPLAYABLE
            error.errorCode in 2000..2999 -> if (came) DATA_STOPPED else NO_ANSWER
            // What the file holds, its decoder and its sound.
            error.errorCode in 3000..5999 || error.errorCode in 7000..7999 -> UNPLAYABLE
            else -> UNKNOWN
        }
    }
}

/**
 * The languages of a file left for its audio (#5256), as codes: those the play [wanted], none when nobody knew the
 * original; those the listing [advertised]; and the [actual] ones of its tracks, `und` for one that names none.
 */
internal class LeftAudio(wanted: List<String>, advertised: List<String>, actual: List<String>) {
    val wanted = codes(wanted)
    val advertised = codes(advertised)
    val actual = codes(actual)

    override fun toString() = "wanted ${said(wanted)}, advertised ${said(advertised)}, actual ${said(actual)}"

    private companion object {
        const val MOST = 8
        /** A tag comes from the file: only what is a code is told. */
        val CODE = Regex("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}")
        fun codes(tags: List<String>) = tags.map { if (CODE.matches(it)) it else "und" }.distinct().take(MOST)
        fun said(codes: List<String>) = codes.joinToString("+").ifEmpty { "-" }
    }
}

/**
 * The file the player is opening, from its start to its first picture (#5013). What takes it away says why, once, to the
 * [trace] of the play. One that showed its picture says it when it is left (#5442). It decides nothing. Runs on the main thread.
 */
internal class FileStart(private val clock: () -> Long, private val trace: () -> PlaybackTrace) {
    private class Opening(val route: String, val since: Long, var bytes: Long, var cameAt: Long? = null)

    private var opening: Opening? = null
    /** The same file is read again in another way: its time goes on. */
    private var again = false

    /** The file whose picture is on, and since when. */
    private var showing: Opening? = null
    private var reason: String? = null

    /** A file by [route] opens; [bytes] is what the player had read of any file until now. */
    fun begin(route: String, bytes: Long) {
        val before = opening?.takeIf { again }
        again = false
        if (before != null) before.bytes = bytes
        else opening = Opening(route, clock(), bytes)
    }

    /** Looked at with the player: how much it [bytes] read by now. */
    fun look(bytes: Long) {
        val now = opening ?: return
        if (bytes > now.bytes) now.cameAt = clock()
        now.bytes = bytes
    }

    /** Its tracks were read, from the network or from what the device kept. */
    fun came() {
        opening?.let { if (it.cameAt == null) it.cameAt = clock() }
    }

    /** Its picture came. */
    fun shown() {
        opening?.let { showing = Opening(it.route, clock(), 0) }
        opening = null
    }

    /** Why the file in play is about to be left (#5442): the one who leaves it says so, right before. */
    fun because(why: String) {
        reason = why
    }

    /** The relay failed, and the same file goes on by its link. */
    fun readAgain() {
        again = opening != null
    }

    /** The player's own time ran out, and what had come by then says why. */
    fun stalled(origin: String? = null) {
        val at = opening?.cameAt
        leave(when {
            at == null -> LeftFile.NO_ANSWER
            clock() - at >= StallWatch.TROUBLE_MS -> LeftFile.DATA_STOPPED
            else -> LeftFile.LATE
        }, origin)
    }

    fun failed(error: PlaybackException) =
        leave(LeftFile.by(error, came = opening?.cameAt != null), mediaCode(error), mediaStatus(error))

    fun leave(why: LeftFile, origin: String? = null, status: Int? = null, audio: LeftAudio? = null) {
        val left = opening ?: return
        opening = null
        again = false
        trace().left(why, left.route, clock() - left.since, origin, status, audio = audio)
    }

    /** The player lets go of its file, whoever asked: nobody said why before. */
    fun released() {
        if (!again) leave(LeftFile.CLOSED)
        // No change goes by in silence: one nobody named says that.
        showing?.let { trace().changed(reason ?: "unnamed", it.route, clock() - it.since) }
        showing = null
        reason = null
    }
}
