package cloud.temestudo.finder

import android.os.Build
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.EOFException
import java.io.IOException
import java.io.InputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509ExtendedKeyManager
import javax.net.ssl.X509TrustManager

// What the two halves of Google TV's remote protocol v2 share (#3145): protobuf messages, each after its length, over
// TLS with a certificate on both sides. Ported to Kotlin from androidtvremote2 0.3.3 (Apache-2.0, see NOTICE):
// base.py, polo.proto and remotemessage.proto. Only the fields Finder reads or writes are here.

/** This phone to one TV: the TV remembers the certificate. */
internal class TvIdentity(val key: PrivateKey, val certificate: X509Certificate)

/** Writes the fields of one protobuf message. */
internal class TvMessage {
    private val out = ByteArrayOutputStream()

    fun number(field: Int, value: Int) = apply {
        varint(field shl 3)
        varint(value)
    }

    fun bytes(field: Int, value: ByteArray) = apply {
        varint(field shl 3 or 2)
        varint(value.size)
        out.write(value)
    }

    fun text(field: Int, value: String) = bytes(field, value.encodeToByteArray())
    fun message(field: Int, value: TvMessage) = bytes(field, value.encoded())
    fun encoded(): ByteArray = out.toByteArray()

    private fun varint(value: Int) {
        var rest = value
        while (rest and 0x7f.inv() != 0) {
            out.write(rest and 0x7f or 0x80)
            rest = rest ushr 7
        }
        out.write(rest)
    }
}

/** The fields of a message the TV sent. A field that came twice keeps the last, as protobuf says. */
internal class TvFields private constructor(private val values: Map<Int, Any>) {
    fun has(field: Int) = field in values
    fun number(field: Int) = (values[field] as? Long ?: 0L).toInt()
    fun flag(field: Int) = number(field) != 0
    /** Empty when the field is missing. */
    fun message(field: Int) = read(values[field] as? ByteArray ?: ByteArray(0))

    companion object {
        fun read(bytes: ByteArray): TvFields {
            val input = bytes.inputStream()
            val values = mutableMapOf<Int, Any>()
            while (input.available() > 0) {
                val tag = input.varint()
                val field = (tag ushr 3).toInt()
                when ((tag and 7).toInt()) {
                    0 -> values[field] = input.varint()
                    1 -> input.exactly(8)
                    2 -> values[field] = input.exactly(input.length())
                    5 -> input.exactly(4)
                    else -> throw IOException("Unknown field type")
                }
            }
            return TvFields(values)
        }
    }
}

/** A message longer than this is no message of the protocol. */
private const val LONGEST = 1 shl 20

private fun InputStream.varint(): Long {
    var value = 0L
    for (shift in 0 until 64 step 7) {
        val byte = read()
        if (byte < 0) throw EOFException()
        value = value or ((byte and 0x7f).toLong() shl shift)
        if (byte and 0x80 == 0) return value
    }
    throw IOException("Number too long")
}

private fun InputStream.length() = varint().also { if (it !in 0..LONGEST) throw IOException("Message too long") }.toInt()

private fun InputStream.exactly(size: Int): ByteArray {
    val bytes = ByteArray(size)
    var read = 0
    while (read < size) {
        val more = read(bytes, read, size - read)
        if (more < 0) throw EOFException()
        read += more
    }
    return bytes
}

/** The certificate of the TV that answered is not the one seen when this phone was set up. */
internal class OtherTv : IOException("Another certificate")

internal fun X509Certificate.pin() =
    MessageDigest.getInstance("SHA-256").digest(encoded).joinToString("") { "%02x".format(it) }

/**
 * A TLS connection to the TV, both sides with a certificate no authority signed. With [pin], only the TV of the setup
 * is trusted, and any other fails before a byte of the protocol leaves. Without one, in the setup, the code on the
 * TV's screen proves it: the secret both sides compare covers both certificates.
 */
