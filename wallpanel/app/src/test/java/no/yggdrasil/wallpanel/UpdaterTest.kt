package no.yggdrasil.wallpanel

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.content.pm.Signature
import android.os.Looper
import no.yggdrasil.wallpanel.core.AppRelease
import no.yggdrasil.wallpanel.core.UpdateException
import no.yggdrasil.wallpanel.core.UpdateFault
import no.yggdrasil.wallpanel.core.UpdateHistory
import no.yggdrasil.wallpanel.core.UpdateMoment
import no.yggdrasil.wallpanel.data.Settings
import no.yggdrasil.wallpanel.system.Updater
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.util.concurrent.Executors

class UpdateRulesTest {
    @Test fun `waits until nobody uses the panel`() {
        val minute = 60_000L
        assertTrue(UpdateMoment.isQuiet(true, 0, 0, false))
        assertFalse(UpdateMoment.isQuiet(false, 29 * minute, 60 * minute, false))
        assertFalse("someone is in the room", UpdateMoment.isQuiet(false, 60 * minute, 0, false))
        assertTrue(UpdateMoment.isQuiet(false, 30 * minute, 30 * minute, false))
        assertTrue("an administrator is waiting", UpdateMoment.isQuiet(false, 2 * minute, 0, true))
        assertFalse(UpdateMoment.isQuiet(false, minute, 60 * minute, true))
    }

