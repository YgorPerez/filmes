package cloud.temestudo.finder

import android.app.ActivityManager
import android.content.Context
import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.Timeline
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.upstream.DefaultAllocator
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.Condition
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.thread
import kotlin.concurrent.withLock

/** The film held ahead of her on Wi-Fi or a cable, in memory and on the disk together (#3722). */
private const val AHEAD_US = 120_000_000L
/** What is enough while another file gets ready beside it (#4616): it had to share the network with the two minutes. */
private const val YIELDING_US = 20_000_000L
/** What is held on mobile data: Media3's own. */
private const val MOBILE_US = DefaultLoadControl.DEFAULT_MAX_BUFFER_MS * 1000L

/**
 * The video a player holds ahead of her stays within a third of the memory Android gives the app. Media3's own
 * limit is the same on every device, and a heavy film took most of a small TV's: the next small thing the app
 * wrote closed it. The rest is for the screens behind the player, and for the last player's video as another opens.
 */
internal fun memoryAhead(context: Context): Int {
    val third = context.getSystemService(ActivityManager::class.java).memoryClass * (1024 * 1024 / 3)
    return minOf(third, DefaultLoadControl.DEFAULT_MUXED_BUFFER_SIZE)
}

/**
 * Whether the film holds enough ahead of her to leave the network to another reading of its file (#5438). It is an
 * amount, and not that nothing loads at this instant: on a fast network the film tops itself up all the time. It opens
 * with a minute held and closes well before the film would miss it, so that the two do not take turns every second. A
 * film that holds [all] it can may never get to a minute: a heavy one in a small memory, or one near its end.
 */
internal class Plenty {
    private var closesAt = 0L
    /** Asked from the reading's thread. */
    @Volatile var yes = false
        private set

    fun holds(heldMs: Long, all: Boolean) {
        if (yes) yes = heldMs >= closesAt
        else if (heldMs >= OPENS_MS || all && heldMs >= LEAST_MS) {
            closesAt = minOf(heldMs, OPENS_MS) * 2 / 3
            yes = true
        }
    }

    private companion object {
        const val OPENS_MS = 60_000L
        const val LEAST_MS = 20_000L
    }
}

/** Both the trial and its replacement need a lead. The latter may open another connection (#4549). */
internal const val SWITCH_BUFFER_MS = 4_000

/** On Wi-Fi two minutes, within [memoryAhead]; what does not fit there, [disk] holds. The connection may change
 * while the film plays, and the amount goes with it. */
