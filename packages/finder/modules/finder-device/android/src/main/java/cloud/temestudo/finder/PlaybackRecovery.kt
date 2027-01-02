package cloud.temestudo.finder

import kotlin.math.abs

/**
 * What a failed play says and offers (#2092, map #2090), as packages/finder/playback-recovery.ts says it on the web:
 * PlaybackRecoveryTest.kt holds both to packages/finder/playback-recovery-golden.json. A file that does not open gives
 * way to the next compatible source; a provider outage or a refused account waits for her.
 */
internal object PlaybackRecovery {
    fun attemptNote(n: Int) = "Tentando fonte compatível · tentativa $n"

    /**
     * The files in the wanted language, searched side by side (#2703, #2801):
     * "Procurando em 15 fontes em alemão ao mesmo tempo · 3 descartadas".
     */
    fun languageNote(code: String, tried: Int, total: Int): String {
        val discarded = minOf(tried, total)
        return "Procurando em $total ${if (total == 1) "fonte" else "fontes"} em ${inSentence(code)}" +
            (if (total == 1) "" else " ao mesmo tempo") +
            when (discarded) {
                0 -> ""
                1 -> " · 1 descartada"
                else -> " · $discarded descartadas"
            }
    }

    /** None of them opened: which language plays instead, when the file says it. */
    fun missedNote(code: String, playing: String?) = "Nenhuma fonte abriu em ${inSentence(code)}. " +
        (if (playing.isNullOrBlank()) "Tocando em outro idioma." else "Tocando em ${inSentence(playing)}.")

    /** A language in the middle of a sentence: "alemão". */
    private fun inSentence(code: String) = languageName(code).replaceFirstChar { it.lowercase() }

    /** While another language plays (#2704): what is said of the wanted one, and the button for it. */
    fun offerLabels(offer: LanguageSearch.Offer, code: String): Pair<String?, String?> {
        val name = inSentence(code)
        return when (offer) {
            LanguageSearch.Offer.ASK -> null to "Tentar em $name"
            LanguageSearch.Offer.SEARCHING -> "Procurando em $name" to null
            LanguageSearch.Offer.NONE -> "Nenhuma fonte nova em $name." to null
            LanguageSearch.Offer.READY -> "Encontramos uma fonte em $name." to "Trocar para $name"
        }
    }

    /** The only file is tried again where it stopped ([SamePlace]). */
    const val SAME_PLACE = "A fonte parou. Tentando a mesma fonte no mesmo ponto, por até 2 minutos."

    /** Why the film ended, by what its only file did last. */
    fun lostFilm(code: String, status: Int?) = when {
        code == "media_stalled" -> "A reprodução parou de avançar."
        status != null -> "A fonte respondeu com erro ($status) e não voltou."
        else -> "A conexão com a fonte caiu e não voltou."
    }

    /** The film ended, [why], and what is left plays only by hand (#4331). */
    fun onlyRecordings(why: String) = "$why Só resta gravação de cinema, com imagem e som piores. Ela só toca se você escolher."

    /** The film ended, [why], and only files in other languages are left (#3940). The server's own words say that none opened. */
    fun askLanguage(why: String, episode: Boolean) = "$why Quer assistir em outro idioma, só neste ${noun(episode)}?"

    const val OTHER_LANGUAGE = "Assistir em outro idioma"

    /** How long a resolver request waits before the play says it took too long (`network_timeout`, #2171). */
    const val RESOLVER_TIMEOUT_MS = 60_000L

    val LABELS = linkedMapOf(
        "sources" to "Escolher outra fonte",
        "settings" to "Você › Reprodução",
        "retry" to "Tentar novamente",
        "casa" to "Abrir a Casa",
        "signin" to "Entrar de novo",
        "terms" to "Ver os termos",
    )

    /** Where she stopped could not be read: the play waits, and from the start it saves nothing. */
    object Position {
        const val MESSAGE = "Não deu para carregar onde você parou. O progresso salvo continua guardado."
        const val RETRY = "Tentar de novo"
        const val START = "Começar do início"
        const val FROM_START = "Começando do início. Esta vez não muda o progresso salvo."
    }

    data class Recovery(val kind: String, val message: String, val actions: List<String>)

