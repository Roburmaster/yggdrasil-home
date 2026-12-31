package no.yggdrasil.wallpanel.net

import java.io.ByteArrayInputStream
import java.net.InetAddress
import java.security.MessageDigest
import java.security.cert.CertPathValidator
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.PKIXParameters
import java.security.cert.TrustAnchor
import java.security.cert.X509Certificate
import java.util.Date

/**
 * The household's own certificate authority, imported once from Yggdrasil Home. A server is
 * accepted only when this authority signed its certificate, the certificate is meant for the
 * configured address and it is valid today. Nothing is ever accepted because a check failed.
 */
class LocalAuthority private constructor(val certificate: X509Certificate) {
    val fingerprint: String = MessageDigest.getInstance("SHA-256").digest(certificate.encoded)
        .joinToString(":") { "%02X".format(it) }

    fun verify(leaf: X509Certificate, host: String, now: Date = Date()) {
        leaf.checkValidity(now)
        if (leaf.basicConstraints >= 0) throw CertificateException("Server certificate is an authority")
        if (leaf.extendedKeyUsage?.contains(SERVER_AUTH) != true) throw CertificateException("Not a server certificate")
        if (!coversHost(leaf, host)) throw CertificateException("Certificate is for another address")
        val path = CertificateFactory.getInstance("X.509").generateCertPath(listOf(leaf))
        val parameters = PKIXParameters(setOf(TrustAnchor(certificate, null))).apply {
            isRevocationEnabled = false
            date = now
        }
        certificate.checkValidity(now)
        CertPathValidator.getInstance("PKIX").validate(path, parameters)
    }

    companion object {
        private const val SERVER_AUTH = "1.3.6.1.5.5.7.3.1"
        const val MAX_BYTES = 64 * 1024

        /** Accepts DER or PEM. Refuses anything that is not a valid, self-signed authority. */
        fun parse(bytes: ByteArray): LocalAuthority {
            val certificate = try {
                CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(bytes)) as? X509Certificate
            } catch (e: Exception) {
                throw CertificateException("Unreadable certificate", e)
            } ?: throw CertificateException("Unreadable certificate")
            if (certificate.basicConstraints < 0) throw CertificateException("Not a certificate authority")
            try {
                certificate.verify(certificate.publicKey)
            } catch (e: Exception) {
                throw CertificateException("Not self-signed", e)
            }
            certificate.checkValidity()
            return LocalAuthority(certificate)
        }

        fun coversHost(leaf: X509Certificate, host: String): Boolean {
            val names = leaf.subjectAlternativeNames ?: return false
            val bare = host.removeSurrounding("[", "]")
            val isAddress = bare.contains(':') || bare.matches(Regex("\\d{1,3}(\\.\\d{1,3}){3}"))
            return names.any { entry ->
                val value = entry[1] as? String ?: return@any false
                when {
                    isAddress -> entry[0] == 7 && sameAddress(value, bare)
                    entry[0] != 2 -> false
                    value.startsWith("*.") ->
                        host.contains('.') && host.substringAfter('.').equals(value.drop(2), true)
                    else -> value.equals(host, true)
                }
            }
        }

        // Both are literal addresses, so this never asks a name server.
        private fun sameAddress(a: String, b: String) =
            runCatching { InetAddress.getByName(a) == InetAddress.getByName(b) }.getOrDefault(false)
    }
}
