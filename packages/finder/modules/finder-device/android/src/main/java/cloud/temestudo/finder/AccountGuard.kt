package cloud.temestudo.finder

import org.json.JSONObject

internal const val PIN_MARKS = 15
/** Who has a PIN in this phone's Casa: `false` for an open profile (FinderStore.rememberLocks). */
private const val CASA_LOCKS = 2

/**
 * The PIN of a Casa's profile also guards that person's Conta on this phone (#3198). While the Casa is here, its
 * profiles are what is locked. Once it goes, whatever took it, no PIN can be asked, so the Conta of a person marked
 * here waits for the browser's confirmation again. A new sign-in with no Casa around it takes the marks away.
 */
internal class AccountGuard(private val records: DeviceRecords) {
    private fun inCasa() = records.read(0) != null

    private fun marks(): JSONObject {
        val kept = records.read(PIN_MARKS)?.let(::JSONObject)
        if (kept != null && !inCasa()) return kept
        val marks = kept ?: JSONObject()
        val locks = records.read(CASA_LOCKS)?.let(::JSONObject) ?: return marks
        for (person in locks.keys()) if (locks.opt(person) == false) marks.remove(person) else marks.put(person, true)
        return marks
    }

    /** Before the Casa's records go. Marks that cannot be kept end the sign-in they were for. */
    fun leaveCasa() = synchronized(DownloadStore.lock) {
        runCatching { records.write(PIN_MARKS, marks().toString()) }
            .onFailure { records.write(PERSONAL_SLOT, null) }
        Unit
    }

    fun confirmed() = synchronized(DownloadStore.lock) {
        if (!inCasa()) records.write(PIN_MARKS, "{}")
    }

    /** Whether the Conta of [person] waits for the browser; not knowing whose it is, any mark counts. */
    fun waits(person: String?) = synchronized(DownloadStore.lock) {
        !inCasa() && marks().let { if (person == null) it.length() > 0 else it.has(person) }
    }
}
