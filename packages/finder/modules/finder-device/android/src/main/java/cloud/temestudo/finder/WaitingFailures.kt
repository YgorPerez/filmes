package cloud.temestudo.finder

import java.io.IOException
import org.json.JSONArray
import org.json.JSONObject

private const val MOST = 20
private const val MONTH_MS = 30 * 86_400_000L

/**
 * The Relatórios de falha that could not leave (#2935): encrypted, the newest 20, until the server has each one. A
 * row belongs to the login it failed under and goes with it, and is asked about again before it leaves: she may have
 * turned the reports off since. Beside them, who was last on the screen (`who`), since a crash cannot say, and whom
 * the server said no for (`off`), so what fails offline meanwhile is not kept either.
 */
internal class WaitingFailures(private val records: DeviceRecords) {
    private companion object {
        val lock = Any()
        /** One at a time, or two would send the same row. */
        val sending = Any()
    }

    /** Whose login says who was there. */
    enum class Login { HOUSEHOLD, ACCOUNT, GUEST }

    private fun read() = runCatching { records.read(DeviceRecord.WAITING_FAILURES)?.let(::JSONObject) }.getOrNull() ?: JSONObject()

    private fun <T> change(edit: (JSONObject) -> T): T = synchronized(lock) {
        val saved = read()
        val before = saved.toString()
        val result = edit(saved)
        if (saved.toString() != before) records.write(DeviceRecord.WAITING_FAILURES, saved.toString())
        result
    }

    private fun JSONObject.rows() = optJSONArray("rows")?.let { all -> List(all.length()) { all.getJSONObject(it) } }.orEmpty()
    private fun JSONObject.keep(rows: List<JSONObject>) = put("rows", JSONArray(rows))
    private fun JSONObject.people() = getJSONArray("people").everyString()

    /** What tells one login from the next: the Casa's token, and the number this phone's sign-in got. */
    private fun owner(login: Login) = when (login) {
        Login.HOUSEHOLD -> records.read(DeviceRecord.GRANT)?.let { java.security.MessageDigest.getInstance("SHA-256").digest(it.encodeToByteArray()).joinToString("") { b -> "%02x".format(b) } }
        Login.ACCOUNT -> records.read(DeviceRecord.PERSONAL)?.let { JSONObject(it).getString("client") }
        Login.GUEST -> ""
    }

    private fun key(people: List<String>) = people.sorted().joinToString("+")
    private fun JSONObject.isOff(people: List<String>) =
        optJSONObject("off")?.let { off -> off.has(key(people)) || people.any(off::has) } == true

    /** The server, or her switch, said whether the reports of [people] leave; those that waited go when they do not. */
    fun leave(people: List<String>, automatic: Boolean) = change { saved ->
        val off = saved.optJSONObject("off") ?: JSONObject()
        if (automatic) people.plus(key(people)).forEach(off::remove) else off.put(key(people), true)
        saved.put("off", off)
        saved.keep(saved.rows().filterNot { saved.isOff(it.people()) })
    }

    /** Who is on the screen, for a crash to say on the next opening. */
    fun watching(people: List<String>, guest: Boolean) = change { it.put("who", JSONObject().put("people", JSONArray(people)).put("guest", guest)) }

    fun watching(): Pair<List<String>, Boolean> =
        synchronized(lock) { read() }.optJSONObject("who")?.let { it.people() to it.getBoolean("guest") } ?: (emptyList<String>() to false)

    /** Whose login answers for [people]: the Casa's for its profiles, else her own Conta's. */
    fun loginOf(people: List<String>, guest: Boolean) = when {
        guest -> Login.GUEST
        people.isNotEmpty() && owner(Login.HOUSEHOLD) != null -> Login.HOUSEHOLD
        owner(Login.ACCOUNT) != null -> Login.ACCOUNT
        owner(Login.HOUSEHOLD) != null -> Login.HOUSEHOLD
        else -> Login.GUEST
    }

    /** [report], whole, waits; one that says the same only counts. */
    fun keep(login: Login, people: List<String>, report: JSONObject, at: Long = System.currentTimeMillis()) = change { saved ->
        val owner = owner(login) ?: return@change
        if (saved.isOff(people)) return@change
        fun said(row: JSONObject): String {
            val failure = row.getJSONObject("report")
            return listOf(row.get("owner"), row.get("people"), failure.optJSONArray("stack")?.opt(0), failure.optJSONObject("file")?.opt("id"))
                .plus(listOf("operation", "code", "film", "episodeId", "version").map(failure::opt))
                // Of a slow screen, which has no line in the code (#3167).
                .plus(if (failure.has("took")) failure.opt("route") else null).toString()
        }
        val row = JSONObject().put("id", java.util.UUID.randomUUID().toString()).put("login", login.name).put("owner", owner)
            .put("people", JSONArray(people)).put("at", at).put("report", report)
        val rows = saved.rows()
        val same = rows.find { said(it) == said(row) }
        if (same != null) same.put("times", same.optInt("times", 1) + 1)
        saved.keep(if (same != null) rows else (rows + row).takeLast(MOST))
    }

    /** Drops what must never leave: a month old, or of a login that ended. */
    fun prune(): List<JSONObject> = change { saved ->
        val now = System.currentTimeMillis()
        val rows = saved.rows().filter { it.getString("owner") == owner(Login.valueOf(it.getString("login"))) && now - it.getLong("at") < MONTH_MS }
        if (rows.size < saved.rows().size) saved.keep(rows)
        rows
    }

    /** Sends each row, the oldest first, until one has to wait again. [bearer] throws when the login cannot say now. */
    fun flush(reports: FailureReports, bearer: (Login) -> String?) = synchronized(sending) {
        while (true) {
            val row = prune().firstOrNull() ?: return
            val people = row.people()
            val login = Login.valueOf(row.getString("login"))
            try {
                val token = bearer(login)
                if ((login == Login.GUEST || token != null) && reports.leave(token, people)) {
                    val report = JSONObject(row.getJSONObject("report").toString())
                        .put("waited", (System.currentTimeMillis() - row.getLong("at")).coerceAtLeast(0)).put("times", row.opt("times"))
                    if (reports.post(token, people, report) == FailureReports.Answer.LATER) return
                }
            } catch (_: IOException) {
                return
            }
            change { saved -> saved.keep(saved.rows().filter { it.getString("id") != row.getString("id") }) }
        }
    }
}

/** Not `strings`: that would win over the private one of `PlayerDetails`, which takes a missing list. */
internal fun JSONArray.everyString() = List(length()) { getString(it) }
