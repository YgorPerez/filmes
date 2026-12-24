package cloud.temestudo.finder

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.X509Certificate
import java.util.Date
import javax.security.auth.x500.X500Principal

/** Where this phone's keys for the TVs live: one by setup, by [name]. */
internal interface TvKeys {
    fun create(name: String): TvIdentity
    fun read(name: String): TvIdentity?
    fun delete(name: String)
    fun clear()
}

/**
 * In the Android Keystore (#3145): the private key never leaves it, and the TLS stack asks it for each signature. The
 * protocol takes RSA only, since the code is checked against the moduli.
 */
internal object AndroidTvKeys : TvKeys {
    private const val PREFIX = "finder_whole_tv_"
    private const val YEARS = 20L
    private val keys get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    override fun create(name: String): TvIdentity {
        val now = System.currentTimeMillis()
        val day = 24 * 60 * 60_000L
        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_RSA, "AndroidKeyStore")
        generator.initialize(
            KeyGenParameterSpec.Builder(PREFIX + name, KeyProperties.PURPOSE_SIGN)
                .setKeySize(2048)
                // The TLS stack hands over what it hashed (NONE) and, for PSS, what it padded too: raw RSA, which the
                // Keystore calls a signature with no encryption padding. SHA-256 signs the certificate itself.
                .setDigests(KeyProperties.DIGEST_NONE, KeyProperties.DIGEST_SHA256)
                .setSignaturePaddings(KeyProperties.SIGNATURE_PADDING_RSA_PKCS1)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setCertificateSubject(X500Principal("CN=Finder"))
                .setCertificateSerialNumber(BigInteger.valueOf(now))
                // A TV's clock may be behind the phone's.
                .setCertificateNotBefore(Date(now - day))
                .setCertificateNotAfter(Date(now + YEARS * 365 * day))
                .build(),
        )
        generator.generateKeyPair()
        return requireNotNull(read(name))
    }

    override fun read(name: String): TvIdentity? {
        val key = keys.getKey(PREFIX + name, null) as? PrivateKey ?: return null
        return TvIdentity(key, keys.getCertificate(PREFIX + name) as X509Certificate)
    }

    override fun delete(name: String) = keys.deleteEntry(PREFIX + name)

    override fun clear() {
        val keys = keys
        for (alias in keys.aliases().toList()) if (alias.startsWith(PREFIX)) keys.deleteEntry(alias)
    }
}