    private val kinds = mapOf(
        "no_source" to "none",
        "camera_only" to "none",
        "preparing" to "preparing",
        "provider_unavailable" to "provider",
        "addon_unavailable" to "provider",
        "addon_throttled" to "provider",
        "provider_denied" to "account",
        "invalid_key" to "account",
        "file_restricted" to "rules",
        "age_rating" to "rules",
        "unauthorized" to "session",
        "locked" to "profile",
        "playback_off" to "playback",
        "playback_terms" to "playback",
        "busy" to "server",
        "unavailable" to "server",
        "gateway_error" to "server",
        "network_timeout" to "network",
        "network_offline" to "network",
        "network_error" to "network",
        "invalid_request" to "request",
        "forbidden" to "request",
        "not_found" to "request",
        "http_error" to "request",
        "app_error" to "app",
    )

    /** One cause, one sentence and its next step (#2147). */
    private val fixed: Map<String, Pair<String, List<String>>> = mapOf(
        "provider_unavailable" to ("O serviço de debrid não respondeu. Não tentamos de novo sozinhos: tente daqui a alguns minutos." to listOf("retry")),
        "addon_unavailable" to ("As fontes de torrent não responderam. Não tentamos de novo sozinhos: tente daqui a alguns minutos." to listOf("retry")),
        "addon_throttled" to ("As fontes de torrent pediram uma pausa por excesso de pedidos. Tente de novo em um minuto." to listOf("retry")),
        "provider_denied" to ("O serviço de debrid recusou o acesso da conta ou da rede. Confira a conta na Casa." to listOf("casa")),
        "invalid_key" to ("A chave do serviço de debrid foi recusada. Atualize a chave na Casa." to listOf("casa")),
        "file_restricted" to ("O serviço de debrid bloqueou o arquivo. Consulte “Onde assistir” na ficha do título para procurar uma opção autorizada." to emptyList()),
        "age_rating" to ("Este título passa da classificação do perfil infantil." to emptyList()),
        "unauthorized" to ("Este aparelho saiu da sua conta. Entre de novo para assistir." to listOf("signin")),
        "locked" to ("Este perfil está bloqueado. Desbloqueie o perfil e tente novamente." to listOf("retry")),
        "playback_off" to ("A reprodução não está liberada nesta Casa. Peça a quem cuida do Finder para liberar." to emptyList()),
        "playback_terms" to ("Quem assiste precisa aceitar os Termos de reprodução antes. Veja os termos neste aparelho." to listOf("terms")),
        "busy" to ("Muitos pedidos em pouco tempo. Espere alguns segundos e tente novamente." to listOf("retry")),
        "unavailable" to ("O Finder não conseguiu liberar a reprodução agora. Tente de novo em alguns minutos." to listOf("retry")),
        "gateway_error" to ("O serviço do Finder falhou ao buscar a fonte. Espere um minuto e tente novamente." to listOf("retry")),
        "invalid_request" to ("O Finder recusou o pedido. Atualize o app ou a página e tente novamente." to listOf("retry")),
        "forbidden" to ("O Finder não liberou esta reprodução. Atualize o app ou a página e tente novamente." to listOf("retry")),
        "not_found" to ("O Finder não encontrou este título. Atualize o app ou a página e tente novamente." to listOf("retry")),
        "http_error" to ("O Finder respondeu com um erro inesperado. Tente novamente; se continuar, atualize o app ou a página." to listOf("retry")),
        "app_error" to ("O Finder falhou neste aparelho antes da resposta. Tente novamente; se continuar, atualize o app ou a página." to listOf("retry")),
        "network_timeout" to ("O Finder demorou demais para responder. Confira a conexão e tente novamente." to listOf("retry")),
        "network_offline" to ("Sem conexão com a internet. Confira o Wi-Fi ou os dados móveis e tente novamente." to listOf("retry")),
        "network_error" to ("A conexão com o Finder caiu. Tente novamente." to listOf("retry")),
    )

    fun kind(error: String?): String = kinds[error] ?: "unknown"

    private val statusCodes = mapOf(401 to "unauthorized", 403 to "forbidden", 404 to "not_found", 429 to "busy", 451 to "file_restricted")

    /** The code of an answer that carried no error of its own: the one its status stands for, a gateway's page for a 5xx. */
    fun httpFailure(status: Int) = statusCodes[status] ?: if (status >= 500) "gateway_error" else "http_error"

