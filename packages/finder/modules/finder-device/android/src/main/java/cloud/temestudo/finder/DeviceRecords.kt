package cloud.temestudo.finder

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.io.IOException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal const val DEPARTURES = 10
internal const val VIEWING_EDITS = 9
private const val DEVICE_FILE = "finder_device"
private const val DEVICE_KEY = "${DEVICE_FILE}_$ORIGIN"
private const val KEYSTORE = "AndroidKeyStore"

// All FinderStore instances in the app share the same file and key. Serialize
// first use so a second activity cannot replace a key the first one just made.
private val deviceLock = Any()

// A missing key (cleared app data, restored backup) gets a new one: the old
// records stop opening, and pairing again overwrites them.
private fun deviceKey(): SecretKey = synchronized(deviceLock) {
    val keys = KeyStore.getInstance(KEYSTORE)
    keys.load(null)
    val existing = keys.getKey(DEVICE_KEY, null)
    if (existing is SecretKey) return@synchronized existing

    val usage = KeyProperties.PURPOSE_DECRYPT or KeyProperties.PURPOSE_ENCRYPT
    val policy = KeyGenParameterSpec.Builder(DEVICE_KEY, usage)
        .setKeySize(256)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .build()
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
    generator.init(policy)
    generator.generateKey()
}

/** Finder 1085 disk format. Authenticate the origin and slot as well as the
 * ciphertext so records cannot be moved between profiles or environments. */
private class RecordSlot(number: Int) {
    val name = "profile.$number"
    private val identity = "$DEVICE_KEY:$name".encodeToByteArray()
    private val aes = Cipher.getInstance("AES/GCM/NoPadding")

    fun open(record: String, key: SecretKey): String {
        val separator = record.indexOf('.')
        require(separator in 1 until record.lastIndex)
        val nonce = Base64.decode(record.substring(0, separator), Base64.NO_WRAP)
        require(nonce.size == 12)
        val payload = Base64.decode(record.substring(separator + 1), Base64.NO_WRAP)
        aes.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, nonce))
        aes.updateAAD(identity)
        return aes.doFinal(payload).decodeToString(throwOnInvalidSequence = true)
    }

    fun seal(text: String, key: SecretKey): String {
        aes.init(Cipher.ENCRYPT_MODE, key)
        aes.updateAAD(identity)
        val payload = aes.doFinal(text.encodeToByteArray())
        return listOf(aes.iv, payload).joinToString(".") { Base64.encodeToString(it, Base64.NO_WRAP) }
    }
}

internal class DeviceRecords(context: Context, private val testKey: ((String) -> SecretKey)? = null) {
    private val file = context.getSharedPreferences(DEVICE_FILE, Context.MODE_PRIVATE)

    private fun key() = testKey?.invoke(DEVICE_KEY) ?: deviceKey()

    fun read(slot: Int): String? = synchronized(deviceLock) {
        val field = RecordSlot(slot)
        file.getString(field.name, null)?.let { field.open(it, key()) }
    }

    private fun update(change: SharedPreferences.Editor.() -> Unit) = synchronized(deviceLock) {
        val edit = file.edit()
        edit.change()
        if (!edit.commit()) throw IOException("Finder device record update failed")
    }

    fun write(slot: Int, value: String?) = update {
        val field = RecordSlot(slot)
        if (value == null) remove(field.name)
        else putString(field.name, field.seal(value, key()))
    }

    fun clear() = update {
        // Leaving a Casa must preserve independent personal edits, even after expiry, and who had a PIN there.
        val retained = setOf(RecordSlot(EDIT_SLOT).name, RecordSlot(VIEWING_EDITS).name, RecordSlot(DEPARTURES).name, RecordSlot(PIN_MARKS).name)
        for (name in file.all.keys) if (name !in retained) remove(name)
    }
}
