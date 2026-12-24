package cloud.temestudo.finder

import android.util.Base64
import java.io.IOException
import java.security.MessageDigest
import java.security.SecureRandom
import okhttp3.FormBody
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

/** The DeviceRecords slot of the Entrada pessoal; the Casa's records use 0 to 5. */
internal const val EDIT_SLOT = 8
internal const val PERSONAL_SLOT = 6
/** The sign-in that waits for the browser (#3198): its proof key and state. */
private const val RETURN_SLOT = 14
private const val RETURN_MS = 10 * 60_000L
/** Where the site sends the browser back to the app (`app-links.ts`). */
internal const val RETURN_URL = "$ORIGIN/oauth/app"
private const val DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"
private val PERSONAL_READS = setOf(
    "progresso", "perfil", "historico", "listas", "lista", "lista-filmes", "feed", "bloco", "resenhas", "estatisticas",
    "seguidores", "seguindo", "pessoas", "convite", "favoritos-titulos", "reacoes", "sessoes", "sessao",
)

/** What she does from Você, Amigos and Listas (#2155), and in a Sessão (#2172): her Voto, Hoje é este and Pedir
 * filme; each a JSON POST. */
private val PERSONAL_ACTS = setOf(
    "editar", "importar", "marcar", "autorizar-perfil", "seguir", "convite-criar", "convite-cancelar", "curtir", "comentar", "comentario-apagar", "lista-criar", "lista-salvar", "lista-excluir",
    "aparencia", "lista-copiar", "denunciar", "bloquear", "diario", "favoritos", "sessao-votar", "sessao-contar", "sessao-editar", "sessao-hoje", "sessao-pedir",
)

/** The query a read may carry: a page's cursor, a Perfil's handle, a Lista's id, the Estatísticas' year, her Perfil
 * as a follower sees it, a follow list's page, a people search's text, the item of its Curtidas, the revision of a
 * Sessão she already shows (#2172) and that this Finder draws the Feed's blocks (#2960). */
private val PERSONAL_QUERY = setOf("antes", "de", "id", "ano", "p", "casa", "retrospectiva", "como", "pag", "q", "alvo", "revisao", "blocos")

/** The site's pages the phone opens signed in (#2173, `site-pages.ts`): only these. */
internal val SITE_PATHS = setOf("/estatisticas", "/meu-gosto", "/voce?abrir=retrospectiva", "/meu-gosto/importar", "/meu-gosto/levar", "/casas", "/meu-gosto/dados")

/**
 * The Entrada pessoal of a phone (#2102): the person signs in with her own Conta in the system browser, with the
 * `finder` scope only: one confirmation that comes back by a verified link (#3198), or, when that fails, the site's
 * OAuth device flow, with a code to check by hand. The tokens live only in the encrypted DeviceRecords and
 * never cross the bridge; JS gets the user code and the page to open, then the reads' JSON. A TV never signs in so
 * (DeviceModule refuses it): it stays paired with a Casa.
 */
