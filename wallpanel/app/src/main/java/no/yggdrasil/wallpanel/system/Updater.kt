package no.yggdrasil.wallpanel.system

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import no.yggdrasil.wallpanel.BuildConfig
import no.yggdrasil.wallpanel.core.AppRelease
import no.yggdrasil.wallpanel.core.UpdateException
import no.yggdrasil.wallpanel.core.UpdateFault
import no.yggdrasil.wallpanel.core.UpdateHistory
import no.yggdrasil.wallpanel.data.Settings
import no.yggdrasil.wallpanel.panel
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Updates the app with the version the add-on brings along. From Android 12 an app may update itself
 * without asking, once someone has allowed it to install apps. When Android wants a confirmation anyway,
 * or cannot open the panel again afterwards, the update waits for someone at the tablet.
 */
class Updater(
    private val context: Context,
    private val settings: Settings,
    /** What the server offered the last time it answered. */
    private val offer: () -> AppRelease?,
    /** The panel can open itself again after the app has been replaced. */
    private val canRestart: () -> Boolean,
    /** Nobody is using the panel. The argument tells whether an administrator has asked for the update. */
    private val quiet: (Boolean) -> Boolean,
    private val fetch: (AppRelease, File) -> Unit,
    private val installed: Long = BuildConfig.VERSION_CODE.toLong(),
    private val worker: ExecutorService = Executors.newSingleThreadExecutor(),
) {
    enum class Step { IDLE, DOWNLOADING, INSTALLING, CONFIRM }

    var step = Step.IDLE
        private set
    var fault: UpdateFault? = null
        private set
    /** This process is the first one after an update that the app started itself. */
    val justUpdated: Boolean

    private val handler = Handler(Looper.getMainLooper())
    private val installer = context.packageManager.packageInstaller
    private val folder = File(context.cacheDir, "update")
    private var attended = false
    private var version = 0L
    private var confirmation: Intent? = null
    private var committedAt = 0L
    @Volatile private var sessionId = NO_SESSION

    init {
        val target = settings.updateTarget
        justUpdated = target in 1..installed
        if (target > 0) {
            settings.updateTarget = 0
            PanelLog.add(if (justUpdated) "Updated to ${BuildConfig.VERSION_NAME}" else "An update did not finish")
        }
        worker.execute { folder.deleteRecursively() }
    }

    val available get() = offer()?.takeIf { it.versionCode > installed }
    /** Android asks every time until someone has allowed this app to install apps. A device owner is exempt. */
    val mayInstall get() = context.packageManager.canRequestPackageInstalls() ||
        context.getSystemService(DevicePolicyManager::class.java).isDeviceOwnerApp(context.packageName)
    val canInstallAlone get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && mayInstall && canRestart()

    /** Tells the server which version runs here, and whether an administrator can update it from HA Setup. */
    fun report(): String {
        val next = available?.versionCode ?: 0
        val history = settings.updateHistory
        val ability = when {
            next > 0 && history.gaveUp(next) -> "failed"
            !canInstallAlone || (next > 0 && history.of(next).needsPerson) -> "manual"
            else -> "auto"
        }
        return "wallpanel/${BuildConfig.VERSION_NAME}; update=$ability"
    }

    /** Called every second. */
    fun tick() {
        if (step == Step.INSTALLING && SystemClock.elapsedRealtime() - committedAt > INSTALL_TIMEOUT) {
            return failed(UpdateException(UpdateFault.REFUSED, "Android did not answer"))
        }
        if (step != Step.IDLE) return
        val release = available ?: return
        if (!release.requested && !settings.autoUpdate) return
        if (!quiet(release.requested) || !settings.updateHistory.mayTryAlone(release.versionCode, System.currentTimeMillis())) return
        if (canInstallAlone) start(false)
    }

    /** [byUser]: someone is in the settings and can confirm if Android asks. */
    fun start(byUser: Boolean) {
        val release = available ?: return
        if (step == Step.DOWNLOADING || step == Step.INSTALLING) return
        attended = byUser
        version = release.versionCode
        fault = null
        confirmation = null
        step = Step.DOWNLOADING
        PanelLog.add("Downloading version ${release.versionName}")
        background({
            val file = File(folder.apply { mkdirs() }, "wallpanel.apk")
            if (folder.usableSpace < release.size * 4 + SPARE_BYTES) throw UpdateException(UpdateFault.STORAGE, "Too little storage")
            fetch(release, file)
            check(file, release)
            file
        }) { file ->
            if (!byUser && !quiet(release.requested)) {
                // Someone came while it was downloading. Try again when they have left.
                step = Step.IDLE
            } else {
                step = Step.INSTALLING
                committedAt = SystemClock.elapsedRealtime()
                background({ install(file, release) }) {}
            }
        }
    }

    /** The dialog Android wants to show, once. */
    fun takeConfirmation(): Intent? = confirmation.also { confirmation = null }

    private fun <T> background(work: () -> T, done: (T) -> Unit) = worker.execute {
        try {
            val result = work()
            handler.post { done(result) }
        } catch (e: UpdateException) {
            handler.post { failed(e) }
        } catch (e: Exception) {
            handler.post { failed(UpdateException(UpdateFault.REFUSED, e.toString(), e)) }
        }
    }

    private fun failed(error: UpdateException) {
        PanelLog.add("Update failed: ${error.fault} ${error.message}")
        sessionId = NO_SESSION
        settings.updateTarget = 0
        settings.updateHistory = settings.updateHistory.failed(version, error.fault, System.currentTimeMillis())
        fault = error.fault
        step = Step.IDLE
        worker.execute { folder.deleteRecursively() }
    }

    /** Android checks the signature too. Checking first gives a clear answer, and never leaves it to a dialog. */
    @Suppress("DEPRECATION")
    private fun check(file: File, release: AppRelease) {
        val packages = context.packageManager
        // Some Android versions only fill in the older field for a file.
        val flags = PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
        val found = packages.getPackageArchiveInfo(file.path, flags)
            ?: throw UpdateException(UpdateFault.DAMAGED, "Not an app")
        val own = packages.getPackageInfo(context.packageName, flags)
        when {
            found.packageName != context.packageName -> throw UpdateException(UpdateFault.WRONG_APP, "Another app: ${found.packageName}")
            found.longVersionCode != release.versionCode || found.longVersionCode <= installed ->
                throw UpdateException(UpdateFault.WRONG_APP, "Unexpected version ${found.longVersionCode}")
            signers(found).isEmpty() || signers(found) != signers(own) -> throw UpdateException(UpdateFault.WRONG_APP, "Signed with another key")
        }
    }

    @Suppress("DEPRECATION")
    private fun signers(info: PackageInfo) =
        (info.signingInfo?.apkContentsSigners?.takeIf { it.isNotEmpty() } ?: info.signatures).orEmpty().toSet()

    @SuppressLint("RequestInstallPackagesPolicy") // Installs only this app itself, and is not on Google Play.
    private fun install(file: File, release: AppRelease) {
        installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
        val parameters = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(release.size)
            setInstallReason(PackageManager.INSTALL_REASON_USER)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
            }
        }
        val id = installer.createSession(parameters)
        sessionId = id
        try {
            installer.openSession(id).use { session ->
                session.openWrite("wallpanel", 0, release.size).use { output ->
                    file.inputStream().use { it.copyTo(output) }
                    session.fsync(output)
                }
                // Android fills in the answer, so the intent must be mutable. It names its receiver.
                val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                val answer = PendingIntent.getBroadcast(
                    context, id, Intent(context, UpdateReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or mutable,
                )
                // The app may be gone a moment after the next line.
                settings.updateTarget = release.versionCode
                session.commit(answer.intentSender)
            }
        } catch (e: Exception) {
            runCatching { installer.abandonSession(id) }
            throw e
        }
    }

    fun answered(session: Int, status: Int, message: String?, dialog: Intent?) {
        // Sessions that were replaced also answer.
        if (session == NO_SESSION || session != sessionId) return
        when (status) {
            PackageInstaller.STATUS_SUCCESS -> Unit
            PackageInstaller.STATUS_PENDING_USER_ACTION -> when {
                dialog != null && attended -> {
                    confirmation = dialog
                    step = Step.CONFIRM
                }
                else -> {
                    PanelLog.add("Android wants the update confirmed on the tablet")
                    sessionId = NO_SESSION
                    settings.updateTarget = 0
                    settings.updateHistory = settings.updateHistory.wantsPerson(version)
                    step = Step.IDLE
                    runCatching { installer.abandonSession(session) }
                }
            }
            PackageInstaller.STATUS_FAILURE_ABORTED -> failed(UpdateException(UpdateFault.DECLINED, message.orEmpty()))
            PackageInstaller.STATUS_FAILURE_STORAGE -> failed(UpdateException(UpdateFault.STORAGE, message.orEmpty()))
            else -> failed(UpdateException(UpdateFault.REFUSED, "$status ${message.orEmpty()}"))
        }
    }

    private companion object {
        const val NO_SESSION = -1
        const val SPARE_BYTES = 50L * 1024 * 1024
        const val INSTALL_TIMEOUT = 5 * 60_000L
    }
}

/** Android's answer to an installation. Not exported, so only Android can send it. */
class UpdateReceiver : BroadcastReceiver() {
    @Suppress("DEPRECATION") // The typed version is faulty on Android 13.
    override fun onReceive(context: Context, intent: Intent) = context.panel.updater.answered(
        intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1),
        intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE),
        intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE),
        intent.getParcelableExtra(Intent.EXTRA_INTENT),
    )
}