internal class VideoAhead(context: Context, @Volatile var disk: FilmAhead? = null,
                          private val memory: Int = memoryAhead(context),
                          private var switching: Boolean = false,
                          private val yields: () -> Boolean = { false },
                          private val backstage: Backstage? = null,
                          /** Told how much film the player holds as it is let start, which it says itself some reads late. */
                          private val starts: (heldMs: Long) -> Unit = {}) : DefaultLoadControl(
    DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE), (AHEAD_US / 1000).toInt(), (AHEAD_US / 1000).toInt(),
    DEFAULT_BUFFER_FOR_PLAYBACK_MS, DEFAULT_BUFFER_FOR_PLAYBACK_AFTER_REBUFFER_MS, memory,
    DEFAULT_PRIORITIZE_TIME_OVER_SIZE_THRESHOLDS, DEFAULT_BACK_BUFFER_DURATION_MS, DEFAULT_RETAIN_BACK_BUFFER_FROM_KEYFRAME) {
    private val period = Timeline.Period()
    private val connection = WifiCheck(context)
    /** What another file holds of the same memory while the film plays (#5003): it is not the film's. */
    @Volatile var beside: (() -> Int)? = null
    private val bytes get() = allocator.totalBytesAllocated - (beside?.invoke() ?: 0)

    private fun room(wifi: Boolean) = memory - (if (wifi && disk != null) FilmAhead.MEMORY else 0)

    /** The player goes on with another file, which [disk] reads ahead of. */
    fun turnTo(disk: FilmAhead?) {
        this.disk = disk
        beside = null
        switching = false
    }

    override fun shouldStartPlayback(parameters: LoadControl.Parameters) =
        holdsEnough(parameters).also { if (it) starts(parameters.bufferedDurationUs / 1000) }

    private fun holdsEnough(parameters: LoadControl.Parameters): Boolean {
        if (backstage?.live == false) return parameters.bufferedDurationUs >= DEFAULT_BUFFER_FOR_PLAYBACK_MS * 1000L ||
            allocator.totalBytesAllocated >= backstage.room
        if (!super.shouldStartPlayback(parameters)) return false
        // Media3 starts with little when the memory is full, and it may be full of the other file.
        if (beside != null && bytes < room(connection.now()) && parameters.bufferedDurationUs < DEFAULT_BUFFER_FOR_PLAYBACK_MS * 1000L) return false
        if (!switching) return true
        // Never wait for more than shouldContinueLoading can hold. Later seeks use Media3's usual lead.
        if (parameters.bufferedDurationUs < SWITCH_BUFFER_MS * 1000L * parameters.playbackSpeed &&
            bytes < room(connection.now())) return false
        switching = false
        return true
    }

    override fun shouldContinueLoading(parameters: LoadControl.Parameters): Boolean {
        val wifi = connection.now()
        val held = parameters.bufferedDurationUs
        if (backstage?.live == false) return backstage.reads(held, allocator.totalBytesAllocated)
        val ahead = if (yields()) YIELDING_US else AHEAD_US
        // What the disk's reader keeps in memory counts too.
        // Media3's own answer counts the other file in, and is otherwise the same.
        val more = (beside != null || super.shouldContinueLoading(parameters)) && held < (if (wifi) ahead else minOf(ahead, MOBILE_US)) &&
            bytes < room(wifi)
        disk?.let { disk ->
            val index = parameters.timeline.getIndexOfPeriod(parameters.mediaPeriodId.periodUid)
            val film = if (index < 0) 0 else parameters.timeline.getPeriod(index, period).durationUs
            disk.hold(!more, if (wifi && film > 0) (ahead - held).coerceAtLeast(0).toDouble() / film else 0.0)
        }
        return more
    }
}

/**
 * Reads the film on, from the player's own connection, once the player holds all that fits in memory (#3722). What
 * it reads the disk keeps, as all the player reads (#3694), and the player takes it from there. Until the
 * player first rests, and on mobile data, each read is the player's own, so a film opens as it did.
 *
 * [room] is how many bytes the disk has for it, and [kept] whether the disk keeps the file being read. The player
 * reads its side-loaded subtitles here too: [film] tells the film's address from theirs. [failed] is told why the
 * reading ahead stopped, once until it goes on. [rest] waits for a change, or for some nanoseconds, and gives what is
 * left of them.
 */
