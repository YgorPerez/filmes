package cloud.temestudo.finder

import androidx.media3.common.C
import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheEvictor
import androidx.media3.datasource.cache.CacheSpan
import androidx.media3.datasource.cache.ContentMetadata
import java.util.TreeSet

/**
 * Makes room by dropping what was read longest ago, the middle of the files first (#2846). A file's start
 * and its end, where its index is, are read once when it opens: a long play would push them out, and
 * without them its next play has to wait for the torrent.
 */
internal class EdgesLast(private var capacity: Long) : CacheEvictor {
    private val oldest = compareBy<CacheSpan> { it.lastTouchTimestamp }.thenComparing { a, b -> a.compareTo(b) }
    private val middle = TreeSet(oldest)
    private val edges = TreeSet(oldest)
    private var size = 0L

    /** Lowers the limit of a [cache] in use. The cache calls the rest of this class under its own lock. */
    fun shrink(cache: Cache, bytes: Long) = synchronized(cache) {
        capacity = bytes
        makeRoom(cache, 0)
    }

    override fun requiresCacheSpanTouches() = true
    override fun onCacheInitialized() = Unit

    override fun onStartFile(cache: Cache, key: String, position: Long, length: Long) {
        if (length != C.LENGTH_UNSET.toLong()) makeRoom(cache, length)
    }

    override fun onSpanAdded(cache: Cache, span: CacheSpan) {
        val length = ContentMetadata.getContentLength(cache.getContentMetadata(span.key))
        val edge = span.position == 0L || (length > 0 && span.position >= length - END)
        (if (edge) edges else middle).add(span)
        size += span.length
        makeRoom(cache, 0)
    }

    override fun onSpanRemoved(cache: Cache, span: CacheSpan) {
        if (middle.remove(span) || edges.remove(span)) size -= span.length
    }

    override fun onSpanTouched(cache: Cache, oldSpan: CacheSpan, newSpan: CacheSpan) {
        onSpanRemoved(cache, oldSpan)
        onSpanAdded(cache, newSpan)
    }

    private fun makeRoom(cache: Cache, needed: Long) {
        while (size + needed > capacity) cache.removeSpan(middle.firstOrNull() ?: edges.firstOrNull() ?: return)
    }

    private companion object {
        const val END = 4L * 1024 * 1024
    }
}