    /**
     * The code of an answer whose body gives no reason: the one [named] in its header, which a gateway leaves, or else
     * its status. Only a provider's or an account's own reason comes that way.
     */
    fun unnamedFailure(status: Int, named: String?) =
        if (status == 502 && named != null && kind(named) in setOf("provider", "account")) named else httpFailure(status)

    private fun noun(episode: Boolean) = if (episode) "episódio" else "título"
    private fun sources(n: Int) = if (n == 1) "1 fonte" else "$n fontes"

    /** What the screen says when the resolver answered [error] (null when nothing named the cause). */
    fun resolver(
        error: String?, episode: Boolean = false, from: Int = 0, tried: Int = 0, others: Boolean = false,
        onlyHers: Boolean = false,
    ): Recovery {
        val kind = kind(error)
        val pick = if (others) listOf("sources", "retry") else listOf("retry")
        fixed[error]?.let { (message, actions) -> return Recovery(kind, message, actions) }
        // Only gravações de cinema are left (#4331): she picks one, or none plays.
        if (error == "camera_only") {
            val left = if (tried > 0) "Tentamos ${sources(tried)} deste ${noun(episode)} e nenhuma abriu. Só resta gravação de cinema"
                else "Só achamos gravação de cinema deste ${noun(episode)}"
            return Recovery(if (tried > 0) "file" else kind, "$left, com imagem e som piores. Ela só toca se você escolher.",
                listOf("sources", "retry"))
        }
        return when {
            kind == "preparing" ->
                Recovery(kind, "O serviço de debrid está preparando o arquivo. Tente novamente em instantes.", pick)
            kind != "none" -> Recovery(kind, "Não foi possível buscar a fonte deste ${noun(episode)}.", listOf("retry"))
            tried > 0 -> Recovery("file", "Tentamos ${sources(tried)} deste ${noun(episode)} e nenhuma abriu.", pick)
            onlyHers -> Recovery(
                kind,
                "Nenhuma fonte deste ${noun(episode)} abriu nos seus idiomas de áudio. Você escolheu “Só estes” em Reprodução.",
                if (others) listOf("sources", "settings") else listOf("settings", "retry"),
            )
            else -> Recovery(
                kind,
                if (from != 0) "Não há outra fonte que combine com o áudio, a qualidade e a reprodução do perfil."
                else "Nenhuma fonte deste ${noun(episode)} combina com o áudio, a qualidade e a reprodução do perfil.",
                if (others) listOf("sources") else listOf("settings", "retry"),
            )
        }
    }

    /** Why the player left a source by itself: it began to open and showed no picture, it played and stopped loading, or it
     * arrived slower than it played (#4999). */
    enum class LeftSource { UNOPENED, STOPPED, SLOW }

    /**
     * The sources the player left by itself since the last one that played (#3721): how many did not open, and
     * whether that one [stopped]. A file refused before the player had it is not one.
     */
    data class SourceChange(val unopened: Int = 0, val stopped: Boolean = false) {
        /** Once the player also left a source that [played] or not. */
        fun leaving(played: Boolean) = if (played) SourceChange(stopped = true) else copy(unopened = unopened + 1)

        /** What the notice after the switch says: of the last source she watched, or of the ones that did not open. */
        val left get() = when {
            stopped -> LeftSource.STOPPED
            unopened > 0 -> LeftSource.UNOPENED
            else -> null
        }

        /** What the loading screen says in the place of its step when the play switched sources on its own. */
        val note: String? get() {
            val others = if (unopened == 1) "outra não abriu" else "outras $unopened não abriram"
            val what = when {
                stopped -> "a anterior parou de carregar" + if (unopened > 0) " e $others" else ""
                unopened <= 0 -> return null
                unopened == 1 -> "a anterior não abriu"
                else -> "$unopened fontes não abriram"
            }
            return "Trocamos de fonte: $what"
        }
    }
}

/**
 * How long the video stood still, from Media3 transitions and twice-a-second samples (#3245, #5570). Many short stops never last what
 * [StallWatch] waits for, which starts again each time the video moves. The wait for a source to begin, or
 * after a jump, is not one.
 */
internal class Stops {
    private var last: Long? = null
    private var position = 0L
    private var stopped = false
    private data class Wait(val start: Long, var end: Long)
    private val recent = ArrayDeque<Wait>()
    /** Of the whole play from this source. */
    var ms = 0L
        private set

