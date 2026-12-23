package cloud.temestudo.finder

import java.io.Closeable
import java.io.IOException
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.security.cert.X509Certificate
import java.security.interfaces.RSAPublicKey

/** The TV did not go on with the setup. */
internal class SetupRefused : IOException("The TV refused the setup")

/**
 * The setup of the whole TV's remote (#3145): [start] makes the TV show Google's code, and [finish] proves it was read
 * there. Both wait for the network. Ported from pairing.py of androidtvremote2 0.3.3 (Apache-2.0, see NOTICE).
 */
internal class WholeTvPairing(private val identity: TvIdentity, private val address: InetSocketAddress) : Closeable {
    private var wire: TvWire? = null
    @Volatile private var opening: Closeable? = null

    /** The certificate the TV answers with from now on. */
    val pin get() = requireNotNull(wire).certificate.pin()

    fun start(client: String) {
        val wire = TvWire.open(identity, address, ANSWER_MS) { opening = it }.also { wire = it }
        wire.send(outer().message(PAIRING_REQUEST, TvMessage().text(1, SERVICE).text(2, client)))
        answer(PAIRING_REQUEST_ACK)
        val encoding = TvMessage().number(1, HEXADECIMAL).number(2, CODE_LENGTH)
        wire.send(outer().message(OPTIONS, TvMessage().message(1, encoding).number(3, INPUT)))
        answer(OPTIONS)
        wire.send(outer().message(CONFIGURATION, TvMessage().message(1, encoding).number(2, INPUT)))
        answer(CONFIGURATION_ACK)
    }

    /** Whether [code] is the TV's. A wrong one the phone can tell alone leaves the TV's code on the screen. */
    fun finish(code: String): Boolean {
        val wire = requireNotNull(wire)
        val secret = secret(identity.certificate, wire.certificate, code) ?: return false
        wire.send(outer().message(SECRET, TvMessage().bytes(1, secret)))
        answer(SECRET_ACK)
        return true
    }

    /** The next message, which must be [field]: the protocol has one order. */
    private fun answer(field: Int): TvFields {
        val message = requireNotNull(wire).read()
        if (message.number(STATUS) != OK || !message.has(field)) throw SetupRefused()
        return message
    }

    override fun close() {
        wire?.close()
        runCatching { opening?.close() }
    }

    companion object {
        /** Each step is answered by the TV itself, not by who holds the remote. */
        private const val ANSWER_MS = 10_000
        private const val SERVICE = "atvremote"
        const val CODE_LENGTH = 6
        // polo.proto
        private const val VERSION = 1
        private const val STATUS = 2
        private const val OK = 200
        private const val PAIRING_REQUEST = 10
        private const val PAIRING_REQUEST_ACK = 11
        private const val OPTIONS = 20
        private const val CONFIGURATION = 30
        private const val CONFIGURATION_ACK = 31
        private const val SECRET = 40
        private const val SECRET_ACK = 41
        private const val HEXADECIMAL = 3
        private const val INPUT = 1

        private fun outer() = TvMessage().number(VERSION, 2).number(STATUS, OK)

        /**
         * The digest of both certificates' keys and the code's last two bytes. Its first byte is the code's first one:
         * null when it is not, or when [code] is no code at all.
         */
        fun secret(phone: X509Certificate, tv: X509Certificate, code: String): ByteArray? {
            if (!code.matches(Regex("[0-9A-Fa-f]{$CODE_LENGTH}"))) return null
            val bytes = code.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
            val digest = MessageDigest.getInstance("SHA-256")
            for (certificate in listOf(phone, tv)) {
                val key = certificate.publicKey as RSAPublicKey
                for (number in listOf(key.modulus, key.publicExponent))
                    // Java adds a sign byte that the TV does not count.
                    digest.update(number.toByteArray().dropWhile { it == 0.toByte() }.toByteArray())
            }
            digest.update(bytes, 1, bytes.size - 1)
            return digest.digest().takeIf { it[0] == bytes[0] }
        }
    }
}
