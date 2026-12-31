package no.yggdrasil.wallpanel

import no.yggdrasil.wallpanel.core.AppRelease
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.core.ServerAddress
import no.yggdrasil.wallpanel.core.UpdateException
import no.yggdrasil.wallpanel.core.UpdateFault
import no.yggdrasil.wallpanel.net.AppDownload
import no.yggdrasil.wallpanel.net.LocalAuthority
import no.yggdrasil.wallpanel.net.ServerProbe
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.CertificateExpiredException
import java.util.Date
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLServerSocket
import kotlin.concurrent.thread

class LocalAuthorityTest {
    private val authority = LocalAuthority.parse(TestCertificates.household.root.encoded)
    private val other = LocalAuthority.parse(TestCertificates.local.root.encoded)
    private val leaf = TestCertificates.household.leaf
    private val today = Date(leaf.notBefore.time + 86_400_000)

    @Test fun `accepts the add-on's certificate for its address and its name`() {
        authority.verify(leaf, "10.0.0.10", today)
        authority.verify(leaf, "homeassistant.local", today)
    }

    @Test fun `refuses another address`() {
        for (host in listOf("10.0.0.11", "evil.local", "x.homeassistant.local", "local"))
            assertThrows(host, CertificateException::class.java) { authority.verify(leaf, host, today) }
    }

    @Test fun `refuses a certificate from another authority`() {
        assertThrows(Exception::class.java) { other.verify(leaf, "10.0.0.10", today) }
    }

    @Test fun `refuses an expired certificate`() {
        assertThrows(CertificateExpiredException::class.java) { authority.verify(leaf, "10.0.0.10", Date(leaf.notAfter.time + 1000)) }
    }

    @Test fun `refuses the authority itself as a server`() {
        assertThrows(CertificateException::class.java) { authority.verify(authority.certificate, "10.0.0.10", today) }
    }

    @Test fun `only an authority can be imported`() {
        assertThrows(CertificateException::class.java) { LocalAuthority.parse(leaf.encoded) }
        assertThrows(CertificateException::class.java) { LocalAuthority.parse("hello".toByteArray()) }
        assertThrows(CertificateException::class.java) { LocalAuthority.parse(ByteArray(0)) }
    }