    @Test fun `gives up on a version that keeps failing, but not on the next one`() {
        var history = UpdateHistory()
        assertTrue(history.mayTryAlone(9, 1000))
        history = history.failed(9, UpdateFault.NETWORK, 1000)
        assertFalse(history.mayTryAlone(9, 2000))
        assertTrue(history.mayTryAlone(9, 1000 + UpdateHistory.PAUSE_MS))
        assertTrue("a clock that was set back does not block it", history.mayTryAlone(9, 500))
        repeat(9) { history = history.failed(9, UpdateFault.NETWORK, 1000) }
        assertFalse(history.gaveUp(9))
        repeat(3) { history = history.failed(9, UpdateFault.DAMAGED, 1000) }
        assertTrue(history.gaveUp(9))
        assertFalse(history.mayTryAlone(9, Long.MAX_VALUE))
        assertTrue(history.mayTryAlone(10, 1001))
        assertEquals(history, UpdateHistory.decode(history.encode()))
        assertFalse(history.wantsPerson(10).mayTryAlone(10, 0))
        for (bad in listOf("", "x", "a,b,c,d")) assertEquals(UpdateHistory(), UpdateHistory.decode(bad))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class UpdaterTest {
    private val app = RuntimeEnvironment.getApplication() as PanelApp
    /** The app has an updater of its own, which empties its folder when it starts. These tests use another folder. */
    private val context = object : ContextWrapper(app) {
        override fun getCacheDir() = File(app.cacheDir, "test").apply { mkdirs() }
    }
    private val packages = shadowOf(app.packageManager)
    private val installer = app.packageManager.packageInstaller
    private val settings = Settings(app)
    private var offer: AppRelease? = AppRelease(9, "0.3.0", "0".repeat(64), 7)
    private var restarts = true
    private var quiet = true
    private var error: UpdateException? = null
    private var fetched = 0
    private val ours = Signature("abcd")
    private val worker = Executors.newSingleThreadExecutor()

    @Before fun allowed() = packages.setCanRequestPackageInstalls(true)

    private fun updater() = Updater(context, settings, { offer }, { restarts }, { quiet }, { _, file ->
        fetched++
        error?.let { throw it }
        file.writeText("the app")
    }, installed = 8, worker = worker)

    /** Lets the worker and the main thread take turns until each step of an update is done, however slow the computer is. */
    private fun settle() = repeat(4) {
        worker.submit {}.get()
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Suppress("DEPRECATION")
    private fun downloaded(version: Long = 9, name: String = app.packageName, signature: Signature = ours) {
        packages.getInternalMutablePackageInfo(app.packageName).signatures = arrayOf(ours)
        packages.setPackageArchiveInfo(File(context.cacheDir, "update/wallpanel.apk").path, PackageInfo().apply {
            packageName = name
            longVersionCode = version
            signatures = arrayOf(signature)
        })
    }

    private fun Updater.answer(status: Int, dialog: Intent? = null) =
        answered(installer.mySessions.last().sessionId, status, "test", dialog)

    @Test fun `updates alone when the panel is quiet`() {
        downloaded()
        val updater = updater()
        quiet = false
        updater.tick()
        assertEquals(Updater.Step.IDLE, updater.step)
        quiet = true
        updater.tick()
        settle()
        assertEquals(Updater.Step.INSTALLING, updater.step)
        assertEquals(1, installer.mySessions.size)
        assertEquals(app.packageName, installer.mySessions[0].appPackageName)
        // The app ends here. The next process knows what happened.
        assertEquals(9L, settings.updateTarget)
        assertFalse(Updater(context, settings, { null }, { true }, { true }, { _, _ -> }, installed = 8).justUpdated)
        settings.updateTarget = 9
        assertTrue(Updater(context, settings, { null }, { true }, { true }, { _, _ -> }, installed = 9).justUpdated)
        assertEquals(0L, settings.updateTarget)
    }

    @Test fun `does nothing alone when the panel could not come back, or the user has said no`() {
        downloaded()
        val updater = updater()
        restarts = false
        updater.tick()
        assertTrue(updater.report().endsWith("update=manual"))
        restarts = true
        settings.autoUpdate = false
        updater.tick()
        settle()
        assertEquals(0, fetched)
        assertTrue(updater.report().endsWith("update=auto"))
        // An administrator can still ask for it.
        offer = offer!!.copy(requested = true)
        updater.tick()
        settle()
        assertEquals(1, installer.mySessions.size)
    }

    @Test fun `waits for someone until Android lets the app install, except as device owner`() {
        downloaded()
        packages.setCanRequestPackageInstalls(false)
        val updater = updater()
        updater.tick()
        settle()
        assertEquals(0, fetched)
        assertTrue(updater.report().endsWith("update=manual"))
        shadowOf(app.getSystemService(DevicePolicyManager::class.java)).setDeviceOwner(ComponentName(app, "Admin"))
        assertTrue(updater.report().endsWith("update=auto"))
    }

    @Test @Config(sdk = [30]) fun `Android 11 always needs someone at the tablet`() {
        val updater = updater()
        updater.tick()
        settle()
        assertEquals(0, fetched)
        assertTrue(updater.report().endsWith("update=manual"))
    }

    @Test fun `someone who arrives during the download is left alone`() {
        downloaded()
        val updater = updater()
        updater.tick()
        quiet = false
        settle()
        assertEquals(Updater.Step.IDLE, updater.step)
        assertNull(updater.fault)
        assertEquals(0, installer.mySessions.size)
    }

    @Test fun `ignores the same and older versions, and servers without the app`() {
        val updater = updater()
        for (none in listOf(null, offer!!.copy(versionCode = 8), offer!!.copy(versionCode = 7))) {
            offer = none
            assertNull(updater.available)
            updater.start(true)
            updater.tick()
        }
        settle()
        assertEquals(0, fetched)
    }

    @Test fun `installs nothing but a newer version of itself with the same key`() {
        for (wrong in listOf({ downloaded(name = "org.other") }, { downloaded(version = 10) }, { downloaded(signature = Signature("ffff")) })) {
            wrong()
            val updater = updater()
            updater.start(true)
            settle()
            assertEquals(UpdateFault.WRONG_APP, updater.fault)
            assertEquals(0, installer.mySessions.size)
        }
        assertTrue(updater().report().endsWith("update=failed"))
        assertFalse(File(context.cacheDir, "update/wallpanel.apk").exists())
    }

    @Test fun `an interrupted download is tried again later`() {
        downloaded()
        error = UpdateException(UpdateFault.NETWORK, "test")
        val updater = updater()
        updater.tick()
        settle()
        assertEquals(UpdateFault.NETWORK, updater.fault)
        updater.tick()
        settle()
        assertEquals("not again at once", 1, fetched)
        error = null
        updater.start(true)
        settle()
        assertEquals(Updater.Step.INSTALLING, updater.step)
        assertNull(updater.fault)
    }

    @Test fun `shows Android's question only when someone is there`() {
        downloaded()
        val question = Intent("test")
        val updater = updater()
        updater.start(true)
        settle()
        updater.answered(-5, PackageInstaller.STATUS_FAILURE_ABORTED, "an old session", null)
        updater.answer(PackageInstaller.STATUS_PENDING_USER_ACTION, question)
        assertEquals(Updater.Step.CONFIRM, updater.step)
        assertEquals(question, updater.takeConfirmation())
        assertNull(updater.takeConfirmation())
        updater.answer(PackageInstaller.STATUS_FAILURE_ABORTED)
        assertEquals(UpdateFault.DECLINED, updater.fault)

        settings.updateHistory = UpdateHistory()
        updater.tick()
        settle()
        updater.answer(PackageInstaller.STATUS_PENDING_USER_ACTION, question)
        assertNull(updater.takeConfirmation())
        assertEquals(Updater.Step.IDLE, updater.step)
        assertTrue(updater.report().endsWith("update=manual"))
        val before = fetched
        updater.tick()
        settle()
        assertEquals(before, fetched)
    }

    @Test fun `a refused installation is reported`() {
        downloaded()
        val updater = updater()
        updater.start(true)
        settle()
        updater.answer(PackageInstaller.STATUS_FAILURE_CONFLICT)
        assertEquals(UpdateFault.REFUSED, updater.fault)
        assertEquals(0L, settings.updateTarget)
        assertNotNull(updater.available)
    }
}
