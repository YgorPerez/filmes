package cloud.temestudo.finder

import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.Semaphore
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/** How many pages read at once: one that asks for a lot does not open as many requests to the site. */
private const val PAGES = 4

/**
 * What of the screens' calls waits for what (#3479). A call whose kind is not known is a change: it waits for all that
 * came before, and all that comes after waits for it, as every call did when they shared one queue.
 *
 * - [changes] run one at a time, in the order they came: what she does, and what decides who may read (a PIN, her
 *   Conta, the Casa's list, leaving it).
 * - [pages] are read beside each other. One asked for after a change waits for it, so it goes out with the access that
 *   change left; and a change waits for the ones asked for before it, so none comes back under another's access.
 * - [shelves] and [sessions] are recommendations, which may take tens of seconds: no other call waits for them, nor
 *   they for any. The shelves are read beside each other. A Sessão is also opened by its call, so those keep their order.
 * - [behind] is the title behind a face of "Quem vai assistir?" (#3971): the same wait as the shelves, and neither a
 *   PIN nor the shelves of who is chosen may wait for it.
 * - [kept] is what this device has or draws by itself, which no access decides: it never waits for the network.
 */
internal class DeviceCalls {
    // Hands each call over in the order they came. A page takes one of the places, and a change all of them.
    private val line = ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, LinkedBlockingQueue())
    private val places = Semaphore(PAGES)
    // As the app closes, a page the line still hands over is dropped.
    private val readers = ThreadPoolExecutor(PAGES, PAGES, 30, TimeUnit.SECONDS, LinkedBlockingQueue(), ThreadPoolExecutor.DiscardPolicy())
        .apply { allowCoreThreadTimeOut(true) }
    private val device = Executors.newSingleThreadExecutor()
    private val recommending = Executors.newFixedThreadPool(2)
    private val backdrops = Executors.newSingleThreadExecutor()
    private val opening = Executors.newSingleThreadExecutor()

    val changes = Executor { change ->
        line.execute {
            if (take(PAGES)) try { change.run() } finally { places.release(PAGES) }
        }
    }
    val pages = Executor { page ->
        line.execute {
            if (take(1)) readers.execute { try { page.run() } finally { places.release() } }
        }
    }
    val shelves: Executor = recommending
    val behind: Executor = backdrops
    val sessions: Executor = opening
    val kept: Executor = device

    /** False when the app closes meanwhile. */
    private fun take(count: Int) = try {
        places.acquire(count)
        true
    } catch (_: InterruptedException) {
        false
    }

    val isShutdown get() = line.isShutdown

    /** Whether no change nor page runs or waits. */
    fun idle() = line.activeCount == 0 && line.queue.isEmpty() && places.availablePermits() == PAGES

    fun shutdownNow() = listOf(line, readers, device, recommending, backdrops, opening).forEach { it.shutdownNow() }

    /** Where the call [action] of the screens runs. The pages are those of `app-reads.ts`, but for the Casa's list
     * (`perfis`) and its administration, which change who may read. */
    fun of(action: String, body: JSONObject?): Executor {
        fun has(name: String) = body?.has(name) == true
        val op = body?.optString("op")
        return when (action) {
            "prateleiras" -> shelves
            "perfil-fundo" -> behind
            "sessao" -> sessions
            // The filters she left in Explorar, among others: its writes too, so a read finds the last one.
            "catalogo-local", "download-space", "site-qr", "qr" -> kept
            "download-options", "qualidade" -> if (body == null) kept else changes
            "cache" -> if (has("limit") || has("clear")) changes else kept
            "titulo", "episodios", "explorar", "para-ver", "buscar", "estatisticas", "perfil", "lista", "sessoes", "sessao-ler" -> pages
            "diario" -> if (has("entry")) changes else pages
            "gosto" -> if (has("action") || has("favorites")) changes else pages
            // `pessoal`: what is hers, by the Casa (#3680).
            "amigos", "pessoal" -> if (op == "ler") pages else changes
            // `estado` and `leitor` are kept here, but a sign-in or a sign-out before them decides what they say. Her
            // edits (`edicoes`) are read to be written again.
            "conta" -> if (op == "ler" || op == "estado" || op == "leitor") pages else changes
            "notas-pendentes" -> if (has("id") || has("mine")) changes else pages
            else -> changes
        }
    }
}