    /** A state change closes the previous interval. With no event the transport sample is the only evidence. */
    fun turn(now: Long, at: Long, waiting: Boolean) = look(now, at, waiting, transition = true)

    fun look(now: Long, at: Long, waiting: Boolean, transition: Boolean = false) {
        val since = last
        if (since != null && (now - since > LOOK_MS || at - position !in -StutterWatch.BACK_MS..JUMP_MS)) resetWindow()
        position = at
        val counts = if (transition) stopped else waiting
        stopped = waiting
        if (last == null || since == null) {
            if (!waiting) last = now
            return
        }
        last = now
        while (recent.isNotEmpty() && recent.first().end <= now - WINDOW_MS) recent.removeFirst()
        if (!counts || now <= since) return
        val previous = recent.lastOrNull()
        if (previous != null && previous.end == since) previous.end = now else recent += Wait(since, now)
        ms += now - since
    }

    /** Waits before a seek or intentional pause belong only in the total. */
    fun resetWindow() {
        recent.clear()
        last = null
        stopped = false
    }

    /** Even a stop that ended between two transport samples gets its turn. */
    fun trouble() = recent.lastOrNull()?.let { (last ?: 0) - it.end <= LOOK_MS && lately() >= StallWatch.TROUBLE_MS } == true

    /** Of the last [WINDOW_MS]. */
    fun lately(): Long {
        val cutoff = (last ?: 0) - WINDOW_MS
        return recent.sumOf { it.end - maxOf(it.start, cutoff) }
    }

    companion object {
        const val WINDOW_MS = 30_000L
        /** With another source ready, this much in [WINDOW_MS] is enough to go on with it. */
        const val TOO_MUCH_MS = 8_000L
        /** Moves a play makes for it: past them the network is slow, not the source. */
        const val MOVES = 2
        /** More than the video moves between two looks. */
        private const val JUMP_MS = 2_000L
        private const val LOOK_MS = 1_000L
    }
}

/** The file stopped coming, and not that this device does not read or decode it: Media3's 1000s and 2000s. */
internal fun brokeOnTheWay(error: androidx.media3.common.PlaybackException) = error.errorCode in 1_000..2_999

/**
 * The tries of the only file a film has, at the place where it stopped or broke (#6036): [ROUND_MS] of them, and
 * as much again once the film went on. One that gains less than [ENOUGH_MS] of film in [ALL_MS] of tries ends.
 * The time she has the film paused does not count.
 */
internal class SamePlace {
    var trying = false
        private set
    private var looked = 0L
    private var held = false
    private var round = 0L
    private var all = 0L
    private var tries = emptyList<Long>()
    /** What the film played since it last went on, and since the tries began. */
    private var moved = 0L
    private var gained = 0L
    private var place: Long? = null
    private var now = false

    /** The film went on for long enough to count as well again. */
    val enough get() = gained + moved >= ENOUGH_MS
    val over get() = trying && (round >= ROUND_MS || all >= ALL_MS)

    /** The film stopped [stood] ago, or [broke]: then nothing is on its way, and the first try comes sooner. */
    fun stopped(at: Long, broke: Boolean, stood: Long) {
        if (trying) return
        // Ready is not going on: a file that shows no more film stays in the same round.
        if (moved >= MOVED_MS || tries.isEmpty() && round == 0L) begin(if (broke) listOf(BROKE_MS) + TRIES else TRIES)
        count()
        round += stood
        all += stood
        trying = true
        looked = at
    }

    /** A search found nothing, and its file is opened at once: the time counts from here. */
    fun back(at: Long) {
        begin(TRIES)
        count()
        trying = true
        looked = at
    }

    /** What the film just played goes to the sum, which begins again once it is enough. */
    private fun count() {
        if (enough) {
            gained = 0
            all = 0
        } else gained += moved
        moved = 0
    }

    private fun begin(at: List<Long>) {
        round = 0
        tries = at
    }

    fun goesOn() {
        trying = false
        place = null
    }

