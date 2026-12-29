package cloud.temestudo.finder

import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

private val PERSONAL_READS = setOf(
    "progresso", "perfil", "historico", "listas", "lista", "lista-filmes", "feed", "bloco", "resenhas", "estatisticas",
    "seguidores", "seguindo", "pessoas", "convite", "favoritos-titulos", "reacoes", "conversa", "sessoes", "sessao", "para-ver", "servicos",
)

/** What she does from Você, Amigos and Listas (#2155), and in a Sessão (#2172): her Voto, Hoje é este and O que
 * assistir?; each a JSON POST. */
private val PERSONAL_ACTS = setOf(
    "editar", "importar", "marcar", "seguir", "convite-criar", "convite-cancelar", "curtir", "comentar", "comentario-apagar", "comentario-editar", "comentario-ocultar", "lista-criar", "lista-salvar", "lista-excluir",
    "aparencia", "lista-copiar", "denunciar", "bloquear", "diario", "favoritos", "sessao-votar", "sessao-contar", "sessao-editar", "sessao-hoje", "sessao-pedir",
)

/** What takes her own sign-in: never asked in a profile the Casa opened (#3680), and the site refuses it there. Among
 * them what she does with a connected service (#4231). */
private val SIGNED_ACTS = setOf("casa", "autorizar-perfil", "servico")

/** The query a read may carry: a page's cursor, a Perfil's handle, a Lista's id, the Estatísticas' year, her Perfil
 * as a follower sees it, a follow list's page, a people search's text, the item of its Curtidas, the revision of a
 * Sessão she already shows (#2172), that this Finder draws the Feed's blocks (#2960), and the filters, the order and
 * the next page of Para ver (#3684). */
private val PERSONAL_QUERY = setOf("antes", "de", "id", "ano", "p", "casa", "retrospectiva", "como", "pag", "q", "alvo", "mostrar", "revisao", "blocos",
    "situacao", "ordem", "tipo", "sem-tipo", "cursor")

private val JSON = "application/json".toMediaType()

/**
 * The site's `/api/pessoal`, for her own Conta ([PersonalAccount]) and for the profile of someone of the Casa that this
 * phone has open ([FinderRequests.personal]). [Caller] says which: the bearer and, with the Casa's, whose profile it is.
 */
internal class PersonalRoutes(private val client: OkHttpClient, private val importFile: ImportFile) {
    class Caller(val bearer: String, val profile: String? = null)

    fun checkRead(path: String, query: Map<String, String>) =
        require(path in PERSONAL_READS && PERSONAL_QUERY.containsAll(query.keys))

    fun checkAct(path: String, signed: Boolean) = require(path in PERSONAL_ACTS || signed && path in SIGNED_ACTS)

    private fun request(caller: Caller) = Request.Builder().header("Authorization", "Bearer ${caller.bearer}")
        .apply { caller.profile?.let { header("X-Finder-Profile", it) } }

    fun get(path: String, query: Map<String, String>, caller: Caller): Pair<Int, String> {
        val url = "$ORIGIN/api/pessoal/$path".toHttpUrl().newBuilder()
        query.forEach { (name, value) -> url.addQueryParameter(name, value) }
        return client.newCall(request(caller).url(url.build()).build()).execute().use {
            it.code to if (it.isSuccessful) it.body?.string().orEmpty() else ""
        }
    }

    fun post(path: String, json: String, caller: Caller): Pair<Int, String> {
        val upload = if (path == "importar") importFile.upload(JSONObject(json)) else null
        val request = request(caller).url("$ORIGIN/api/pessoal/$path").post(upload ?: json.toRequestBody(JSON)).build()
        val transport = if (path == "importar") client.newBuilder().readTimeout(60, java.util.concurrent.TimeUnit.SECONDS).build() else client
        return transport.newCall(request).execute().use { it.code to it.body?.string().orEmpty() }
    }
}
