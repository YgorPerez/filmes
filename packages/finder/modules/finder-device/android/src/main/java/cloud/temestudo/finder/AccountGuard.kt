package cloud.temestudo.finder

import org.json.JSONObject

private const val OPENS = "opens"

/**
 * The one rule for when a Conta signed in on this phone may open (#3198). Everything that uses its tokens takes them
 * from [open]. It opens when:
 *
 * 1. the phone is in a Casa whose profile of that person asks a PIN: the Casa guards it; or
 * 2. its record says so (`opens`), which the browser's confirmation writes, and which the phone takes away when it
 *    loses a profile of that person that had a PIN: the Casa left, ended or disconnected, or the person left it.
 *
 * A record that does not say is of an older version: it opens in the Casa it is in, and waits for the browser with no
 * Casa, unless the Casa it left had that person with no PIN. Not knowing whose the Conta is, any PIN of the Casa counts
 * as that person's. A PIN this phone has not read opens nothing. To approve a change to her own profile, being open is
 * not enough: see [FinderRequests.approveSelf]. The screens then add who is using
 * the phone (`signedInState`): in a Casa, only that person's own profile; with none, whoever has the phone.
 */
internal class AccountGuard(private val records: DeviceRecords) {
    private fun saved() = records.read(DeviceRecord.PERSONAL)?.let(::JSONObject)
    private fun inCasa() = records.read(DeviceRecord.GRANT) != null
    /** The Casa's records (FinderStore) the rule reads: each profile's PIN (`false` when open) and its people. */
    private fun casa(record: DeviceRecord) = records.read(record)?.let(::JSONObject)
    private fun JSONObject.person() = optString("person").ifEmpty { null }

    fun open(): JSONObject? = synchronized(DownloadStore.lock) {
        saved()?.takeIf { it.optBoolean(OPENS, inCasa()) || casaAsks(it.person()) }
    }

    /** Which sign-in is here, open or not: each one has its own number. */
    fun client(): String? = saved()?.optString("client")

    private fun casaAsks(person: String?) = person != null && inCasa() && pin(person) == true

    /** Whether the profile of [person] in this Casa asks a PIN; null when this phone has not read it. */
    private fun pin(person: String): Boolean? {
        val lock = casa(DeviceRecord.LOCKS)?.takeIf { casa(DeviceRecord.MEMBERS)?.has(person) == true && !it.isNull(person) }
        return lock?.let { it.get(person) != false }
    }

    /** The browser confirmed: this Conta, in place of any other. */
    fun confirmed(tokens: JSONObject) = synchronized(DownloadStore.lock) {
        records.write(DeviceRecord.PERSONAL, tokens.put(OPENS, true).toString())
    }

    /** Changes the record of the sign-in [client] and nothing of another, nor whether it opens. */
    fun update(client: String, change: JSONObject.() -> Unit) = synchronized(DownloadStore.lock) {
        val tokens = saved()?.takeIf { it.optString("client") == client } ?: return
        records.write(DeviceRecord.PERSONAL, tokens.apply(change).toString())
    }

    /** Before the Casa's records go. */
    fun leaveCasa() = lose(null)

    /** Before [people] replaces the Casa's list. */
    fun changePeople(people: JSONObject) = synchronized(DownloadStore.lock) {
        val gone = casa(DeviceRecord.MEMBERS)?.keys()?.asSequence()?.filterNot(people::has)?.toSet().orEmpty()
        if (gone.isNotEmpty()) lose(gone)
    }

    /** With no Casa, a record that does not say waits. A new Casa must not make it one of its own. */
    fun joinCasa() = synchronized(DownloadStore.lock) {
        saved()?.takeUnless { it.has(OPENS) }?.let { records.write(DeviceRecord.PERSONAL, it.put(OPENS, false).toString()) }
        Unit
    }

    /** What cannot be read or kept here ends the sign-in: it must not open by accident. */
    private fun lose(people: Set<String>?): Unit = synchronized(DownloadStore.lock) {
        runCatching {
            val tokens = saved() ?: return
            val person = tokens.person()
            // Only a PIN this phone has read: one made since the Casa's last list is not known here.
            val asked = casa(DeviceRecord.LOCKS)?.let { locks ->
                locks.keys().asSequence().any {
                    locks.opt(it) != false && (people == null || it in people) && (person == null || it == person)
                }
            } ?: false
            if (asked) tokens.put(OPENS, false)
            else if (people == null && !tokens.has(OPENS)) tokens.put(OPENS, person != null && pin(person) == false)
            records.write(DeviceRecord.PERSONAL, tokens.toString())
        }.onFailure { records.write(DeviceRecord.PERSONAL, null) }
        Unit
    }
}