internal class TvWire private constructor(
    private val plain: Socket, private val socket: SSLSocket, private val silence: Int, val certificate: X509Certificate,
) : Closeable {
    private val input = socket.inputStream.buffered()
    private val output = socket.outputStream
    @Volatile private var sent = false

    /**
     * The next message. Gives up after [silence] in which neither side said a thing: the TV pings only while nothing
     * is sent to it, and answers no key. What was sent is no sign of life by itself; [dropWithoutAcks] watches that
     * the TV receives it.
     */
    fun read(): TvFields {
        input.mark(1)
        var quiet = 0
        socket.soTimeout = silence / TURNS
        while (true) {
            try {
                if (input.read() < 0) throw EOFException()
                break
            } catch (error: SocketTimeoutException) {
                quiet = if (sent) 0 else quiet + 1
                sent = false
                if (quiet >= TURNS) throw error
            }
        }
        input.reset()
        socket.soTimeout = silence
        return TvFields.read(input.exactly(input.length()))
    }

    fun send(message: TvMessage) = synchronized(output) {
        sent = true
        val bytes = message.encoded()
        var rest = bytes.size
        val frame = ByteArrayOutputStream()
        while (rest > 0x7f) {
            frame.write(rest and 0x7f or 0x80)
            rest = rest ushr 7
        }
        frame.write(rest)
        frame.write(bytes)
        // Length and message in one write, so that a message never leaves by halves.
        output.write(frame.toByteArray())
        output.flush()
    }

    /** The plain socket first: it ends a wait from any thread, and Android refuses TLS's goodbye on the main one. */
    override fun close() {
        runCatching { plain.close() }
        runCatching { socket.close() }
    }

    companion object {
        private const val CONNECT_MS = 4_000
        /** The silence is counted in this many turns, so that one ends at most a turn late. */
        private const val TURNS = 4

        /**
         * Ends the connection when what was sent stays [silence] with no acknowledgement from the TV's side: a write
         * alone succeeds for many minutes after the TV left. Android gives a safe way to the socket from 10 on; before
         * it, a TV that left is noticed once she stops pressing.
         */
        private fun dropWithoutAcks(socket: Socket, silence: Int) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
            runCatching {
                ParcelFileDescriptor.fromSocket(socket).use {
                    Os.setsockoptInt(it.fileDescriptor, OsConstants.IPPROTO_TCP, OsConstants.TCP_USER_TIMEOUT, silence)
                }
            }
        }

        /** [opened] gets the plain socket before it connects, so that another thread can end the wait. */
        fun open(
            identity: TvIdentity, address: InetSocketAddress, silence: Int, pin: String? = null, opened: (Closeable) -> Unit = {},
        ): TvWire {
            val trust = Trust(pin)
            val context = SSLContext.getInstance("TLS")
            context.init(arrayOf(Own(identity)), arrayOf(trust), null)
            val plain = Socket()
            opened(plain)
            try {
                plain.connect(address, CONNECT_MS)
                plain.soTimeout = silence
                plain.tcpNoDelay = true
                dropWithoutAcks(plain, silence)
                val socket = context.socketFactory.createSocket(plain, address.hostString, address.port, true) as SSLSocket
                socket.startHandshake()
                return TvWire(plain, socket, silence, socket.session.peerCertificates.first() as X509Certificate)
            } catch (error: Exception) {
                runCatching { plain.close() }
                if (trust.other) throw OtherTv()
                throw error
            }
        }
    }

    private class Trust(private val pin: String?) : X509TrustManager {
        var other = false
        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
            if (pin == null || chain.first().pin() == pin) return
            other = true
            throw CertificateException("Another certificate")
        }
        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String): Unit = throw CertificateException()
        override fun getAcceptedIssuers() = emptyArray<X509Certificate>()
    }

    /** Always answers with this phone's certificate: the authorities a TV asks for never name it. */
    private class Own(private val identity: TvIdentity) : X509ExtendedKeyManager() {
        override fun chooseClientAlias(types: Array<String>?, issuers: Array<Principal>?, socket: Socket?) = NAME
        override fun chooseEngineClientAlias(types: Array<String>?, issuers: Array<Principal>?, engine: SSLEngine?) = NAME
        override fun getClientAliases(type: String?, issuers: Array<Principal>?) = arrayOf(NAME)
        override fun getCertificateChain(alias: String?) = arrayOf(identity.certificate)
        override fun getPrivateKey(alias: String?) = identity.key
        override fun getServerAliases(type: String?, issuers: Array<Principal>?): Array<String>? = null
        override fun chooseServerAlias(type: String?, issuers: Array<Principal>?, socket: Socket?): String? = null
        private companion object { const val NAME = "finder" }
    }
}
