package cloud.temestudo.finder

/** A source that arrives by the test's clock waits here, and not by the time of the machine: each [passed] wakes it to look again. */
internal class FilmClock {
    private val lock = Object()

    fun passed() = synchronized(lock) { lock.notifyAll() }

    fun until(there: () -> Boolean) = synchronized(lock) { while (!there()) lock.wait() }

    /** Whether it is [there] in [ms] of the machine's. */
    fun within(ms: Long, there: () -> Boolean) = synchronized(lock) {
        val end = System.nanoTime() + ms * 1_000_000
        while (!there() && System.nanoTime() < end) lock.wait(maxOf(1, (end - System.nanoTime()) / 1_000_000))
        there()
    }
}
