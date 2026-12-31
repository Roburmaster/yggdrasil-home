package no.yggdrasil.wallpanel.data

import android.annotation.SuppressLint
import android.content.Context
import android.content.SharedPreferences
import no.yggdrasil.wallpanel.core.IgnoreMask
import no.yggdrasil.wallpanel.core.PinAttempts
import no.yggdrasil.wallpanel.core.ServerAddress
import no.yggdrasil.wallpanel.core.UpdateHistory
import no.yggdrasil.wallpanel.net.LocalAuthority
import java.io.File
import kotlin.properties.ReadWriteProperty
import kotlin.reflect.KProperty

enum class DarkMode {
    /** Backlight at its lowest behind a black picture. Works everywhere. */
    BLACK,

    /** Android turns the panel off. Needs device administrator and a working camera. */
    POWER_OFF,
}

/** Everything the user can choose. Numbers are clamped on every read, so a bad value cannot lock anyone out. */
class Settings(context: Context) {
    val prefs: SharedPreferences = context.getSharedPreferences("panel", Context.MODE_PRIVATE)
    private val authorityFile = File(context.filesDir, "household-ca.der")

    var addressText by text("address")
    val address get() = ServerAddress.of(addressText)
    var keepSession by flag("keep_session", true)
    var nightlyReload by flag("nightly_reload", true)
    var nightlyReloadAt by number("nightly_reload_at", 4 * 60, 0..1439)

    var motion by flag("motion", true)
    var sensitivity by number("sensitivity", 6, 1..10)
    var framesPerSecond by number("fps", 4, 2..10)
    var maskText by text("mask")
    var mask
        get() = IgnoreMask.decode(maskText)
        set(value) { maskText = value.encode() }

    var dimAfter by number("dim_after", 60, 0..3600)
    var offAfter by number("off_after", 180, 0..7200)
    var dimLevel by number("dim_level", 10, 1..50)
    var darkModeText by text("dark_mode", DarkMode.BLACK.name)
    var darkMode
        get() = DarkMode.entries.find { it.name == darkModeText } ?: DarkMode.BLACK
        set(value) { darkModeText = value.name }
    var autoBrightness by flag("auto_brightness", true)
    var minBrightness by number("min_brightness", 10, 1..100)
    var dayBrightness by number("day_brightness", 80, 5..100)

    var night by flag("night", true)
    var nightStart by number("night_start", 22 * 60 + 30, 0..1439)
    var nightEnd by number("night_end", 6 * 60 + 30, 0..1439)
    var nightBrightness by number("night_brightness", 15, 1..100)
    var nightDimAfter by number("night_dim_after", 15, 0..3600)
    var nightOffAfter by number("night_off_after", 45, 0..7200)
    var nightMotion by flag("night_motion", true)

    var lockTask by flag("lock_task", false)
    var autostart by flag("autostart", true)
    var restartAfterCrash by flag("restart_after_crash", true)

    var autoUpdate by flag("auto_update", true)
    var updateHistory
        get() = UpdateHistory.decode(prefs.getString("update_history", "").orEmpty())
        set(value) { prefs.edit().putString("update_history", value.encode()).apply() }
    /** The version being installed. The app ends without warning when it succeeds. */
    var updateTarget
        get() = prefs.getLong("update_target", 0)
        @SuppressLint("ApplySharedPref")
        set(value) { prefs.edit().putLong("update_target", value).commit() }

    var hotAt by number("hot_at", 43, 35..55)
    var criticalAt by number("critical_at", 50, 40..60)
    var saveOnBattery by flag("save_on_battery", true)

    /** "", "nb" or "en". Empty follows Android. */
    var language by text("language")
    var pinHash by text("pin_hash")
    var pinAttempts
        get() = PinAttempts(prefs.getInt("pin_failures", 0), prefs.getLong("pin_locked_until", 0))
        @SuppressLint("ApplySharedPref")
        // Written at once, so pulling the plug does not give new tries.
        set(value) { prefs.edit().putInt("pin_failures", value.failures).putLong("pin_locked_until", value.lockedUntil).commit() }

    var authority: LocalAuthority? = runCatching { LocalAuthority.parse(authorityFile.readBytes()) }.getOrNull()
        private set
    val hasAuthorityFile get() = authorityFile.exists()

    fun importAuthority(authority: LocalAuthority) {
        val temp = File(authorityFile.path + ".tmp")
        temp.writeBytes(authority.certificate.encoded)
        check(temp.renameTo(authorityFile)) { "Could not store the certificate" }
        this.authority = authority
    }

    fun removeAuthority() {
        authorityFile.delete()
        authority = null
    }

    private fun flag(key: String, default: Boolean) = Stored({ prefs.getBoolean(key, default) }, { prefs.edit().putBoolean(key, it).apply() })
    private fun text(key: String, default: String = "") = Stored({ prefs.getString(key, default) ?: default }, { prefs.edit().putString(key, it).apply() })
    private fun number(key: String, default: Int, range: IntRange) =
        Stored({ prefs.getInt(key, default).coerceIn(range) }, { prefs.edit().putInt(key, it.coerceIn(range)).apply() })

    private class Stored<T>(private val read: () -> T, private val write: (T) -> Unit) : ReadWriteProperty<Any?, T> {
        override fun getValue(thisRef: Any?, property: KProperty<*>) = read()
        override fun setValue(thisRef: Any?, property: KProperty<*>, value: T) = write(value)
    }
}
