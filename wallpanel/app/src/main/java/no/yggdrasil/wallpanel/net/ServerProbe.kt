package no.yggdrasil.wallpanel.net

import android.annotation.SuppressLint
import no.yggdrasil.wallpanel.core.AppRelease
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.core.ServerAddress
import org.json.JSONObject
import java.net.URL
import java.security.KeyStore
import java.security.cert.CertificateExpiredException
import java.security.cert.CertificateNotYetValidException
import java.security.cert.X509Certificate
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.TrustManager
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

data class ProbeReport(
    val result: ProbeResult,
    val latencyMs: Long = 0,
    val serverVersion: String? = null,
    /** Server clock minus tablet clock. */
    val clockOffsetMs: Long? = null,
    val detail: String? = null,
    /** The version of this app that the server offers. */
    val release: AppRelease? = null,
)

/** Asks the add-on for its status, exactly as the dashboard itself does at startup. */
class ServerProbe(private val timeoutMs: Int = 8000) {
    /** [app] and [battery] tell the server about this app and the tablet. */
    fun run(address: ServerAddress, authority: LocalAuthority?, session: String?, app: String? = null, battery: String? = null): ProbeReport {
        val started = System.nanoTime()
        var connection: HttpsURLConnection? = null
        return try {
            connection = open(address, "api/info", authority, session, timeoutMs).apply {
                app?.let { setRequestProperty("X-Yggdrasil-App", it) }
                battery?.let { setRequestProperty("X-Yggdrasil-Battery", it) }
            }
            val status = connection.responseCode
            val offset = connection.date.takeIf { it > 0 }?.let { it - System.currentTimeMillis() }
            val body = if (status == 200) connection.inputStream.bufferedReader().use { it.readText() } else null
            val info = body?.let { runCatching { JSONObject(it) }.getOrNull() }
            val result = when {
                status == 401 -> ProbeResult.UNPAIRED
                status == 200 && info?.optBoolean("serverMode") == true -> ProbeResult.OK
                else -> ProbeResult.SERVER_ERROR
            }
            ProbeReport(result, (System.nanoTime() - started) / 1_000_000, info?.optString("version"), offset, "HTTP $status", AppRelease.parse(info))
        } catch (e: SSLException) {
            ProbeReport(if (isClockProblem(e)) ProbeResult.CLOCK else ProbeResult.UNTRUSTED, detail = root(e))
        } catch (e: Exception) {
            ProbeReport(ProbeResult.OFFLINE, detail = root(e))
        } finally {
            connection?.disconnect()
        }
    }

    companion object {
        /** Every request the app makes itself goes through here, so they all check the server the same way. */
        fun open(address: ServerAddress, path: String, authority: LocalAuthority?, session: String?, timeoutMs: Int) =
            (URL(address.url + path).openConnection() as HttpsURLConnection).apply {
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = false
                useCaches = false
                authority?.let { sslSocketFactory = socketFactory(it, address.host) }
                session?.let { setRequestProperty("X-Yggdrasil-Session", it) }
            }

        private fun causes(e: Throwable) = generateSequence(e) { it.cause }.take(10)
        fun isClockProblem(e: Throwable) =
            causes(e).any { it is CertificateExpiredException || it is CertificateNotYetValidException }

        private fun root(e: Throwable) = causes(e).last().let { it.javaClass.simpleName + ": " + it.message }

        /** The imported authority first, then the authorities Android itself trusts. */
        private fun socketFactory(authority: LocalAuthority, host: String) =
            SSLContext.getInstance("TLS").apply { init(null, arrayOf<TrustManager>(HouseholdTrust(authority, host)), null) }.socketFactory
    }

    @SuppressLint("CustomX509TrustManager") // Stricter than the default for the household's own authority.
    private class HouseholdTrust(private val authority: LocalAuthority, private val host: String) : X509TrustManager {
        private val system = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
            .apply { init(null as KeyStore?) }.trustManagers.filterIsInstance<X509TrustManager>().first()

        override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
            try {
                authority.verify(chain[0], host)
            } catch (household: Exception) {
                try {
                    system.checkServerTrusted(chain, authType)
                } catch (_: Exception) {
                    throw household as? java.security.cert.CertificateException
                        ?: java.security.cert.CertificateException(household)
                }
            }
        }

        override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) =
            throw java.security.cert.CertificateException("Not used")

        override fun getAcceptedIssuers(): Array<X509Certificate> = arrayOf(authority.certificate)
    }
}
