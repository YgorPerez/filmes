package cloud.temestudo.finder

/**
 * What a failed play says and offers (#2092, map #2090), as packages/finder/playback-recovery.ts says it on the web:
 * PlaybackRecoveryTest.kt holds both to packages/finder/playback-recovery-golden.json. A file that does not open gives
 * way to the next compatible source up to [AUTOMATIC_SOURCES]; a provider outage or a refused account waits for her.
 */
internal object PlaybackRecovery {
    /** Sources one play tries on its own, the first included, before it asks. */
    const val AUTOMATIC_SOURCES = 3

    val LABELS = linkedMapOf(
        "sources" to "Escolher outra fonte",
        "settings" to "Você › Reprodução",
        "retry" to "Tentar novamente",
        "casa" to "Abrir a Casa",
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
        "preparing" to "preparing",
        "provider_unavailable" to "provider",
        "addon_unavailable" to "provider",
        "provider_denied" to "account",
        "invalid_key" to "account",
        "age_rating" to "rules",
    )

    fun kind(error: String?): String = kinds[error] ?: "unknown"

    private fun noun(episode: Boolean) = if (episode) "episódio" else "filme"
    private fun sources(n: Int) = if (n == 1) "1 fonte" else "$n fontes"

    /** What the screen says when the resolver answered [error] (null when the request itself failed). */
    fun resolver(error: String?, episode: Boolean = false, from: Int = 0, tried: Int = 0, others: Boolean = false): Recovery {
        val kind = kind(error)
        val pick = if (others) listOf("sources", "retry") else listOf("retry")
        return when (kind) {
            "none" -> if (tried > 0) Recovery(
                "file", "Tentamos ${sources(tried)} deste ${noun(episode)} e nenhuma abriu.", pick
            ) else Recovery(
                kind,
                if (from != 0) "Não há outra fonte que combine com o áudio, a qualidade e a reprodução do perfil."
                else "Nenhuma fonte deste ${noun(episode)} combina com o áudio, a qualidade e a reprodução do perfil.",
                if (others) listOf("sources") else listOf("settings", "retry")
            )
            "preparing" -> Recovery(kind, "O Real-Debrid está preparando o arquivo. Tente novamente em instantes.", pick)
            "provider" -> Recovery(
                kind,
                (if (error == "addon_unavailable") "As fontes de torrent não responderam." else "O Real-Debrid não respondeu.") +
                    " Não tentamos de novo sozinhos: tente daqui a alguns minutos.",
                listOf("retry")
            )
            "account" -> Recovery(
                kind,
                if (error == "invalid_key") "A chave do Real-Debrid foi recusada. Atualize a chave na Casa."
                else "O Real-Debrid recusou o acesso da conta ou da rede. Confira a conta na Casa.",
                listOf("casa")
            )
            "rules" -> Recovery(kind, "Este título passa da classificação do perfil infantil.", emptyList())
            else -> Recovery(kind, "Não foi possível buscar a fonte deste ${noun(episode)}.", listOf("retry"))
        }
    }

    /** A file that did not open: the next source is tried on its own while the play tried fewer than [AUTOMATIC_SOURCES]. */
    fun tryNextSource(tried: Int) = tried < AUTOMATIC_SOURCES

    /** What the loading screen says before its step when the play switched sources on its own. */
    fun switchedNote(skipped: Int): String? = when {
        skipped <= 0 -> null
        skipped == 1 -> "Trocamos de fonte: a anterior não abriu"
        else -> "Trocamos de fonte: $skipped fontes não abriram"
    }
}
