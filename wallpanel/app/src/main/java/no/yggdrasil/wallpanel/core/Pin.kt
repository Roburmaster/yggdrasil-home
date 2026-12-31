package no.yggdrasil.wallpanel.core

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

object Pin {
    private const val ROUNDS = 60_000
    val FORMAT = Regex("\\d{4,10}")

    fun hash(pin: String, salt: ByteArray = ByteArray(16).also(SecureRandom()::nextBytes)): String =
        hex(salt) + ":" + hex(derive(pin, salt))

    fun matches(pin: String, stored: String): Boolean {
        val parts = stored.split(":")
        if (parts.size != 2) return false
        return MessageDigest.isEqual(unhex(parts[1]), derive(pin, unhex(parts[0])))
    }

    private fun derive(pin: String, salt: ByteArray): ByteArray {
        val spec = PBEKeySpec(pin.toCharArray(), salt, ROUNDS, 256)
        return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
    }

    fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }
    fun unhex(text: String) = ByteArray(text.length / 2) { text.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}

/** Five tries, then a growing wait. Times are wall clock so that a restart does not reset them. */
data class PinAttempts(val failures: Int = 0, val lockedUntil: Long = 0) {
    fun waitMs(now: Long) = (lockedUntil - now).coerceIn(0, MAX_WAIT)

    fun failed(now: Long): PinAttempts {
        val count = failures + 1
        if (count < FREE_TRIES) return PinAttempts(count, 0)
        return PinAttempts(count, now + (30_000L shl (count - FREE_TRIES).coerceAtMost(5)).coerceAtMost(MAX_WAIT))
    }

    private companion object {
        const val FREE_TRIES = 5
        const val MAX_WAIT = 900_000L
    }
}
