package no.yggdrasil.wallpanel.core

import org.json.JSONObject

/** The version of this app that the add-on brings along. */
data class AppRelease(
    val versionCode: Long,
    val versionName: String,
    val sha256: String,
    val size: Long,
    /** An administrator has asked this tablet to update now. */
    val requested: Boolean = false,
) {
    companion object {
        const val MAX_BYTES = 50L * 1024 * 1024
        private val HASH = Regex("[0-9a-f]{64}")
        private val NAME = Regex("\\d{1,4}(\\.\\d{1,4}){1,3}")

        /** Null for an add-on without the app, and for anything that does not look right. */
        fun parse(info: JSONObject?): AppRelease? {
            val json = info?.optJSONObject("wallpanel") ?: return null
            return AppRelease(
                json.optLong("versionCode"), json.optString("versionName"), json.optString("sha256"),
                json.optLong("size"), json.optBoolean("requested"),
            ).takeIf { it.versionCode > 0 && it.size in 1..MAX_BYTES && HASH.matches(it.sha256) && NAME.matches(it.versionName) }
        }
    }
}

/** [counts]: trying again is unlikely to help, so stop after a few times. */
enum class UpdateFault(val counts: Boolean) {
    STORAGE(false), NETWORK(false), DECLINED(false), DAMAGED(true), WRONG_APP(true), REFUSED(true),
}

class UpdateException(val fault: UpdateFault, message: String, cause: Throwable? = null) : Exception(message, cause)

/** What went wrong earlier with one version. A new version starts over. */
data class UpdateHistory(val versionCode: Long = 0, val failures: Int = 0, val at: Long = 0, val needsPerson: Boolean = false) {
    fun failed(version: Long, fault: UpdateFault, now: Long): UpdateHistory {
        val base = of(version)
        return base.copy(failures = base.failures + if (fault.counts) 1 else 0, at = now)
    }

    /** Android wants someone to confirm, so there is no point in trying alone. */
    fun wantsPerson(version: Long) = of(version).copy(needsPerson = true)

    fun of(version: Long) = if (version == versionCode) this else UpdateHistory(version)
    fun gaveUp(version: Long) = of(version).failures >= MAX_FAILURES
    fun mayTryAlone(version: Long, now: Long) =
        of(version).let { !gaveUp(version) && !it.needsPerson && (it.at == 0L || now - it.at !in 0 until PAUSE_MS) }

    fun encode() = "$versionCode,$failures,$at,$needsPerson"

    companion object {
        const val MAX_FAILURES = 3
        const val PAUSE_MS = 3_600_000L

        fun decode(text: String): UpdateHistory {
            val parts = text.split(",")
            if (parts.size != 4) return UpdateHistory()
            return UpdateHistory(parts[0].toLongOrNull() ?: 0, parts[1].toIntOrNull() ?: 0, parts[2].toLongOrNull() ?: 0, parts[3] == "true")
        }
    }
}

/** An update ends the app for a few seconds. Only do that when nobody is using the panel. */
object UpdateMoment {
    private const val AFTER_TOUCH = 2 * 60_000L
    private const val AFTER_ANYONE = 30 * 60_000L

    /** Movement in the room does not hold back an update that an administrator is waiting for. A touch does. */
    fun isQuiet(dark: Boolean, sinceTouch: Long, sinceMotion: Long, requested: Boolean) = when {
        dark -> true
        requested -> sinceTouch >= AFTER_TOUCH
        else -> minOf(sinceTouch, sinceMotion) >= AFTER_ANYONE
    }
}