internal class PersonalAccount(
    private val client: OkHttpClient,
    private val records: DeviceRecords,
    private val importFile: ImportFile = ImportFile(),
    private val now: () -> Long = System::currentTimeMillis,
) {
    private val guard = AccountGuard(records)

    // Only a live self-profile read unlocks personal edits for this launch.
    private var reader: String? = null

    fun reader() = reader?.takeIf { signedIn() }

    fun edits(input: JSONObject): JSONObject {
        val person = requireNotNull(reader())
        require(person == input.getString("person"))
        val all = records.read(EDIT_SLOT)?.let(::JSONObject) ?: JSONObject()
        input.optJSONArray("rows")?.let { rows ->
            if (rows.length() == 0) all.remove(person) else all.put(person, rows)
            records.write(EDIT_SLOT, if (all.length() == 0) null else all.toString())
        }
        return JSONObject().put("rows", all.optJSONArray(person) ?: JSONArray())
            .put("id", java.util.UUID.randomUUID().toString())
    }

    // The device code waits in memory only: a restart asks for a new code.
    private var pending: Pair<String, String>? = null

    private fun saved() = records.read(PERSONAL_SLOT)?.let(::JSONObject)

    /** The tokens to use now: none while the PIN of a Casa this phone left still counts (AccountGuard). */
    private fun usable() = saved()?.takeUnless { guard.waits(it.optString("person").ifEmpty { null }) }

    fun signedIn() = usable() != null

    private var confirmation: PersonalAccount? = null
    private var approval: String? = null
    private var deadline = 0L

    fun clearZip() {
        confirmation = null
        val token = approval ?: return
        approval = null
        try {
            send("/oauth/revoke", form("token" to token))
        } catch (_: IOException) {
            // The server also limits ZIP confirmation to five minutes.
        }
    }

    fun startZip(): JSONObject {
        clearZip()
        check(signedIn())
        return PersonalAccount(client, records, now = now).also { confirmation = it }.start()
    }

    fun pollZip(): String {
        val challenge = confirmation ?: return "expired"
        return challenge.exchange { _, tokens ->
            // A separate grant confirms identity without replacing the active session.
            approval = tokens.getString("access_token")
            deadline = now() + 300_000L
            confirmation = null
        }
    }

    fun zip(input: JSONObject, upload: RequestBody?): Pair<Int, String> {
        val proof = approval?.takeIf { now() < deadline } ?: return 403 to ""
        return authorized { access ->
            val request = Request.Builder().url("$ORIGIN/api/pessoal/pacote")
                .header("Authorization", "Bearer $access").header("X-Finder-Confirmation", proof)
                .post(upload ?: input.toString().toRequestBody(JSON)).build()
            client.newCall(request).execute().use { it.code to it.body?.string().orEmpty() }
        }
    }

    /** A new code for the browser: `{code, url}`. */
    fun start(): JSONObject {
        clearZip()
        reader = null
        pending = null
        records.write(RETURN_SLOT, null)
        val clientId = register(JSONObject().put("grant_types", JSONArray().put(DEVICE_GRANT).put("refresh_token")))
        val (status, body) = send("/oauth/device_authorization", form("client_id" to clientId, "scope" to "finder"))
        check(status == 200)
        val answer = JSONObject(body)
        val url = answer.getString("verification_uri_complete")
        require(url.startsWith("$ORIGIN/oauth/device?"))
        pending = clientId to answer.getString("device_code")
        return JSONObject().put("code", answer.getString("user_code")).put("url", url)
    }

    private fun register(metadata: JSONObject): String {
        metadata.put("client_name", "Finder no celular")
        val (status, client) = send("/oauth/register", metadata.toString().toRequestBody(JSON))
        check(status == 201)
        return JSONObject(client).getString("client_id")
    }

    /**
     * "Continuar com a minha Conta" (#3198): the site's page to open in her browser, where she confirms once. The proof
     * key stays here, encrypted, since Android may end the app while she is there; the address has only its SHA-256.
     */
    fun askBrowser(): String {
        clearZip()
        reader = null
        pending = null
        val clientId = register(JSONObject().put("redirect_uris", JSONArray().put(RETURN_URL)))
        val proof = secret()
        val state = secret()
        val waiting = JSONObject().put("client", clientId).put("proof", proof).put("state", state)
            .put("until", now() + RETURN_MS)
        records.write(RETURN_SLOT, waiting.toString())
        return "$ORIGIN/oauth/authorize".toHttpUrl().newBuilder()
            .addQueryParameter("response_type", "code").addQueryParameter("client_id", clientId)
            .addQueryParameter("redirect_uri", RETURN_URL).addQueryParameter("scope", "finder")
            .addQueryParameter("state", state).addQueryParameter("code_challenge_method", "S256")
            .addQueryParameter("code_challenge", base64(MessageDigest.getInstance("SHA-256").digest(proof.toByteArray())))
            .build().toString()
    }

    /** The link the browser brought back: `done` once she is in, `expired` to ask again, and `none` for a link this
     * phone did not ask for, which leaves the one it did ask for waiting. */
    fun comeBack(link: String): String {
        val waiting = records.read(RETURN_SLOT)?.let(::JSONObject) ?: return "none"
        val url = link.takeIf { it.startsWith("$RETURN_URL?") }?.toHttpUrlOrNull() ?: return "none"
        val state = url.queryParameter("state") ?: return "none"
        if (!MessageDigest.isEqual(state.toByteArray(), waiting.getString("state").toByteArray())) return "none"
        records.write(RETURN_SLOT, null)
        val code = url.queryParameter("code")
        if (code == null || waiting.getLong("until") <= now()) return "expired"
        val clientId = waiting.getString("client")
        val (status, body) = send(
            "/oauth/token",
            form(
                "grant_type" to "authorization_code", "code" to code, "client_id" to clientId,
                "redirect_uri" to RETURN_URL, "code_verifier" to waiting.getString("proof"),
            ),
        )
        if (status >= 500) throw IOException("Sign-in unavailable")
        if (status != 200) return "expired"
        enter(clientId, JSONObject(body))
        return "done"
    }

    private fun secret() = base64(ByteArray(32).also(SecureRandom()::nextBytes))

    private fun base64(bytes: ByteArray) =
        Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

    /** `pending` until she confirms in the browser, then `done` once; `expired` or `denied` ask for a new code. */
    fun poll(): String = exchange(::enter)

    private fun exchange(accept: (String, JSONObject) -> Unit): String {
        val (clientId, device) = pending ?: return "expired"
        val (status, body) = send(
            "/oauth/token",
            form("grant_type" to DEVICE_GRANT, "device_code" to device, "client_id" to clientId),
        )
        if (status == 200) {
            accept(clientId, JSONObject(body))
            pending = null
            return "done"
        }
        if (status >= 500) throw IOException("Sign-in unavailable")
        return when (runCatching { JSONObject(body).optString("error") }.getOrDefault("")) {
            "authorization_pending", "slow_down" -> "pending"
            "access_denied" -> "denied".also { pending = null }
            else -> "expired".also { pending = null }
        }
    }

    private fun enter(clientId: String, tokens: JSONObject) {
        save(clientId, tokens)
        guard.confirmed()
    }

    private fun save(clientId: String, tokens: JSONObject, person: String? = null) {
        val record = JSONObject().put("client", clientId)
            .put("access", tokens.getString("access_token"))
            .put("refresh", tokens.getString("refresh_token"))
            .put("expires", now() + tokens.getLong("expires_in") * 1000 - 60_000)
            .put("person", person)
        records.write(PERSONAL_SLOT, record.toString())
    }

    /** One read of her screens, refreshing the access token when it ran out or the server refused it. A refused
     * refresh (revoked, expired, her Conta gone) signs this phone out: 401. */
    fun read(path: String, query: Map<String, String> = emptyMap()): Pair<Int, String> {
        require(path in PERSONAL_READS && PERSONAL_QUERY.containsAll(query.keys))
        val client = saved()?.optString("client")
        return authorized { access -> get(path, query, access) }.also { (status, data) ->
            if (path != "perfil" || query.isNotEmpty() || status != 200) return@also
            reader = JSONObject(data).optJSONObject("profile")?.optString("handle")
            // Kept with the tokens: once the Casa goes, whose they are decides whether a PIN there still counts.
            val tokens = saved()?.takeIf { it.optString("client") == client && it.optString("person") != reader }
            if (tokens != null) records.write(PERSONAL_SLOT, tokens.put("person", reader).toString())
        }
    }

    fun exportCsv(body: JSONObject): Pair<Int, String> {
        if (body.getString("person") != reader()) return 403 to ""
        return authorized { access -> post("exportar", body.toString(), access) }
    }

    /** One action, a JSON POST, with the body of its answer, a refusal's too (its code says why). */
    fun act(path: String, json: String): Pair<Int, String> {
        require(path in PERSONAL_ACTS)
        return authorized { access -> post(path, json, access) }
    }

    /** `call` with a live access token, refreshed when it ran out or the server refused it. */
    private fun authorized(call: (String) -> Pair<Int, String>): Pair<Int, String> {
        var tokens = usable() ?: return 401 to ""
        if (tokens.getLong("expires") <= now()) tokens = refresh(tokens) ?: return 401 to ""
        val first = call(tokens.getString("access"))
        if (first.first != 401) return first
        tokens = refresh(tokens) ?: return 401 to ""
        return call(tokens.getString("access"))
    }

    /** Her live access token, for a Relatório de falha (#2930); null when she is out. */
    fun reporter(): String? {
        val tokens = saved() ?: return null
        return (if (tokens.getLong("expires") <= now()) refresh(tokens) else tokens)?.getString("access")
    }

    /** A one-use link that signs the browser into her Conta on `path` of the site (#2173), or null when she is out,
     * the server refused or it answered a link to anywhere but this site's sign-in. The caller opens it at once. */
    fun siteLink(path: String): String? {
        require(path in SITE_PATHS)
        val (status, body) = authorized { access ->
            post("site", JSONObject().put("path", path).toString(), access)
        }
        if (status != 200) return null
        val url = runCatching { JSONObject(body).getString("url") }.getOrNull() ?: return null
        return url.takeIf { it.startsWith("$ORIGIN/auth/app?chave=") }
    }

    private fun refresh(tokens: JSONObject): JSONObject? {
        val clientId = tokens.getString("client")
        val (status, body) = send(
            "/oauth/token",
            form("grant_type" to "refresh_token", "refresh_token" to tokens.getString("refresh"), "client_id" to clientId),
        )
        if (status >= 500) throw IOException("Sign-in unavailable")
        if (status != 200) {
            records.write(PERSONAL_SLOT, null)
            return null
        }
        save(clientId, JSONObject(body), tokens.optString("person").ifEmpty { null })
        return saved()
    }

    /** Leaves this phone: the record goes first, then the server ends the grant; offline, the record still goes. */
    fun signOut() {
        clearZip()
        // Only the explicit discard operation may erase an undelivered edit.
        reader = null
        pending = null
        records.write(RETURN_SLOT, null)
        val tokens = saved()
        records.write(PERSONAL_SLOT, null)
        // Her reports that wait here go with her (#2935).
        WaitingFailures(records).prune()
        if (tokens != null) try {
            send("/oauth/revoke", form("token" to tokens.getString("refresh"), "client_id" to tokens.getString("client")))
        } catch (_: IOException) {
            // The grant ends on the server when the refresh token expires.
        }
    }

    private fun get(path: String, query: Map<String, String>, access: String): Pair<Int, String> {
        val url = "$ORIGIN/api/pessoal/$path".toHttpUrl().newBuilder()
        query.forEach { (name, value) -> url.addQueryParameter(name, value) }
        val request = Request.Builder().url(url.build()).header("Authorization", "Bearer $access").build()
        return client.newCall(request).execute().use {
            it.code to if (it.isSuccessful) it.body?.string().orEmpty() else ""
        }
    }

    private fun post(path: String, json: String, access: String): Pair<Int, String> {
        val upload = if (path == "importar") importFile.upload(JSONObject(json)) else null
        val request = Request.Builder().url("$ORIGIN/api/pessoal/$path")
            .header("Authorization", "Bearer $access").post(upload ?: json.toRequestBody(JSON)).build()
        val transport = if (path == "importar") client.newBuilder().readTimeout(60, java.util.concurrent.TimeUnit.SECONDS).build() else client
        return transport.newCall(request).execute().use { it.code to it.body?.string().orEmpty() }
    }

    private fun send(path: String, body: RequestBody): Pair<Int, String> {
        val request = Request.Builder().url("$ORIGIN$path").post(body).build()
        return client.newCall(request).execute().use { it.code to it.body?.string().orEmpty() }
    }

    private fun form(vararg fields: Pair<String, String>) =
        FormBody.Builder().apply { fields.forEach { (name, value) -> add(name, value) } }.build()

    private companion object {
        val JSON = "application/json".toMediaType()
    }
}
