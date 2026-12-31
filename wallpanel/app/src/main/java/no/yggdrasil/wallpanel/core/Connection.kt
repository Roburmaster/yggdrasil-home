package no.yggdrasil.wallpanel.core

import java.net.URI

/** Where Yggdrasil Home answers. Always HTTPS, as the add-on has no HTTP fallback. */
data class ServerAddress(val host: String, val port: Int) {
    val origin = "https://$host" + if (port == 443) "" else ":$port"
    val url = "$origin/"

    fun owns(other: String?): Boolean {
        val uri = runCatching { URI(other ?: return false) }.getOrNull() ?: return false
        return uri.scheme.equals("https", true) && uri.host.equals(host, true) &&
            (if (uri.port == -1) 443 else uri.port) == port
    }

    sealed interface Parsed
    data class Valid(val address: ServerAddress) : Parsed
    enum class Invalid : Parsed { EMPTY, INSECURE, MALFORMED }

    companion object {
        const val DEFAULT_PORT = 8099

        fun parse(input: String): Parsed {
            val text = input.trim()
            if (text.isEmpty()) return Invalid.EMPTY
            if (text.startsWith("http://", true)) return Invalid.INSECURE
            val full = if (text.contains("://")) text else "https://$text"
            val uri = runCatching { URI(full) }.getOrNull() ?: return Invalid.MALFORMED
            val host = uri.host
            if (!uri.scheme.equals("https", true) || host.isNullOrEmpty() || uri.userInfo != null) return Invalid.MALFORMED
            val port = if (uri.port == -1) DEFAULT_PORT else uri.port
            if (port !in 1..65535) return Invalid.MALFORMED
            return Valid(ServerAddress(host.lowercase(), port))
        }

        fun of(input: String) = (parse(input) as? Valid)?.address
    }
}

object Backoff {
    fun delay(failures: Int): Long = (3000L shl failures.coerceIn(0, 5)).coerceAtMost(60_000L)
}

enum class ProbeResult {
    OK, UNPAIRED, SERVER_ERROR, OFFLINE, UNTRUSTED, CLOCK;

    /** The server answered over a verified connection. */
    val answered get() = this == OK || this == UNPAIRED
}

/**
 * Decides when the page must be loaded again. The dashboard reconnects its own WebSocket, so a
 * page that has once been in contact is left alone. A page that started during an outage is
 * stuck on its own error screen and needs one reload.
 */
class RecoveryPolicy {
    enum class PageState { LOADING, LOADED, FAILED }

    var page = PageState.LOADING
        private set
    var failures = 0
        private set
    private var failedLoads = 0
    private var confirmed = false
    private var missed = false

    fun pageStarted() {
        page = PageState.LOADING
        confirmed = false
        missed = false
    }

    fun pageFinished() {
        if (page != PageState.LOADING) return
        page = PageState.LOADED
        failedLoads = 0
    }

    fun pageFailed() {
        if (page != PageState.FAILED) failedLoads++
        page = PageState.FAILED
    }

    /** Returns true when the page should be loaded again. */
    fun probed(result: ProbeResult): Boolean {
        if (!result.answered) {
            failures++
            missed = true
            return false
        }
        failures = 0
        val reload = page == PageState.FAILED || (page == PageState.LOADED && missed && !confirmed)
        if (page == PageState.LOADED) confirmed = true
        return reload
    }

    fun nextProbe(dark: Boolean): Long = when {
        failures > 0 || page == PageState.FAILED -> Backoff.delay(maxOf(failures, failedLoads))
        dark -> 300_000L
        else -> 60_000L
    }
}

/** Allows a few restarts within a period, so that a permanent fault does not become a loop. */
class RestartBudget(private val limit: Int, private val periodMs: Long, history: List<Long> = emptyList()) {
    private val times = history.toMutableList()
    val history: List<Long> get() = times

    fun allow(now: Long): Boolean {
        times.removeAll { it > now || now - it >= periodMs }
        if (times.size >= limit) return false
        times += now
        return true
    }
}

/** Camera drivers on old hardware fail in many ways. Try both APIs, then rest and try again. */
class CameraRetry(private val attemptsPerEngine: Int = 3, private val first: Engine = Engine.CAMERA2) {
    enum class Engine { CAMERA2, CAMERA1 }
    data class Attempt(val engine: Engine, val delayMs: Long)

    private var failures = 0
    private val second = if (first == Engine.CAMERA2) Engine.CAMERA1 else Engine.CAMERA2
    val engine get() = if (failures / attemptsPerEngine % 2 == 0) first else second
    /** Both APIs have failed. Something else must keep the screen usable. */
    val exhausted get() = failures >= attemptsPerEngine * 2

    fun failed(): Attempt {
        failures++
        val delay = if (exhausted) 60_000L else 1000L shl (failures % attemptsPerEngine)
        return Attempt(engine, delay)
    }

    fun succeeded() {
        // Stay on the engine that works.
        failures = if (engine == second) attemptsPerEngine else 0
    }
}