    fun look(at: Long, paused: Boolean, position: Long?) {
        val passed = at - looked
        looked = at
        if (trying) {
            if (!paused) {
                round += passed
                all += passed
            }
            // She goes on with the film, or to another place of it: it is asked for there at once.
            val jump = place?.let { from -> position?.minus(from) } ?: 0
            now = now || held && !paused || jump != 0L
            // The other place has its own time. That of all the tries goes on.
            if (abs(jump) >= MOVED_MS) begin(TRIES)
        } else if (place != null && position != null && position - place!! in 0 until JUMP_MS) moved += position - place!!
        held = paused
        place = position
    }

    /** Whether the file is to be opened again. [idle]: its player asks for nothing. */
    fun due(idle: Boolean): Boolean {
        val sooner = now && idle && !held
        now = false
        val passed = tries.count { it <= round }
        tries = tries.drop(passed)
        return passed > 0 || sooner
    }

    companion object {
        const val ROUND_MS = 120_000L
        const val ALL_MS = 600_000L
        const val ENOUGH_MS = 60_000L
        private const val BROKE_MS = 2_000L
        /** Further apart each time, as on the web: opening it again throws away what was on its way. */
        private val TRIES = listOf(15_000L, 45_000L, 105_000L)
        private const val MOVED_MS = 1_000L
        /** Less than a button moves the film. */
        private const val JUMP_MS = 10_000L
    }
}

/** The player samples this with its existing transport clock. */
internal class StallWatch {
    private var since = 0L
    private var position = -1L
    private var buffered = -1L
    /** When she last jumped, held back while the video is paused before it goes on from there. */
    private var jumpAt: Long? = null
    private var landed = true
    private var stoodAt = 0L

    /** The video stands still since a jump, or stopped again soon after it. */
    val afterJump get() = jumpAt?.let { stoodAt - it < JUMP_MS } == true

    /** She went to another place of the video, which the source may not have yet. */
    fun jumped(now: Long) {
        jumpAt = now
        landed = false
        position = -1
    }

    /**
     * [JUMP_MS] from a jump, a source keeps its place: with [others] ready while bytes still [arrived] (#3720),
     * and alone for the full [JUMP_MS] while peers switch pieces (#4051).
     */
    fun spares(now: Long, arrived: Long, others: Boolean = true): Boolean {
        val from = jumpAt ?: return false
        return now - from < JUMP_MS && (!others || now - maxOf(since, arrived) < READY_MS)
    }

    /** She jumped less than [ms] ago. */
    fun justJumped(now: Long, ms: Long) = jumpAt?.let { now - it < ms } == true

    /** How long a video now [at] this place has stood there, whatever arrives meanwhile. */
    fun stood(now: Long, at: Long) = if (at == position) now - stoodAt else 0

    /** How long the video has not moved. */
    fun still(now: Long) = now - since

    /**
     * With [others] ready to take over, it gives up after 8 seconds without the video moving, whatever
     * still trickles in (#2819), unless she just jumped ([spares]) or its torrent [carries] the film (#5863),
     * which a heavy stretch stops too: then after [CARRIED_MS]. With none, bytes that [arrived], by the
     * same clock, buy it time (#2794), and a jump still gets [JUMP_MS] (#4051).
     */
    fun stalled(now: Long, at: Long, end: Long, waiting: Boolean, others: Boolean = false, arrived: Long = 0,
                carries: Boolean = false): Boolean {
        if (!waiting || at != position || end > buffered) since = now
        if (!waiting || at != position) stoodAt = now
        if (!waiting && !landed) {
            if (position >= 0 && at > position) landed = true else jumpAt = now
        }
        position = at
        buffered = end
        val limit = if (!others) STUCK_MS else if (carries) CARRIED_MS else READY_MS
        if (now - since < limit && (others || now - maxOf(since, arrived) < QUIET_MS)) return false
        if (spares(now, arrived, others)) return false
        since = now
        return true
    }

    companion object {
        /** A video that stood this long stopped, and did not only run dry for an instant. */
        const val STOPPED_MS = 1_000L
        /** A source in trouble this long has others looked for beside it. */
        const val TROUBLE_MS = 3_000L
        private const val READY_MS = 8_000L
        /** Of a torrent that carries the film, in one stop or in many short ones. */
        const val CARRIED_MS = 15_000L
        private const val JUMP_MS = 20_000L
        private const val QUIET_MS = 15_000L
        /** The longest wait without the video moving, however much still arrives. */
        private const val STUCK_MS = 40_000L
    }
}
