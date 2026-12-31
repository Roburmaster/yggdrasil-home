package no.yggdrasil.wallpanel

import java.io.File
import java.nio.file.Files
import java.security.KeyStore
import java.security.cert.X509Certificate

/** Two household authorities, made with the JDK's keytool for each run. No key is ever stored in the repository. */
object TestCertificates {
    const val PASSWORD = "test-only"
    private val folder = Files.createTempDirectory("wallpanel-tls").toFile().apply { deleteOnExit() }

    val household = authority("household", "san=ip:10.0.0.10,dns:homeassistant.local")
    val local = authority("local", "san=ip:127.0.0.1")

    class Authority(store: KeyStore) {
        val root = store.getCertificate("ca") as X509Certificate
        val leaf = store.getCertificate("server") as X509Certificate
        /** Only the server's own key, as on a real server. */
        val serverKeys = store.apply { deleteEntry("ca") }
    }

    private fun authority(name: String, names: String): Authority {
        val file = File(folder, "$name.p12").apply { deleteOnExit() }
        fun make(vararg arguments: String) {
            val tool = File(System.getProperty("java.home"), "bin/keytool").path
            val process = ProcessBuilder(
                tool, "-genkeypair", "-keystore", file.path, "-storetype", "PKCS12", "-storepass", PASSWORD,
                "-keyalg", "EC", "-groupname", "secp256r1", *arguments,
            ).redirectErrorStream(true).start()
            val output = process.inputStream.bufferedReader().readText()
            check(process.waitFor() == 0) { output }
        }
        make("-alias", "ca", "-dname", "CN=$name", "-validity", "3650", "-ext", "bc:critical=ca:true", "-ext", "ku:critical=keyCertSign")
        make("-alias", "server", "-dname", "CN=server", "-validity", "90", "-signer", "ca", "-ext", names, "-ext", "eku=serverAuth")
        return Authority(KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, PASSWORD.toCharArray()) } })
    }
}
