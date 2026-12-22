package cloud.temestudo.finder

import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec

/**
 * Hands out small reads from memory (#2846). Media3 reads a Matroska file's index a few bytes at a time,
 * and each read went to the disk: with an entry for every subtitle line of 30 tracks, about a second.
 * A read never waits for more than the source has at hand.
 */
internal class BufferedReads(private val source: DataSource.Factory) : DataSource.Factory {
    override fun createDataSource(): DataSource = Reader(source.createDataSource())

    private class Reader(private val source: DataSource) : DataSource by source {
        private val held = ByteArray(SIZE)
        private var from = 0
        private var to = 0

        override fun open(spec: DataSpec): Long {
            from = 0
            to = 0
            return source.open(spec)
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (length == 0) return 0
            if (from == to) {
                if (length >= SMALL) return source.read(buffer, offset, length)
                val read = source.read(held, 0, SIZE)
                if (read <= 0) return read
                from = 0
                to = read
            }
            val given = minOf(length, to - from)
            System.arraycopy(held, from, buffer, offset, given)
            from += given
            return given
        }

        // Kotlin's delegation leaves out a Java interface's default methods.
        override fun getResponseHeaders() = source.responseHeaders
    }

    private companion object {
        const val SIZE = 64 * 1024
        const val SMALL = 4 * 1024
    }
}
