package cloud.temestudo.finder

import android.os.Handler
import android.os.Looper
import java.util.concurrent.Executor

/**
 * "Relatar problema" on a phone's remote (#3766): what the TV's own sheet ([ReportSheet]) shows and sends, as it was
 * when she opened the page, with no text and no picture. The film goes on. [takesWords] and [send], which gives back the
 * answer's status, ask the server off the main thread. What fails there goes to [lost], only its kind and status.
 */
internal class RemoteReport(
    private val problem: Problem,
    private val worker: Executor,
    private val takesWords: (Problem) -> Boolean,
    private val send: (Problem) -> Int,
    private val lost: (kind: String, status: Int?) -> Unit,
    /** The page says something else now. */
    private val changed: () -> Unit
) {
    private enum class Step { ASKING, READY, SENDING, SENT }

    private val main = Handler(Looper.getMainLooper())
    private var step = Step.ASKING
    /** Who it goes as or, once it did not go, why. */
    private var note: String? = null

    init {
        // Without an answer it goes with no name, as from the sheet.
        answer({ runCatching { takesWords(problem) }.onFailure { lost(it.kind(), null) }.getOrDefault(false) }) { hers ->
            note = if (hers) ReportWords.HERS else ReportWords.NAMELESS
            step = Step.READY
        }
    }

    private fun <T> answer(work: () -> T, then: (T) -> Unit) = worker.execute {
        val result = work()
        main.post {
            then(result)
            changed()
        }
    }

    private fun go() {
        if (step != Step.READY) return
        step = Step.SENDING
        answer({ runCatching { send(problem) }.onFailure { lost(it.kind(), null) }.getOrDefault(0) }) { status ->
            if (status != 204 && status != 0) lost("refused", status)
            step = if (status == 204) Step.SENT else Step.READY
            note = ReportWords.refused(status)
        }
    }

    fun sections(): List<PanelSection> {
        val label = PlayerOptions.label("report")
        if (step == Step.SENT) return listOf(PanelSection("report", label, note = ReportWords.SENT))
        fun facts(all: List<Pair<String, String>>) = all.map { (name, value) -> PanelFact(value, name) }
        val report = problem.report
        val more = report.optJSONObject("file")?.let { facts(fileFacts(it)) }.orEmpty() +
            report.optJSONArray("steps").let { steps -> List(steps?.length() ?: 0) { PanelFact(stepLine(steps!!.getJSONObject(it))) } }
        return listOf(
            PanelSection("report", label, note = ReportWords.LEAD),
            PanelSection("goes", ReportWords.GOES, facts = facts(whatGoes(report, problem.title)), choices = if (more.isEmpty()) emptyList() else
                listOf(PanelChoice(ReportWords.MORE, false, page = PanelPage(ReportWords.MORE, ReportWords.MORE) {
                    listOf(PanelSection("more", ReportWords.MORE, facts = more))
                }, checks = false) {})),
            PanelSection("send", "", note = note, choices = listOf(
                PanelChoice(if (step == Step.SENDING) ReportWords.SENDING else ReportWords.SEND, false, enabled = step == Step.READY, checks = false) { go() })))
    }
}

/** The words of the sheet of "Relatar problema", which the site has too (report-problem.tsx). */
internal object ReportWords {
    const val LEAD = "Mande o que está acontecendo agora, para a gente repetir e consertar."
    const val GOES = "O que vai junto"
    const val MORE = "Arquivo e últimos passos"
    const val HERS = "Vai com a sua Conta, se você entrou com uma. Só a administração lê, e some em 30 dias."
    const val NAMELESS = "Vai sem nome. Só a administração lê, e some em 30 dias."
    const val SEND = "Enviar"
    const val SENDING = "Enviando…"
    const val SENT = "Problema enviado. Obrigado!"
    fun refused(status: Int) = if (status == 429) "Você já mandou vários agora há pouco. Tente de novo mais tarde."
        else "Não deu para enviar. Confira a conexão e tente de novo."
}
