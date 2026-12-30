package cloud.temestudo.finder

/** One playback attempt only. No address or network estimate leaves the reader. */
internal data class DeliverySample(
    val state: String,
    val bytes: Long = 0,
    val activeMs: Long = 0,
    val lastArrivalMs: Long? = null,
    val bytesPerSecond: Long? = null,
)

internal class Delivery {
    private data class Read(val route: String, val network: Boolean, val key: String?)
    private val reads = java.util.IdentityHashMap<Any, Read>()
    private var current: Any? = null
    private var since = 0L
    private var last: Long? = null
    private var warm = false
    private data class Bucket(var bytes: Long = 0, var ms: Long = 0)
    private val buckets = ArrayDeque<Bucket>()

    @Synchronized fun start(source: Any, route: String, network: Boolean, key: String? = null) {
        val previous = reads[current]
        reads[source] = Read(route, network, key)
        if (current === source || previous?.route == route || (key != null && previous?.key == key)) reset()
    }

    @Synchronized fun end(source: Any) {
        reads.remove(source)
        if (current === source) reset()
    }

    @Synchronized fun reset() {
        current = null
        buckets.clear()
        last = null
        warm = false
    }

    @Synchronized fun arrived(source: Any, count: Int, now: Long) {
        if (source !== current || count <= 0) return
        val bucket = buckets.lastOrNull()?.takeIf { it.ms < 1000 } ?: Bucket().also {
            buckets.addLast(it)
            if (buckets.size > 4) buckets.removeFirst()
        }
        bucket.bytes += count
        bucket.ms += now - (last ?: since)
        last = now
        if (!warm && bucket.ms >= 1000) {
            warm = true
            buckets.clear()
        }
    }

    @Synchronized fun sample(route: String, phase: String, now: Long, cacheKey: String? = null): DeliverySample {
        val matching = reads.entries.filter {
            it.value.route == route || (cacheKey != null && it.value.key == cacheKey)
        }
        val state = when {
            phase != "active" -> phase
            matching.isEmpty() -> "unsupported"
            matching.size > 1 -> "overlap"
            !matching.single().value.network -> "cache"
            else -> "active"
        }
        if (state != "active") {
            reset()
            return DeliverySample(state)
        }
        val source = matching.single().key
        if (source !== current) {
            reset()
            current = source
            since = now
        }
        val arrival = last ?: return DeliverySample("waiting")
        val elapsed = now - arrival
        val ms = buckets.sumOf { it.ms } + elapsed
        val bytes = buckets.sumOf { it.bytes }
        val rate = if (warm && ms >= 1000 && bytes > 0) bytes * 1000 / ms else null
        return DeliverySample(if (elapsed >= 1000) "waiting" else "active", bytes, ms, arrival, rate)
    }
}

/** One sustained window per receipt, independent of the terminal outcome. */
internal class DeliveryMeasurement {
    private var sent: String? = null

    fun rate(attempt: String, sample: DeliverySample): Long? {
        if (attempt.isBlank() || attempt == sent || sample.state != "active" || sample.activeMs < 3000) return null
        val rate = sample.bytesPerSecond?.takeIf { it > 0 } ?: return null
        sent = attempt
        return rate
    }
}
