package cloud.temestudo.finder

import android.content.Context

/**
 * The subtitles she put back in the time they came with (#5828), as `undone-subtitles.ts` keeps them on the site: opened
 * again within [KEPT_MS], that subtitle of that file stays in it, until she asks for it to be put in time. On the disk it
 * is only the file's id, the subtitle's and when, the [KEPT] newest, and leaving the Casa deletes it.
 */
internal class UndoneSubtitles(context: Context, private val now: () -> Long = System::currentTimeMillis) {
    private val saved = context.getSharedPreferences("undone_subtitles", Context.MODE_PRIVATE)
    private fun entries() = saved.getString(ENTRIES, null)?.lines().orEmpty()
        .filter { line -> line.substringAfterLast(' ').toLongOrNull()?.let { now() - it < KEPT_MS } == true }

    /** Those of one file, by [TitlePlayback]'s keys. */
    inner class Of(private val file: String) {
        fun all(): Set<String> = entries().filter { it.startsWith("$file ") }.map { it.split(' ')[1] }.toSet()

        fun keep(subtitle: String, undone: Boolean) {
            val mine = "$file $subtitle "
            // The newest last: the oldest leave first.
            val left = entries().filterNot { it.startsWith(mine) } + listOfNotNull((mine + now()).takeIf { undone })
            saved.edit().putString(ENTRIES, left.takeLast(KEPT).joinToString("\n")).apply()
        }
    }

    /** None for a file with no id. */
    fun of(file: String): Of? = file.takeIf { it.isNotBlank() }?.let(::Of)

    fun forget() = saved.edit().clear().apply()

    private companion object {
        const val ENTRIES = "entries"
        const val KEPT = 300
        const val KEPT_MS = 7 * 24 * 3_600_000L
    }
}
