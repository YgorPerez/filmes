package cloud.temestudo.finder

import androidx.media3.datasource.cache.Cache
import androidx.media3.datasource.cache.CacheSpan
import androidx.media3.datasource.cache.ContentMetadataMutations
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/** SimpleCache checks file length. Check the contents too, including after a restart.
 * Media3 uses non-blocking reads so two players never wait on each other's holes. */
internal class CheckedRanges(private val disk: Cache) : Cache by disk {
    private val pending = ConcurrentHashMap<File, Pair<String, Long>>()

    private fun checksum(file: File): ByteArray {
        val hash = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(65536)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                hash.update(buffer, 0, n)
            }
        }
        return hash.digest()
    }

    override fun startFile(key: String, position: Long, length: Long): File =
        disk.startFile(key, position, length).also { pending[it] = key to position }

    override fun commitFile(file: File, length: Long) {
        val (key, position) = pending.remove(file) ?: return disk.commitFile(file, length)
        if (length > 0) {
            val hash = try { checksum(file) } catch (e: java.io.IOException) { throw Cache.CacheException(e) }
            disk.applyContentMetadataMutations(key, ContentMetadataMutations().set("sha256-$position", hash))
        }
        disk.commitFile(file, length)
    }

    override fun startReadWriteNonBlocking(key: String, position: Long, length: Long): CacheSpan? {
        val span = disk.startReadWriteNonBlocking(key, position, length) ?: return null
        val file = span.file ?: return span
        val expected = disk.getContentMetadata(key).get("sha256-${span.position}", ByteArray(0))
        if (runCatching { checksum(file).contentEquals(expected) }.getOrDefault(false)) return span
        disk.removeSpan(span)
        return disk.startReadWriteNonBlocking(key, position, length)
    }
}
