package no.yggdrasil.wallpanel.net

import no.yggdrasil.wallpanel.core.AppRelease
import no.yggdrasil.wallpanel.core.ServerAddress
import no.yggdrasil.wallpanel.core.UpdateException
import no.yggdrasil.wallpanel.core.UpdateFault
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/** Fetches the app from the paired server, over the same checked connection as everything else. */
class AppDownload(private val timeoutMs: Int = 20_000, private val limitMs: Long = 10 * 60_000L) {
    /** Leaves a complete file with the right checksum, or nothing. */
    fun run(address: ServerAddress, authority: LocalAuthority?, session: String?, release: AppRelease, target: File) {
        val connection = try {
            ServerProbe.open(address, "api/wallpanel/apk", authority, session, timeoutMs)
        } catch (e: IOException) {
            throw UpdateException(UpdateFault.NETWORK, "No contact", e)
        }
        try {
            val status = connection.responseCode
            if (status != 200) throw UpdateException(UpdateFault.NETWORK, "HTTP $status")
            val hash = MessageDigest.getInstance("SHA-256")
            val deadline = System.nanoTime() + limitMs * 1_000_000
            var total = 0L
            connection.inputStream.use { input ->
                target.outputStream().use { output ->
                    val buffer = ByteArray(32 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        total += count
                        if (total > release.size) throw UpdateException(UpdateFault.DAMAGED, "Larger than announced")
                        if (System.nanoTime() > deadline) throw UpdateException(UpdateFault.NETWORK, "Too slow")
                        hash.update(buffer, 0, count)
                        output.write(buffer, 0, count)
                    }
                }
            }
            if (total < release.size) throw UpdateException(UpdateFault.NETWORK, "Interrupted after $total bytes")
            if (hash.digest().joinToString("") { "%02x".format(it) } != release.sha256) {
                throw UpdateException(UpdateFault.DAMAGED, "Wrong checksum")
            }
        } catch (e: UpdateException) {
            target.delete()
            throw e
        } catch (e: IOException) {
            target.delete()
            throw UpdateException(UpdateFault.NETWORK, "Interrupted: ${e.message}", e)
        } finally {
            connection.disconnect()
        }
    }
}
