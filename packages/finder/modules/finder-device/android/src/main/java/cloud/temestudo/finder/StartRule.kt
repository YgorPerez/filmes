package cloud.temestudo.finder

/**
 * Which file a play starts with (#6240, #6247): packages/finder/start-rule.ts says it for the site and the page of
 * the TV, and start-rule-golden.json tells both. A ready file as high as the play needs starts at once, whatever a
 * higher one still does. A lower one waits while a file that high may still open, until the deadline of the tap.
 */
internal data class StartFile(
    val state: State,
    /** 0 when nobody knows it: never high enough by itself. */
    val height: Int,
    /** Known to speak the language that the play looks for. */
    val hers: Boolean,
    /** More than the network carries. */
    val heavy: Boolean = false,
) {
    /** WAITING: it may still open, begun or not. */
    enum class State { READY, WAITING, FAILED }
}

/** The height that is enough for a play where nobody asked for more. */
internal const val ENOUGH_HEIGHT = 1080

/** The height a play needs: the one she [picked], or what is enough within its [limits], where 0 is none. */
internal fun neededHeight(picked: Int?, vararg limits: Int?) =
    picked?.takeIf { it > 0 } ?: (limits.filterNotNull().filter { it > 0 } + ENOUGH_HEIGHT).min()

/** The place, among [files] in their ranking, of the one that starts now. None while the play still waits, or when only
 * a heavy file or one in another language is ready. [left]: the time until the deadline of the tap. */
internal fun startsNow(files: List<StartFile>, needed: Int, left: Long): Int? {
    fun StartFile.isHigh() = height >= needed
    val fit = files.withIndex().filter { (_, file) -> file.hers && !file.heavy }
    val ready = fit.filter { it.value.state == StartFile.State.READY }
    ready.firstOrNull { it.value.isHigh() }?.let { return it.index }
    val mayRise = left > 0 && fit.any { it.value.state == StartFile.State.WAITING && it.value.isHigh() }
    return if (mayRise) null else ready.firstOrNull()?.index
}