    @Test fun `shows the fingerprint the way HA Setup does`() {
        assertTrue(authority.fingerprint.matches(Regex("([0-9A-F]{2}:){31}[0-9A-F]{2}")))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class TlsTest {
    private var server: SSLServerSocket? = null
    private var lastRequest = ""

    private fun serve(status: String, body: String, extra: String = "", announced: Int? = null): ServerAddress {
        val keys = TestCertificates.local.serverKeys
        val factory = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(keys, TestCertificates.PASSWORD.toCharArray()) }
        val socket = SSLContext.getInstance("TLS").apply { init(factory.keyManagers, null, null) }.serverSocketFactory.createServerSocket(0) as SSLServerSocket
        server = socket
        thread(isDaemon = true) {
            while (!socket.isClosed) runCatching {
                socket.accept().use { client ->
                    val reader = client.getInputStream().bufferedReader()
                    lastRequest = generateSequence { reader.readLine()?.takeIf { it.isNotEmpty() } }.joinToString("\n")
                    client.getOutputStream().write("HTTP/1.1 $status\r\n${extra}Content-Length: ${announced ?: body.length}\r\nConnection: close\r\n\r\n$body".toByteArray())
                }
            }.onFailure { if (!socket.isClosed) it.printStackTrace() }
        }
        return ServerAddress("127.0.0.1", socket.localPort)
    }

    @After fun close() {
        server?.close()
    }

    private val authority = LocalAuthority.parse(TestCertificates.local.root.encoded)
    private val session = "ab".repeat(32)

    @Test fun `reads the server's status with the session`() {
        val address = serve("200 OK", """{"serverMode":true,"version":"0.1.3"}""")
        val report = ServerProbe().run(address, authority, session, battery = "72; plugged=yes")
        assertTrue(lastRequest.contains("X-Yggdrasil-Battery: 72; plugged=yes", ignoreCase = true))
        assertEquals(report.detail, ProbeResult.OK, report.result)
        assertEquals("0.1.3", report.serverVersion)
        assertTrue(lastRequest.startsWith("GET /api/info "))
        assertTrue(lastRequest.contains("X-Yggdrasil-Session: $session", ignoreCase = true))
    }

    private fun release(body: String, size: Int = body.length) = AppRelease(9, "0.3.0",
        MessageDigest.getInstance("SHA-256").digest(body.toByteArray()).joinToString("") { "%02x".format(it) }, size.toLong())

    private fun download(address: ServerAddress, release: AppRelease, authority: LocalAuthority? = this.authority): Pair<UpdateFault?, File> {
        val file = File.createTempFile("wallpanel", ".apk").apply { deleteOnExit() }
        val fault = runCatching { AppDownload(3000).run(address, authority, session, release, file) }.exceptionOrNull()
        return (fault as UpdateException?)?.fault to file
    }

    @Test fun `reads which version of the app the server offers, and says which one runs here`() {
        val hash = "0".repeat(64)
        fun offer(json: String) = serve("200 OK", """{"serverMode":true,"wallpanel":$json}""")
            .let { ServerProbe().run(it, authority, session, "wallpanel/0.2.0; update=auto").release }.also { close() }
        assertEquals(AppRelease(9, "0.3.0", hash, 5, true),
            offer("""{"versionCode":9,"versionName":"0.3.0","size":5,"sha256":"$hash","requested":true}"""))
        assertTrue(lastRequest.contains("X-Yggdrasil-App: wallpanel/0.2.0; update=auto", ignoreCase = true))
        for (bad in listOf("null", "{}", "7", """{"versionCode":9,"versionName":"0.3.0","size":5,"sha256":"x"}""",
            """{"versionCode":9,"versionName":"0.3.0","size":99999999999,"sha256":"$hash"}"""))
            assertNull(bad, offer(bad))
    }

    @Test fun `downloads the app with the session and keeps only a complete, correct file`() {
        val address = serve("200 OK", "the app")
        val (fault, file) = download(address, release("the app"))
        assertNull(fault)
        assertEquals("the app", file.readText())
        assertTrue(lastRequest.startsWith("GET /api/wallpanel/apk "))
        assertTrue(lastRequest.contains("X-Yggdrasil-Session: $session", ignoreCase = true))
        for ((wrong, expected) in listOf(
            release("another") to UpdateFault.DAMAGED,
            release("the app", 3) to UpdateFault.DAMAGED,
            release("the app", 50) to UpdateFault.NETWORK,
        )) {
            val result = download(address, wrong)
            assertEquals(expected, result.first)
            assertFalse("nothing is left behind", result.second.exists())
        }
    }

    @Test fun `a broken download or a server without the app is reported`() {
        assertEquals(UpdateFault.NETWORK, download(serve("200 OK", "the", announced = 7), release("the app")).first)
        close()
        assertEquals(UpdateFault.NETWORK, download(serve("404 Not Found", ""), release("the app")).first)
        close()
        assertEquals(UpdateFault.NETWORK, download(serve("302 Found", "", "Location: https://evil.example/\r\n"), release("the app")).first)
        close()
        lastRequest = ""
        val address = serve("200 OK", "the app")
        assertEquals(UpdateFault.NETWORK, download(address, release("the app"), null).first)
        assertEquals("nothing is sent to a server it cannot verify", "", lastRequest)
    }

    @Test fun `tells unpaired, faulty and foreign servers apart`() {
        assertEquals(ProbeResult.UNPAIRED, ServerProbe().run(serve("401 Unauthorized", """{"ok":false}"""), authority, null).result)
        close()
        assertEquals(ProbeResult.SERVER_ERROR, ServerProbe().run(serve("503 Unavailable", ""), authority, null).result)
        close()
        assertEquals(ProbeResult.SERVER_ERROR, ServerProbe().run(serve("200 OK", "<html>router</html>"), authority, null).result)
        close()
        assertEquals(ProbeResult.SERVER_ERROR, ServerProbe().run(serve("302 Found", "", "Location: https://evil.example/\r\n"), authority, null).result)
    }

    @Test fun `never talks to a server it cannot verify`() {
        val address = serve("200 OK", """{"serverMode":true}""")
        val wrong = LocalAuthority.parse(TestCertificates.household.root.encoded)
        assertEquals(ProbeResult.UNTRUSTED, ServerProbe().run(address, null, session).result)
        assertEquals(ProbeResult.UNTRUSTED, ServerProbe().run(address, wrong, session).result)
        // Right authority, but the certificate is only for 127.0.0.1.
        assertEquals(ProbeResult.UNTRUSTED, ServerProbe().run(ServerAddress("localhost", address.port), authority, session).result)
        assertEquals("the session must not have been sent", "", lastRequest)
    }

    @Test fun `no answer is offline`() {
        val address = serve("200 OK", "")
        close()
        assertEquals(ProbeResult.OFFLINE, ServerProbe(1000).run(address, authority, null).result)
    }

    /** Set YGG_LIVE_PORT and YGG_LIVE_CA to run against a real, isolated Yggdrasil Home server. */
    @Test fun `talks to a real Yggdrasil Home server`() {
        val port = System.getenv("YGG_LIVE_PORT")?.toInt()
        assumeTrue(port != null)
        val ca = LocalAuthority.parse(File(System.getenv("YGG_LIVE_CA")).readBytes())
        val report = ServerProbe().run(ServerAddress("127.0.0.1", port!!), ca, null)
        assertEquals(report.detail, ProbeResult.UNPAIRED, report.result)
        assertNotNull(report.clockOffsetMs)
        assertEquals(ProbeResult.UNPAIRED, ServerProbe().run(ServerAddress("127.0.0.1", port), ca, session).result)
        assertEquals(ProbeResult.UNTRUSTED, ServerProbe().run(ServerAddress("127.0.0.1", port), authority, null).result)
    }
}
