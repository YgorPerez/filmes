package cloud.temestudo.finder

import androidx.media3.datasource.DataSink
import androidx.media3.datasource.DataSpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

/**
 * Keeps what the player reads without holding its reads (#3694). Media3 writes each piece on the thread that reads
 * the network, so a slow disk slowed the film: on a TV, a 4K film came at 70 Mb/s where it needs 97. Here another
 * thread writes, up to [ROOM] blocks behind. When the disk falls further behind, the bytes that do not fit are not
 * kept, and the writing goes on past them.
 */
internal class LateWrites(private val disk: DataSink) : DataSink {
    /** A run of bytes to write, from [position] on; [apart] when what came before it was not kept. */
    private class Block(val position: Long, val apart: Boolean) {
        val bytes = ByteArray(SIZE)
        var count = 0
    }

    private var spec: DataSpec? = null
    private var position = 0L
    private var filling: Block? = null
    private var skipped = false
    private var queue = LinkedBlockingQueue<Block>()
    private var done = CountDownLatch(0)
    private val room = Semaphore(ROOM)
    /** Told once the player closes: how much was not kept. */
    private var lost = 0L

    override fun open(spec: DataSpec) {
        this.spec = spec
        position = spec.position
        filling = null
        skipped = false
        lost = 0
        val blocks = LinkedBlockingQueue<Block>().also { queue = it }
        val over = CountDownLatch(1).also { done = it }
        writers.execute {
            try {
                write(spec, blocks)
            } finally {
                over.countDown()
            }
        }
    }

    /** Ends at a block with nothing in it. A disk that fails keeps no more of this read, and the film goes on. */
    private fun write(spec: DataSpec, blocks: LinkedBlockingQueue<Block>) {
        var open = false
        var failed = false
        while (true) {
            val block = blocks.take()
            if (block.count == 0) break
            try {
                if (failed) continue
                if (block.apart && open) {
                    open = false
                    disk.close()
                }
                if (!open) {
                    open = true
                    disk.open(spec.subrange(block.position - spec.position))
                }
                disk.write(block.bytes, 0, block.count)
            } catch (_: Exception) {
                failed = true
            } finally {
                room.release()
            }
        }
        if (open) runCatching { disk.close() }
    }

    override fun write(buffer: ByteArray, offset: Int, length: Int) {
        var from = offset
        val end = offset + length
        while (from < end) {
            val block = filling ?: if (room.tryAcquire() || patient()) Block(position, skipped).also {
                filling = it
                skipped = false
            } else {
                skipped = true
                lost += end - from
                position += end - from
                return
            }
            val count = minOf(end - from, SIZE - block.count)
            System.arraycopy(buffer, from, block.bytes, block.count, count)
            block.count += count
            from += count
            position += count
            if (block.count == SIZE) hand()
        }
    }

    private fun patient(): Boolean {
        val patience = patience.get() ?: return false
        while (patience()) if (room.tryAcquire(100, TimeUnit.MILLISECONDS)) return true
        return false
    }

    private fun hand() {
        filling?.let(queue::add)
        filling = null
    }

    /** Waits for what is left to be written: the cache closes the file for others once this returns. */
    override fun close() {
        if (spec == null) return
        spec = null
        hand()
        queue.add(Block(0, false))
        var interrupted = false
        while (true) {
            try {
                done.await()
                break
            } catch (_: InterruptedException) {
                interrupted = true
            }
        }
        if (interrupted) Thread.currentThread().interrupt()
        if (lost > 0) LinkSource.say("not kept, the disk was behind, ${lost shr 20} MB,", position, 0)
    }

    companion object {
        /** Set by a thread that reads ahead of the player: while it says so, it waits for a disk that is behind (#3722). */
        val patience = ThreadLocal<() -> Boolean>()
        private const val SIZE = 256 * 1024
        /** 8 MB, under a second of a 4K film. */
        private const val ROOM = 32
        private val writers = Executors.newCachedThreadPool { run -> Thread(run, "finder-keeps").apply { isDaemon = true } }
    }
}