internal class FilmAhead(private val source: DataSource.Factory, private val room: () -> Long,
                         private val kept: () -> Boolean, private val film: (Uri) -> Boolean = { true },
                         private val failed: (Throwable) -> Unit = {},
                         private val rest: (Condition, Long) -> Long = { changed, nanos -> changed.awaitNanos(nanos) },
) : DataSource.Factory {
    @Volatile private var playing: Reader? = null

    override fun createDataSource(): DataSource = Reader()

    /** The player holds all it wants ([full]) or not, and [share] of the whole film is wanted beyond it. */
    fun hold(full: Boolean, share: Double) {
        playing?.hold(full, share)
    }

    /** How much of a film of [durationMs] is held beyond the player's memory. */
    fun heldMs(durationMs: Long): Long = playing?.heldMs(durationMs) ?: 0
    /** It still reads on to hold more. */
    val more get() = playing?.more == true

    /** The last bytes read, which the disk may still be writing; [count] grows as they come. */
    private class Block(var position: Long) {
        val bytes = ByteArray(BLOCK)
        var count = 0
    }

    private inner class Reader : DataSource {
        private val lock = ReentrantLock()
        private val changed = lock.newCondition()
        private val listeners = mutableListOf<TransferListener>()
        private var main: DataSource? = null
        private var uri: Uri? = null
        private var headers = emptyMap<String, List<String>>()
        private var spec: DataSpec? = null
        /** Where the player is, and where the file ends. */
        private var position = 0L
        private var end = 0L
        @Volatile private var run: Run? = null
        private var fromDisk: DataSource? = null
        /** The player waits for a byte behind the reading ahead. */
        private var behind = false

        override fun addTransferListener(listener: TransferListener) {
            listeners += listener
            main?.addTransferListener(listener)
        }

        override fun open(spec: DataSpec): Long {
            val main = main ?: source.createDataSource().also { made ->
                listeners.forEach(made::addTransferListener)
                main = made
            }
            this.spec = spec
            val length = main.open(spec)
            uri = main.uri
            headers = main.responseHeaders
            position = spec.position
            end = if (length < 0) 0 else position + length
            if (film(spec.uri)) playing = this
            return length
        }

        fun hold(full: Boolean, share: Double) {
            // The player is reading: it says so again soon.
            if (!lock.tryLock()) return
            try {
                val spec = spec ?: return
                val wanted = minOf((end * share).toLong(), room())
                val run = run
                if (run != null) run.wanted = wanted
                else if (full && wanted > 0 && end - position > MEMORY && kept()) {
                    this.run = Run(checkNotNull(main), wanted)
                    main = null
                    LinkSource.say("reading ahead of the player,", spec.position, 0)
                }
            } finally {
                lock.unlock()
            }
        }

        // The player's own reads hold the lock while the network answers, but only until there is a run.
        fun heldMs(durationMs: Long): Long {
            val run = run ?: return 0
            return lock.withLock { if (end <= 0 || durationMs <= 0) 0 else (run.held.toDouble() / end * durationMs).toLong() }
        }
        val more get() = run?.let { lock.withLock { it.more } } == true

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (length == 0) return 0
            while (true) {
                lock.withLock {
                    val run = run ?: return checkNotNull(main).read(buffer, offset, length)
                        .also { if (it > 0) position += it }
                    if (position >= run.first) {
                        leaveDisk()
                        return run.take(buffer, offset, length)
                    }
                    behind = true
                }
                val count = try {
                    readBehind(buffer, offset, length)
                } finally {
                    lock.withLock {
                        behind = false
                        changed.signalAll()
                    }
                }
                if (count == 0) continue
                if (count < 0) throw EOFException()
                lock.withLock { position += count }
                return count
            }
        }

        /** What the disk did not keep comes from the source again, and counts as what the player waits for. */
        private fun readBehind(buffer: ByteArray, offset: Int, length: Int): Int {
            val disk = fromDisk ?: source.createDataSource().also {
                fromDisk = it
                listeners.forEach(it::addTransferListener)
                val spec = checkNotNull(spec)
                it.open(spec.subrange(position - spec.position))
            }
            return disk.read(buffer, offset, length)
        }

        private fun leaveDisk() {
            val disk = fromDisk ?: return
            fromDisk = null
            runCatching { disk.close() }
        }

        override fun getUri() = uri
        override fun getResponseHeaders() = headers

        override fun close() {
            if (playing === this) playing = null
            leaveDisk()
            spec = null
            uri = null
            val run = run
            this.run = null
            if (run == null) main?.close() else run.end()
        }

        /** The reading ahead on [main], which is its own from here on, and on others once that one fails. */
        private inner class Run(main: DataSource, var wanted: Long) {
            private val opened = checkNotNull(spec)
            /** Only the reading's own thread touches it. */
            private var main: DataSource? = main
            private val blocks = ArrayDeque<Block>()
            private var frontier = position
            /** The first byte still in memory. */
            var first = position
                private set
            @Volatile private var waited = false
            @Volatile private var over = false
            private var done = false
            /** Why there is nothing to read, until the next try. */
            private var failure: IOException? = null

            val held get() = frontier - position
            val more get() = !done && held < wanted

            init {
                thread(name = "finder-ahead", isDaemon = true) { read() }
            }

            private fun read() {
                // The disk sets the pace, except while the player waits for these bytes.
                LateWrites.patience.set { !waited && !over }
                var tries = 0
                try {
                    while (true) {
                        val block = lock.withLock {
                            // Her place comes first: bytes of another one would also say that hers still come (#3720).
                            while (!over && !waited && (behind || held >= maxOf(wanted, LEAST))) rest(changed, IDLE)
                            if (over) return
                            blocks.lastOrNull()?.takeIf { it.count < BLOCK } ?: next()
                        }
                        val count = try {
                            (main ?: reopen()).read(block.bytes, block.count, BLOCK - block.count)
                        } catch (error: Exception) {
                            leave()
                            if (tries++ == 0) failed(error)
                            // As Media3's own loader tells what it did not expect.
                            pause(error as? IOException ?: IOException(error), tries)
                            continue
                        }
                        tries = 0
                        lock.withLock {
                            if (count > 0) {
                                block.count += count
                                frontier += count
                            }
                            changed.signalAll()
                        }
                        if (count < 0) return
                    }
                } finally {
                    leave()
                    lock.withLock {
                        done = true
                        changed.signalAll()
                    }
                }
            }

            private fun leave() {
                main?.let { runCatching { it.close() } }
                main = null
            }

            private fun reopen() = source.createDataSource().also {
                main = it
                listeners.forEach(it::addTransferListener)
                it.open(opened.subrange(frontier - opened.position))
            }

            /** Longer after each failure. A player that gets here meanwhile hears of [error] and opens the film again itself. */
            private fun pause(error: IOException, tries: Int) = lock.withLock {
                failure = error
                changed.signalAll()
                var left = minOf(PAUSE shl minOf(tries - 1, 10), LONGEST_PAUSE)
                while (!over && left > 0) left = rest(changed, left)
                failure = null
            }

            private fun next(): Block {
                val block = if (blocks.size < MEMORY / BLOCK) Block(frontier) else blocks.removeFirst().also {
                    it.position = frontier
                    it.count = 0
                }
                blocks.addLast(block)
                first = blocks.first().position
                return block
            }

            /** What is in memory at the player's place, or as soon as it comes. */
            fun take(buffer: ByteArray, offset: Int, length: Int): Int {
                while (position == frontier) {
                    failure?.let { throw it }
                    if (done) return C.RESULT_END_OF_INPUT
                    waited = true
                    changed.signalAll()
                    try {
                        changed.await()
                    } catch (_: InterruptedException) {
                        Thread.currentThread().interrupt()
                        throw InterruptedIOException()
                    } finally {
                        waited = false
                    }
                }
                val block = blocks.first { position < it.position + it.count }
                val from = (position - block.position).toInt()
                val count = minOf(length, block.count - from)
                System.arraycopy(block.bytes, from, buffer, offset, count)
                position += count
                changed.signalAll()
                return count
            }

            /** Waits for the disk to have it all, so the next read finds it, but not for a source that stopped. */
            fun end() {
                var interrupted = false
                lock.withLock {
                    over = true
                    changed.signalAll()
                    var left = TimeUnit.SECONDS.toNanos(2)
                    while (!done && left > 0) try {
                        left = changed.awaitNanos(left)
                    } catch (_: InterruptedException) {
                        interrupted = true
                    }
                }
                if (interrupted) Thread.currentThread().interrupt()
            }
        }
    }

    companion object {
        private const val BLOCK = 64 * 1024
        /** What is kept in memory of the reading: the disk has a piece only once it is whole. */
        const val MEMORY = 4 * 1024 * 1024
        /** Read ahead of the player whatever the connection: less than a socket holds. */
        private const val LEAST = 256 * 1024L
        private val IDLE = TimeUnit.MILLISECONDS.toNanos(500)
        private val PAUSE = TimeUnit.SECONDS.toNanos(2)
        private val LONGEST_PAUSE = TimeUnit.SECONDS.toNanos(30)
    }
}
