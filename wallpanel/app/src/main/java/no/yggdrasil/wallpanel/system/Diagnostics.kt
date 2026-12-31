package no.yggdrasil.wallpanel.system

import android.app.ActivityManager
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import android.webkit.WebView
import androidx.webkit.WebViewFeature
import no.yggdrasil.wallpanel.BuildConfig
import no.yggdrasil.wallpanel.R
import no.yggdrasil.wallpanel.camera.CameraStatus
import no.yggdrasil.wallpanel.core.PowerLevel
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.panel
import no.yggdrasil.wallpanel.ui.Tone
import java.text.DateFormat
import kotlin.math.abs

class Finding(val name: String, val value: String, val tone: Tone = Tone.PLAIN)
class FindingGroup(val title: String, val findings: List<Finding>)

/** Reads what this tablet can do. Each check stands alone, so one broken driver cannot hide the rest. */
class Diagnostics(private val context: Context) {
    private val runtime = context.panel.runtime
    private val settings = context.panel.settings

    fun run() = listOf(
        FindingGroup(text(R.string.diag_system), system()),
        FindingGroup(text(R.string.diag_browser), browser()),
        FindingGroup(text(R.string.diag_camera), camera()),
        FindingGroup(text(R.string.diag_power), power()),
        FindingGroup(text(R.string.diag_kiosk), kiosk()),
        FindingGroup(text(R.string.diag_connection), connection()),
    )

    /** For sharing. The address and the certificate are left out. */
    fun report() = buildString {
        appendLine("Yggdrasil WallPanel ${BuildConfig.VERSION_NAME}")
        run().dropLast(1).forEach { group ->
            appendLine("\n[${group.title}]")
            group.findings.forEach { appendLine("${it.name}: ${it.value}") }
        }
        appendLine("\n[${text(R.string.diag_connection)}]")
        appendLine(runtime.lastProbe?.result ?: "-")
    }

    private fun text(id: Int, vararg values: Any) = context.getString(id, *values)
    private fun yesNo(value: Boolean) = text(if (value) R.string.yes else R.string.no)
    private fun finding(id: Int, check: () -> Pair<String, Tone>): Finding {
        val (value, tone) = runCatching(check).getOrElse { text(R.string.check_failed, it.javaClass.simpleName) to Tone.WARN }
        return Finding(text(id), value, tone)
    }

    private fun system(): List<Finding> {
        val memory = ActivityManager.MemoryInfo().also(context.getSystemService(ActivityManager::class.java)::getMemoryInfo)
        return listOf(
            finding(R.string.d_android) {
                "${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})" to if (Build.VERSION.SDK_INT >= 33) Tone.GOOD else Tone.PLAIN
            },
            finding(R.string.d_build) { Build.DISPLAY to Tone.PLAIN },
            finding(R.string.d_patch) { Build.VERSION.SECURITY_PATCH to Tone.PLAIN },
            finding(R.string.d_model) { "${Build.MANUFACTURER} ${Build.MODEL} (${Build.DEVICE})" to Tone.PLAIN },
            finding(R.string.d_cpu) { "${Build.SUPPORTED_ABIS.joinToString()}, ${Runtime.getRuntime().availableProcessors()}" to Tone.PLAIN },
            finding(R.string.d_screen) {
                context.resources.displayMetrics.let { "${it.widthPixels}x${it.heightPixels}, ${it.densityDpi} dpi" } to Tone.PLAIN
            },
            finding(R.string.d_memory) {
                text(R.string.memory_value, memory.availMem shr 20, memory.totalMem shr 20) to
                    if (memory.lowMemory) Tone.BAD else if (memory.availMem shr 20 < 300) Tone.WARN else Tone.GOOD
            },
            finding(R.string.d_storage) {
                val free = StatFs(context.filesDir.path).availableBytes shr 20
                "$free MB" to if (free < 300) Tone.WARN else Tone.GOOD
            },
        )
    }

