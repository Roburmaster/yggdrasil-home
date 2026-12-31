package no.yggdrasil.wallpanel.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Remembers the pairing across restarts of the app, encrypted with a key that never leaves
 * Android's key store. The server decides how long it lasts. The dashboard keeps the key of a named
 * device itself, so forgetting has to reach its storage too.
 */
class SessionStore(context: Context, private val settings: Settings) {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)
    private var rejected: String? = null

    var current: String? = null
        private set

    /** False when the key store on this Android build does not work. The session then lives in memory only. */
    var secureStorage = true
        private set

    /** True until the dashboard's own copy is gone. Survives a restart, so it cannot be skipped. */
    val clearPage get() = prefs.getBoolean(CLEAR_PAGE, false)

    fun load() {
        if (!settings.keepSession) return forget()
        val stored = prefs.getString(KEY, null) ?: return
        try {
            val (iv, data) = stored.split(":").map { Base64.decode(it, Base64.NO_WRAP) }
            val cipher = Cipher.getInstance(TRANSFORM).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }
            current = String(cipher.doFinal(data)).takeIf(::valid)
        } catch (_: Exception) {
            secureStorage = false
            prefs.edit().remove(KEY).apply()
        }
    }

    /** Called with whatever the page holds in its session storage. */
    fun remember(session: String?) {
        if (clearPage || session == null || !valid(session) || session == rejected || session == current) return
        current = session
        if (!settings.keepSession) return
        try {
            val cipher = Cipher.getInstance(TRANSFORM).apply { init(Cipher.ENCRYPT_MODE, key()) }
            val data = cipher.doFinal(session.toByteArray())
            prefs.edit().putString(KEY, encode(cipher.iv) + ":" + encode(data)).apply()
            secureStorage = true
        } catch (_: Exception) {
            secureStorage = false
        }
    }

    /**
     * The server no longer accepts the session. The page may still hold it, so do not pick it up again.
     * The page's own copy stays: the dashboard may have replaced it with a newer key that works.
     */
    fun reject() {
        rejected = current
        current = null
        prefs.edit().remove(KEY).apply()
    }

    /** The user wants the pairing gone, here and in the page. */
    fun forget() {
        current = null
        prefs.edit().remove(KEY).putBoolean(CLEAR_PAGE, true).apply()
    }

    fun pageCleared() = prefs.edit().remove(CLEAR_PAGE).apply()

    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build(),
            )
        }.generateKey()
    }

    companion object {
        /** The name Yggdrasil Home uses in serverSync.ts. */
        const val PAGE_KEY = "yggdrasil_tablet_session"
        private const val KEY = "session"
        private const val CLEAR_PAGE = "clear_page"
        private const val ALIAS = "panel-session"
        private const val TRANSFORM = "AES/GCM/NoPadding"
        private val FORMAT = Regex("[0-9a-f]{64}")

        /** Strict, because the value is placed in a script. */
        fun valid(session: String) = FORMAT.matches(session)
    }
}
