package no.yggdrasil.wallpanel.system

import android.app.Activity
import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.provider.Settings
import no.yggdrasil.wallpanel.MainActivity
import no.yggdrasil.wallpanel.PanelApp

class PanelAdmin : DeviceAdminReceiver()

/** Starts the panel after a power cut or an update of the app. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val app = context.applicationContext as PanelApp
        // After its own update the panel always comes back, whatever is chosen for a restart of the tablet.
        val updated = intent.action == Intent.ACTION_MY_PACKAGE_REPLACED && app.updater.justUpdated
        if (!app.settings.autostart && !updated) return
        // Android silently drops this unless the app is home screen, device owner or may draw over others.
        PanelLog.add("Starting after ${intent.action?.substringAfterLast('.')}")
        context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

/**
 * Three levels, depending on what the tablet allows: full screen always, Android's screen
 * pinning when the user confirms it, and a real lock when the app is device owner.
 */
class Kiosk(private val context: Context) {
    private val policy = context.getSystemService(DevicePolicyManager::class.java)
    private val admin = ComponentName(context, PanelAdmin::class.java)
    private val home = ComponentName(context, "no.yggdrasil.wallpanel.HomeAlias")

    val isOwner get() = policy.isDeviceOwnerApp(context.packageName)
    val isAdmin get() = policy.isAdminActive(admin)
    val canPowerOff get() = isOwner || isAdmin
    val hasScreenLock get() = context.getSystemService(KeyguardManager::class.java).isDeviceSecure
    val canStartAlone get() = isOwner || isHome || Settings.canDrawOverlays(context)
    /** Android starts its home screen after a restart, but refuses an app that opens itself after an update, home screen or not. */
    val canReopen get() = isOwner || Settings.canDrawOverlays(context)
    val lockState get() = context.getSystemService(ActivityManager::class.java).lockTaskModeState

    val homeOffered get() = context.packageManager.getComponentEnabledSetting(home) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
    val isHome: Boolean
        get() {
            val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
            return context.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == context.packageName
        }

    fun offerHome(enabled: Boolean) {
        context.packageManager.setComponentEnabledSetting(
            home,
            if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
            PackageManager.DONT_KILL_APP,
        )
        if (!isOwner) return
        policy.clearPackagePersistentPreferredActivities(admin, context.packageName)
        if (enabled) {
            val filter = IntentFilter(Intent.ACTION_MAIN).apply {
                addCategory(Intent.CATEGORY_HOME)
                addCategory(Intent.CATEGORY_DEFAULT)
            }
            policy.addPersistentPreferredActivity(admin, filter, home)
        }
    }

    fun powerOff(): Boolean = try {
        policy.lockNow()
        true
    } catch (e: SecurityException) {
        PanelLog.add("Power off refused: ${e.message}")
        false
    }

    fun lock(activity: Activity) {
        if (lockState != ActivityManager.LOCK_TASK_MODE_NONE) return
        try {
            if (isOwner) {
                policy.setLockTaskPackages(admin, arrayOf(context.packageName))
                policy.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE)
                policy.setKeyguardDisabled(admin, true)
                policy.setStatusBarDisabled(admin, true)
            }
            activity.startLockTask()
        } catch (e: Exception) {
            PanelLog.add("Kiosk lock failed: $e")
        }
    }

    fun unlock(activity: Activity) {
        if (lockState == ActivityManager.LOCK_TASK_MODE_NONE) return
        runCatching { activity.stopLockTask() }
        if (isOwner) runCatching { policy.setStatusBarDisabled(admin, false) }
    }

    /** Gives the tablet back. Without this a device owner cannot be uninstalled. */
    @Suppress("DEPRECATION")
    fun release(activity: Activity) {
        unlock(activity)
        if (isOwner) {
            runCatching { policy.setKeyguardDisabled(admin, false) }
            offerHome(false)
            policy.clearDeviceOwnerApp(context.packageName)
        }
        if (isAdmin) policy.removeActiveAdmin(admin)
    }

    fun adminRequest(explanation: String): Intent = Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
        .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin)
        .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, explanation)
}
