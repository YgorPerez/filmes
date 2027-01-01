package cloud.temestudo.finder

import android.os.SystemClock
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.upstream.BandwidthMeter
import java.util.concurrent.atomic.AtomicLong

/** Bytes a second that count as a source still on its way. */
internal const val ARRIVING = 64 * 1024L
internal const val ARRIVAL_EVERY_MS = 2_000L
private const val SECOND_MS = 1_000L

/** Whether bytes still come from the network, by what the player reads (#3720): a link has no engine to ask. */
internal class Arrivals : TransferListener {
    private val reader = Delivery()
    var delivery = DeliverySample("preparing")
        private set

    fun sample(route: String, phase: String, now: Long, cacheKey: String?) {
        delivery = reader.sample(route, phase, now, cacheKey)
    }

    private val bytes = AtomicLong()
    private val first = AtomicLong(-1)
    val firstByteAt get() = first.get().takeIf { it >= 0 }
    /** All that came. */
    val total get() = bytes.get()
    /** The most that came in a second, by bytes a second (#5442): a player that holds enough stops reading, so the rest says less. */
    @Volatile var best = 0L
        private set
    private var secondAt = 0L
    private var inSecond = 0L
    private var counted = 0L
    private var countedAt = 0L
    /** When they last came at [ARRIVING] or more. */
    var at = 0L
        private set

    /** Looked at with every look at the player, so what came before a jump does not count for it. */
    fun look(now: Long) {
        if (now - countedAt < ARRIVAL_EVERY_MS) return
        val all = bytes.get()
        if ((all - counted) * 1000 >= ARRIVING * (now - countedAt)) at = now
        counted = all
        countedAt = now
    }

    /** What came for the place she left does not count for this one, however much was read ahead there (#3722). */
    fun jumped(now: Long) {
        reader.reset()
        delivery = DeliverySample("seek")
        counted = bytes.get()
        countedAt = now
    }

    /** [meter], which the player asks for its listener, also counting here what the player reads once it is the film's. */
    fun over(meter: BandwidthMeter, isFilm: () -> Boolean = { true }): BandwidthMeter = object : BandwidthMeter by meter {
        // Kotlin's delegation leaves out a Java interface's default methods.
        override fun getTimeToFirstByteEstimateUs() = meter.timeToFirstByteEstimateUs
        override fun getTransferListener(): TransferListener {
            next = meter.transferListener
            return object : TransferListener by this@Arrivals {
                override fun onBytesTransferred(source: DataSource, spec: DataSpec, network: Boolean, count: Int) {
                    if (isFilm()) this@Arrivals.onBytesTransferred(source, spec, network, count)
                    else next?.onBytesTransferred(source, spec, network, count)
                }
            }
        }
    }

    @Volatile private var next: TransferListener? = null

    override fun onTransferInitializing(source: DataSource, spec: DataSpec, network: Boolean) {
        next?.onTransferInitializing(source, spec, network)
    }

    override fun onTransferStart(source: DataSource, spec: DataSpec, network: Boolean) {
        reader.start(source, spec.uri.toString(), network, spec.key)
        next?.onTransferStart(source, spec, network)
    }

    override fun onBytesTransferred(source: DataSource, spec: DataSpec, network: Boolean, count: Int) {
        if (network) {
            bytes.addAndGet(count.toLong())
            val now = SystemClock.elapsedRealtime()
            if (count > 0 && first.get() < 0) first.compareAndSet(-1, now)
            reader.arrived(source, count, now)
            measure(count, now)
        }
        next?.onBytesTransferred(source, spec, network, count)
    }

    @Synchronized private fun measure(count: Int, now: Long) {
        val passed = now - secondAt
        if (passed >= SECOND_MS) {
            // A longer one had a rest in it.
            if (passed < 2 * SECOND_MS) best = maxOf(best, inSecond * 1000 / passed)
            secondAt = now
            inSecond = 0
        }
        inSecond += count
    }

    override fun onTransferEnd(source: DataSource, spec: DataSpec, network: Boolean) {
        reader.end(source)
        next?.onTransferEnd(source, spec, network)
    }
}
