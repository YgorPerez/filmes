package cloud.temestudo.finder

import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource.HttpDataSourceException
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import java.io.IOException
import java.io.InputStream
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/**
 * Reads a link on the connections [OpeningBytes] left open (#3640). Real-Debrid's host is some 200 ms away, and
 * Media3's own reader has connections of its own: its first read waited for a new one, about 0.7 s more. It fails
 * as Media3's reader does, so a failure is told the same.
 */
internal class LinkSource(private val client: OkHttpClient, private val reads: RaceCancel? = null,
                          private val ifMatch: String? = null) : BaseDataSource(true) {
    private var cancel: (() -> Unit)? = null
    private var call: Call? = null
    private var response: Response? = null
    private var body: InputStream? = null
    private var spec: DataSpec? = null
    private var left = 0L
    private var open = false
    /** How long the host kept the player waiting, how much came, and since when (#3694). */
    private var waited = 0L
    private var came = 0L
    private var began = 0L

    override fun open(spec: DataSpec): Long {
        this.spec = spec
        transferInitializing(spec)
        val last = if (spec.length == C.LENGTH_UNSET.toLong()) "" else "${spec.position + spec.length - 1}"
        val request = Request.Builder().url(spec.uri.toString()).header("Accept-Encoding", "identity").apply {
            ifMatch?.let { header("If-Match", it) }
            if (spec.position > 0 || last.isNotEmpty()) header("Range", "bytes=${spec.position}-$last")
        }.build()
        val asked = SystemClock.elapsedRealtime()
        val reply = try {
            reads?.checkActive()
            val next = client.newCall(request)
            call = next
            if (reads != null) {
                val stop = next::cancel
                cancel = stop
                reads.onCancel(stop)
            }
            next.execute()
        } catch (error: IOException) {
            throw HttpDataSourceException.createForIOException(error, spec, HttpDataSourceException.TYPE_OPEN)
        }
        response = reply
        say("host", spec.position, SystemClock.elapsedRealtime() - asked)
        // A host that sends the whole file for a later place would play the wrong one.
        val elsewhere = reply.code == 200 && spec.position > 0
        if (!reply.isSuccessful || elsewhere) {
            val code = if (elsewhere) 416 else reply.code
            val cause = if (code == 416) DataSourceException(androidx.media3.common.PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE) else null
            val headers = reply.headers.toMultimap()
            close()
            throw InvalidResponseCodeException(code, reply.message, cause, headers, spec, ByteArray(0))
        }
        val length = reply.body!!.contentLength()
        left = if (spec.length != C.LENGTH_UNSET.toLong()) spec.length else if (length >= 0) length else C.LENGTH_UNSET.toLong()
        body = reply.body!!.byteStream()
        open = true
        waited = 0
        came = 0
        began = SystemClock.elapsedRealtime()
        transferStarted(spec)
        return left
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        if (left == 0L) return C.RESULT_END_OF_INPUT
        val most = if (left < 0) length else minOf(left, length.toLong()).toInt()
        val before = SystemClock.elapsedRealtimeNanos()
        val read = try {
            checkNotNull(body).read(buffer, offset, most)
        } catch (error: IOException) {
            throw HttpDataSourceException.createForIOException(error, checkNotNull(spec), HttpDataSourceException.TYPE_READ)
        }
        waited += SystemClock.elapsedRealtimeNanos() - before
        if (read < 0) return C.RESULT_END_OF_INPUT
        if (left > 0) left -= read
        came += read
        if (came >= TELL) tell()
        bytesTransferred(read)
        return read
    }

    private fun tell() {
        val now = SystemClock.elapsedRealtime()
        say("read ${came shr 20} MB, ${waited / 1_000_000} ms of it waiting for the host,", checkNotNull(spec).position, now - began)
        waited = 0
        came = 0
        began = now
    }

    override fun getUri(): Uri? = response?.let { Uri.parse(it.request.url.toString()) }
    override fun getResponseHeaders(): Map<String, List<String>> = response?.headers?.toMultimap().orEmpty()

    override fun close() {
        // Whole, its connection serves the next read; cut short, closing alone would read on for a while.
        if (left != 0L || !open) call?.cancel()
        cancel?.let { reads?.forget(it) }
        cancel = null
        response?.close()
        call = null
        response = null
        body = null
        if (open) {
            open = false
            transferEnded()
        }
    }

    companion object {
        /** The site's own client follows no redirect; a file's link may. The connections are the same. */
        val client by lazy {
            // Each file asks for three parts of itself, and a silent one holds them until the read times out: with OkHttp's five
            // for a host, it kept the next file of the same host waiting for ten seconds (#5304).
            val calls = okhttp3.Dispatcher().apply { maxRequestsPerHost = 3 * (SLOW_BELOW_ASKED + SLOW_FILES_TRIED) }
            LiveSocket.http.newBuilder().followRedirects(true).dispatcher(calls).build()
        }
        private const val TELL = 64L shl 20
        val factory = DataSource.Factory { LinkSource(client) }

        /** How long what opens a film took, in the device's own log (#3640): never which film, nor its address. */
        fun say(what: String, position: Long, ms: Long) {
            Log.i("FinderOpening", "$what at ${position shr 20} MB in $ms ms")
        }

        /** Why a file of a pick gave way ([reason], a code) after [ms], and its Via, there too: a pick that ends well sends
         * no report (#4806). */
        fun left(route: String, reason: String, ms: Long) {
            Log.i("FinderOpening", "pick left $route, $reason, in $ms ms")
        }
    }
}