    private fun browser(): List<Finding> {
        val version = WebView.getCurrentWebViewPackage()
        return listOf(
            finding(R.string.d_webview) {
                val name = version?.versionName ?: return@finding text(R.string.missing) to Tone.BAD
                val major = name.substringBefore('.').toIntOrNull() ?: 0
                if (major >= MIN_WEBVIEW) name to Tone.GOOD else text(R.string.webview_old, name, MIN_WEBVIEW) to Tone.BAD
            },
            finding(R.string.d_webview_package) { (version?.packageName ?: "-") to Tone.PLAIN },
            finding(R.string.d_start_script) {
                val ok = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
                yesNo(ok) to if (ok) Tone.GOOD else Tone.WARN
            },
            finding(R.string.d_secure_storage) {
                val ok = context.panel.session.secureStorage
                yesNo(ok) to if (ok) Tone.GOOD else Tone.WARN
            },
            finding(R.string.d_browser_crashes) { "${runtime.rendererCrashes}" to if (runtime.rendererCrashes == 0) Tone.GOOD else Tone.WARN },
        )
    }

    private fun camera(): List<Finding> {
        val hub = runtime.camera
        val list = runCatching {
            val manager = context.getSystemService(CameraManager::class.java)
            manager.cameraIdList.map { id ->
                val info = manager.getCameraCharacteristics(id)
                val facing = when (info.get(CameraCharacteristics.LENS_FACING)) {
                    CameraCharacteristics.LENS_FACING_FRONT -> text(R.string.camera_front)
                    CameraCharacteristics.LENS_FACING_BACK -> text(R.string.camera_back)
                    else -> text(R.string.camera_other)
                }
                val level = when (info.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL)) {
                    CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY -> "LEGACY"
                    CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_LIMITED -> "LIMITED"
                    CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_FULL -> "FULL"
                    CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_3 -> "LEVEL_3"
                    else -> "EXTERNAL"
                }
                val sizes = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(ImageFormat.YUV_420_888).orEmpty()
                val smallest = sizes.minByOrNull { it.width * it.height }
                val biggest = sizes.maxByOrNull { it.width * it.height }
                Finding(text(R.string.d_camera_number, id), "$facing, $level, $smallest - $biggest")
            }
        }.getOrElse { listOf(Finding(text(R.string.diag_camera), text(R.string.check_failed, it.javaClass.simpleName), Tone.BAD)) }
        return list.ifEmpty { listOf(Finding(text(R.string.diag_camera), text(R.string.missing), Tone.BAD)) } + listOf(
            finding(R.string.d_camera_state) { cameraStatus(context, hub.status) to cameraTone(hub.status) },
            finding(R.string.d_camera_engine) { "${hub.description}, ${hub.frames}" to Tone.PLAIN },
            finding(R.string.d_camera_error) { (hub.lastError ?: "-") to if (hub.lastError == null) Tone.PLAIN else Tone.WARN },
            finding(R.string.d_light_sensor) { (runtime.lightSensor?.name ?: text(R.string.light_fallback)) to if (runtime.lightSensor == null) Tone.WARN else Tone.GOOD },
            finding(R.string.d_light_now) { (runtime.lux?.let { "%.0f lux".format(it) } ?: "-") to Tone.PLAIN },
            finding(R.string.d_proximity) { (runtime.proximitySensor?.name ?: text(R.string.missing)) to Tone.PLAIN },
        )
    }

    private fun power(): List<Finding> {
        val reading = runtime.reading
        return listOf(
            finding(R.string.d_battery) {
                "${reading.percent} %, " + text(if (reading.plugged) R.string.plugged else R.string.unplugged) to if (reading.plugged) Tone.GOOD else Tone.WARN
            },
            finding(R.string.d_temperature) {
                (reading.temperature?.let { "%.1f °C".format(it) } ?: text(R.string.missing)) to temperatureTone()
            },
            finding(R.string.d_protection) { levelText(context, runtime.limits.level) to Tone.PLAIN },
            finding(R.string.d_thermal) {
                context.getSystemService(PowerManager::class.java).currentThermalStatus.toString() to Tone.PLAIN
            },
        )
    }

    fun temperatureTone(): Tone {
        val t = runtime.reading.temperature ?: return Tone.WARN
        return if (t >= settings.criticalAt) Tone.BAD else if (t >= settings.hotAt) Tone.WARN else Tone.GOOD
    }

    private fun kiosk(): List<Finding> {
        val kiosk = runtime.kiosk
        fun state(id: Int, value: () -> Boolean, good: Boolean = true) =
            finding(id) { value().let { yesNo(it) to if (it == good) Tone.GOOD else Tone.WARN } }
        return listOf(
            state(R.string.d_owner, { kiosk.isOwner }),
            state(R.string.d_power_off, { kiosk.canPowerOff }),
            state(R.string.d_home, { kiosk.isHome }),
            state(R.string.d_start_alone, { kiosk.canStartAlone }),
            state(R.string.d_screen_lock, { kiosk.hasScreenLock }, good = false),
            finding(R.string.d_google) {
                val found = runCatching { context.packageManager.getPackageInfo("com.google.android.gms", 0) }.exceptionOrNull() !is PackageManager.NameNotFoundException
                yesNo(found) to Tone.PLAIN
            },
        )
    }

    fun connection(): List<Finding> {
        val report = runtime.lastProbe
        return listOf(
            finding(R.string.d_network) {
                val manager = context.getSystemService(ConnectivityManager::class.java)
                val network = manager.getNetworkCapabilities(manager.activeNetwork)
                when {
                    network == null -> text(R.string.missing) to Tone.BAD
                    network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi, ${network.linkDownstreamBandwidthKbps / 1000} Mbit/s" to Tone.GOOD
                    network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet" to Tone.GOOD
                    else -> text(R.string.network_other) to Tone.PLAIN
                }
            },
            finding(R.string.d_server) { probeText(context, report?.result) to probeTone(report?.result) },
            finding(R.string.d_server_version) { (report?.serverVersion ?: "-") to Tone.PLAIN },
            finding(R.string.d_latency) { (report?.latencyMs?.takeIf { report.result.answered }?.let { "$it ms" } ?: "-") to Tone.PLAIN },
            finding(R.string.d_clock) {
                val offset = report?.clockOffsetMs ?: return@finding "-" to Tone.PLAIN
                text(R.string.seconds, (offset / 1000).toInt()) to if (abs(offset) > 120_000) Tone.WARN else Tone.GOOD
            },
            finding(R.string.d_certificate) {
                val authority = settings.authority
                when {
                    authority != null -> text(R.string.until, DateFormat.getDateInstance().format(authority.certificate.notAfter)) to Tone.GOOD
                    settings.hasAuthorityFile -> text(R.string.certificate_unusable) to Tone.BAD
                    else -> text(R.string.certificate_none) to Tone.PLAIN
                }
            },
        )
    }

    companion object {
        /** Yggdrasil Home is built with Tailwind CSS 4, which needs Chrome 111. */
        const val MIN_WEBVIEW = 111

        fun cameraStatus(context: Context, status: CameraStatus) = context.getString(
            when (status) {
                CameraStatus.OFF -> R.string.camera_off
                CameraStatus.NO_PERMISSION -> R.string.camera_no_permission
                CameraStatus.STARTING -> R.string.camera_starting
                CameraStatus.RUNNING -> R.string.camera_running
                CameraStatus.RETRYING -> R.string.camera_retrying
            },
        )

        fun levelText(context: Context, level: PowerLevel) = context.getString(
            when (level) {
                PowerLevel.NORMAL -> R.string.level_normal
                PowerLevel.SAVING -> R.string.level_saving
                PowerLevel.HOT -> R.string.level_hot
                PowerLevel.CRITICAL -> R.string.level_critical
            },
        )

        fun cameraTone(status: CameraStatus) = when (status) {
            CameraStatus.RUNNING -> Tone.GOOD
            CameraStatus.OFF, CameraStatus.STARTING -> Tone.PLAIN
            CameraStatus.NO_PERMISSION, CameraStatus.RETRYING -> Tone.WARN
        }

        fun probeText(context: Context, result: ProbeResult?) = context.getString(
            when (result) {
                null -> R.string.probe_none
                ProbeResult.OK -> R.string.probe_ok
                ProbeResult.UNPAIRED -> R.string.probe_unpaired
                ProbeResult.SERVER_ERROR -> R.string.probe_server_error
                ProbeResult.OFFLINE -> R.string.probe_offline
                ProbeResult.UNTRUSTED -> R.string.probe_untrusted
                ProbeResult.CLOCK -> R.string.probe_clock
            },
        )

        fun probeTone(result: ProbeResult?) = when (result) {
            null -> Tone.PLAIN
            ProbeResult.OK, ProbeResult.UNPAIRED -> Tone.GOOD
            else -> Tone.BAD
        }
    }
}
