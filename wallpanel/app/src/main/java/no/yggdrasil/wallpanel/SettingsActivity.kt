package no.yggdrasil.wallpanel

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import no.yggdrasil.wallpanel.camera.QrReader
import no.yggdrasil.wallpanel.core.IgnoreMask
import no.yggdrasil.wallpanel.core.Pin
import no.yggdrasil.wallpanel.core.PinAttempts
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.core.ServerAddress
import no.yggdrasil.wallpanel.core.UpdateFault
import no.yggdrasil.wallpanel.data.DarkMode
import no.yggdrasil.wallpanel.net.LocalAuthority
import no.yggdrasil.wallpanel.system.Diagnostics
import no.yggdrasil.wallpanel.system.PanelLog
import no.yggdrasil.wallpanel.system.Updater
import no.yggdrasil.wallpanel.ui.Card
import no.yggdrasil.wallpanel.ui.MotionView
import no.yggdrasil.wallpanel.ui.Page
import no.yggdrasil.wallpanel.ui.Palette
import no.yggdrasil.wallpanel.ui.Tone
import no.yggdrasil.wallpanel.ui.button
import no.yggdrasil.wallpanel.ui.column
import no.yggdrasil.wallpanel.ui.dp
import no.yggdrasil.wallpanel.ui.hideSystemBars
import no.yggdrasil.wallpanel.ui.input
import no.yggdrasil.wallpanel.ui.label
import no.yggdrasil.wallpanel.ui.put
import no.yggdrasil.wallpanel.ui.rounded
import java.text.DateFormat
import kotlin.concurrent.thread
import android.provider.Settings as AndroidSettings

/** The panel's own settings. Entirely native, so they work when the server and the browser do not. */
class SettingsActivity : Activity() {
    private enum class Category(val title: Int) {
        CONNECTION(R.string.cat_connection), MOTION(R.string.cat_motion), SCREEN(R.string.cat_screen), NIGHT(R.string.cat_night),
        KIOSK(R.string.cat_kiosk), POWER(R.string.cat_power), NETWORK(R.string.cat_network), HOME_ASSISTANT(R.string.cat_ha),
        SECURITY(R.string.cat_security), DIAGNOSTICS(R.string.cat_diagnostics), ABOUT(R.string.cat_about),
    }

    private val handler = Handler(Looper.getMainLooper())
    private val settings by lazy { panel.settings }
    private val runtime by lazy { panel.runtime }
    private val diagnostics by lazy { Diagnostics(this) }
    private lateinit var menu: LinearLayout
    private lateinit var content: FrameLayout
    private var category = Category.CONNECTION
    private var unlocked = false
    /** Refreshes live values on the open page every second. */
    private var live: () -> Unit = {}

    private val ticker = object : Runnable {
        override fun run() {
            live()
            handler.postDelayed(this, 1000)
        }
    }
    private val timeout = Runnable { finish() }
    private val scanTimeout = Runnable { stopScan() }

    override fun attachBaseContext(base: Context) = super.attachBaseContext(PanelApp.localized(base))

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.attributes = window.attributes.apply { screenBrightness = runtime.brightness.coerceIn(35, 100) / 100f }
        category = Category.entries.find { it.name == (state?.getString(CATEGORY) ?: intent.getStringExtra(CATEGORY)) } ?: category
        // Changing the language rebuilds the screen. Do not ask for the code again then.
        unlocked = settings.pinHash.isEmpty() || state?.getBoolean("unlocked") == true
        if (unlocked) showSettings() else showPinGate()
    }

    override fun onSaveInstanceState(state: Bundle) {
        super.onSaveInstanceState(state)
        state.putString(CATEGORY, category.name)
        state.putBoolean("unlocked", unlocked)
    }

    override fun onStart() {
        super.onStart()
        runtime.keepAwake = true
        runtime.start()
        handler.post(ticker)
        onUserInteraction()
    }

    override fun onResume() {
        super.onResume()
        hideSystemBars()
        // Coming back from Android's own settings: show what changed there.
        if (unlocked) open(category)
    }

    override fun onStop() {
        super.onStop()
        runtime.keepAwake = false
        handler.removeCallbacks(ticker)
        leavePage()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    override fun onUserInteraction() {
        handler.removeCallbacks(timeout)
        handler.postDelayed(timeout, IDLE_CLOSE)
    }

    // ---- Access code ----

    private fun showPinGate() {
        val card = column(32).apply { background = rounded(this@SettingsActivity, Palette.CARD_BOTTOM, 24, Palette.BORDER) }
        val message = label("", 15f, Palette.AMBER)
        val field = input("", getString(R.string.pin_hint), PIN_INPUT)
        card.put(label(getString(R.string.pin_title), 24f, bold = true))
        card.put(field, 18)
        card.put(message, 8)
        val submit = {
            val now = System.currentTimeMillis()
            val wait = settings.pinAttempts.waitMs(now)
            when {
                wait > 0 -> message.text = getString(R.string.pin_wait, (wait / 1000 + 1).toInt())
                Pin.matches(field.text.toString(), settings.pinHash) -> {
                    settings.pinAttempts = PinAttempts()
                    unlocked = true
                    hideKeyboard()
                    showSettings()
                }
                else -> {
                    settings.pinAttempts = settings.pinAttempts.failed(now)
                    field.text.clear()
                    message.text = getString(R.string.pin_wrong)
                }
            }
        }
        field.setOnEditorActionListener { _, _, _ -> submit(); true }
        val row = LinearLayout(this)
        row.addView(button(getString(R.string.open), true) { submit() })
        row.addView(button(getString(R.string.back)) { finish() }, spaced())
        card.put(row, 14)
        setContentView(FrameLayout(this).apply {
            addView(card, FrameLayout.LayoutParams(dp(460), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER_HORIZONTAL or Gravity.TOP).apply { topMargin = dp(80) })
        })
        field.requestFocus()
    }

    // ---- Frame ----

    private fun showSettings() {
        // System pages for permissions and Wi-Fi cannot open while the kiosk lock is on. The panel locks again when it returns.
        runtime.kiosk.unlock(this)
        menu = column(14)
        content = FrameLayout(this)
        val side = column().apply {
            setBackgroundColor(0xFF0B111D.toInt())
            put(label(getString(R.string.app_name), 20f, bold = true).apply { setPadding(dp(24), dp(24), dp(24), dp(6)) })
        }
        side.addView(ScrollView(this).apply { addView(menu) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        side.addView(button(getString(R.string.back_to_panel), true) { finish() },
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { setMargins(dp(14), dp(8), dp(14), dp(18)) })
        setContentView(LinearLayout(this).apply {
            addView(side, LinearLayout.LayoutParams(dp(290), ViewGroup.LayoutParams.MATCH_PARENT))
            addView(content, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        })
        open(category)
    }

    private fun open(next: Category) {
        leavePage()
        category = next
        menu.removeAllViews()
        Category.entries.forEach { entry ->
            val on = entry == next
            menu.put(label(getString(entry.title), 16f, if (on) Palette.CYAN else Palette.MUTED, on).apply {
                setPadding(dp(14), dp(13), dp(14), dp(13))
                isSelected = on
                if (on) background = rounded(context, 0x2622D3EE, 12, 0x4022D3EE)
                setOnClickListener { if (category != entry) open(entry) }
            }, 2)
        }
        val list = column(28)
        list.put(label(getString(next.title), 26f, bold = true))
        val cards = column()
        list.put(cards, 18)
        val page = Page(this, cards)
        when (next) {
            Category.CONNECTION -> connection(page)
            Category.MOTION -> motion(page)
            Category.SCREEN -> screen(page)
            Category.NIGHT -> night(page)
            Category.KIOSK -> kiosk(page)
            Category.POWER -> power(page)
            Category.NETWORK -> network(page)
            Category.HOME_ASSISTANT -> homeAssistant(page)
            Category.SECURITY -> security(page)
            Category.DIAGNOSTICS -> diagnostics(page)
            Category.ABOUT -> about(page)
        }
        content.removeAllViews()
        content.addView(ScrollView(this).apply { addView(list) })
        live()
    }

    private fun leavePage() {
        live = {}
        runtime.camera.onAnalysis = null
        stopScan()
    }

    // ---- Pages ----

    private fun connection(page: Page) {
        page.card(getString(R.string.address_title)) {
            note(getString(R.string.address_note))
            val field = field(getString(R.string.address), settings.addressText, "10.0.0.20:8099")
            val status = note(Diagnostics.probeText(context, runtime.lastProbe?.result))
            buttons(
                button(getString(R.string.save_and_test), true) { saveAddress(field.text.toString(), status) },
                button(getString(R.string.scan_qr)) { scan(status) { field.setText(it); saveAddress(it, status) } },
            )
        }
        page.card(getString(R.string.ca_title)) {
            note(getString(R.string.ca_note))
            val authority = settings.authority
            if (authority != null) {
                value("SHA-256", authority.fingerprint)
                value(getString(R.string.valid_until), DateFormat.getDateInstance().format(authority.certificate.notAfter))
                note(getString(R.string.ca_compare), Tone.WARN)
            } else if (settings.hasAuthorityFile) {
                note(getString(R.string.certificate_unusable), Tone.BAD)
            }
            val choose = button(getString(R.string.ca_import), authority == null) {
                launch(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_CERTIFICATE)
            }
            if (!settings.hasAuthorityFile) buttons(choose) else buttons(choose, button(getString(R.string.remove), tone = Palette.ROSE) {
                confirm(R.string.ca_remove_confirm) {
                    settings.removeAuthority()
                    open(category)
                }
            })
        }
        page.card(getString(R.string.pairing_title)) {
            note(getString(R.string.pairing_note))
            toggle(getString(R.string.keep_session), getString(R.string.keep_session_note), settings.keepSession) {
                settings.keepSession = it
                if (!it) panel.session.forget()
            }
        }
        page.card(getString(R.string.nightly_title)) {
            toggle(getString(R.string.nightly_reload), getString(R.string.nightly_note), settings.nightlyReload) { settings.nightlyReload = it }
            slider(getString(R.string.time), settings.nightlyReloadAt, 0..1425, 15, ::clock) { settings.nightlyReloadAt = it }
        }
    }

    private fun saveAddress(text: String, status: TextView) {
        hideKeyboard()
        when (val parsed = ServerAddress.parse(text)) {
            is ServerAddress.Valid -> {
                if (parsed.address != settings.address) panel.session.forget()
                settings.addressText = parsed.address.url
                runtime.testPage = false
                say(status, getString(R.string.testing), Tone.PLAIN)
                val session = panel.session.current
                thread {
                    val report = panel.probe(parsed.address, session)
                    handler.post {
                        runtime.lastProbe = report
                        say(status, Diagnostics.probeText(this, report.result), Diagnostics.probeTone(report.result))
                    }
                }
            }
            ServerAddress.Invalid.EMPTY -> say(status, getString(R.string.address_empty), Tone.BAD)
            ServerAddress.Invalid.INSECURE -> say(status, getString(R.string.address_http), Tone.BAD)
            ServerAddress.Invalid.MALFORMED -> say(status, getString(R.string.address_bad), Tone.BAD)
        }
    }

    private fun scan(status: TextView, found: (String) -> Unit) {
        if (!hasCamera()) return requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA)
        say(status, getString(R.string.scanning), Tone.PLAIN)
        handler.removeCallbacks(scanTimeout)
        handler.postDelayed(scanTimeout, 60_000)
        runtime.camera.readFrames { frame ->
            val text = QrReader.read(frame) ?: return@readFrames
            handler.post {
                // More than one frame may hold the code.
                if (!handler.hasCallbacks(scanTimeout)) return@post
                stopScan()
                found(text)
            }
        }
    }

    private fun stopScan() {
        if (!handler.hasCallbacks(scanTimeout)) return
        handler.removeCallbacks(scanTimeout)
        runtime.camera.readFrames(null)
    }

    private fun motion(page: Page) {
        page.card(getString(R.string.cat_motion)) {
            toggle(getString(R.string.motion_wake), getString(R.string.motion_note), settings.motion) {
                settings.motion = it
                if (it && !hasCamera()) requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA)
            }
            if (!hasCamera()) {
                note(getString(R.string.camera_no_permission), Tone.WARN)
                buttons(button(getString(R.string.allow_camera), true) { requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA) })
            }
            val state = value(getString(R.string.d_camera_state), "")
            val result = value(getString(R.string.motion_now), "-")
            live = {
                val status = runtime.camera.status
                say(state, Diagnostics.cameraStatus(this@SettingsActivity, status), Diagnostics.cameraTone(status))
            }
            slider(getString(R.string.sensitivity), settings.sensitivity, 1..10, 1, { "$it" }) { settings.sensitivity = it }
            slider(getString(R.string.frames), settings.framesPerSecond, 2..10, 1, { "$it" }) { settings.framesPerSecond = it }
            note(getString(R.string.mask_note))
            val view = MotionView(context, settings.mask) { settings.mask = it }
            box.put(view, 14)
            runtime.camera.onAnalysis = { grid, motion ->
                view.show(grid, motion.changedCells)
                val text = when {
                    motion.learning -> R.string.motion_learning
                    motion.motion -> R.string.motion_yes
                    motion.meanLuma < 6 -> R.string.motion_too_dark
                    else -> R.string.motion_no
                }
                say(result, getString(text) + " (%.1f %%)".format(motion.changed * 100), if (motion.motion) Tone.GOOD else Tone.PLAIN)
            }
            buttons(button(getString(R.string.mask_clear)) {
                settings.mask = IgnoreMask()
                open(category)
            })
        }
    }

    private fun screen(page: Page) {
        page.card(getString(R.string.screen_times)) {
            slider(getString(R.string.dim_after), settings.dimAfter, 0..600, 15, ::duration) { settings.dimAfter = it }
            slider(getString(R.string.off_after), settings.offAfter, 0..1800, 30, ::duration) { settings.offAfter = it }
            slider(getString(R.string.dim_level), settings.dimLevel, 1..50, 1, ::percent) { settings.dimLevel = it }
        }
        page.card(getString(R.string.dark_title)) {
            choice(null, listOf(DarkMode.BLACK to getString(R.string.dark_black), DarkMode.POWER_OFF to getString(R.string.dark_power_off)), settings.darkMode) {
                settings.darkMode = it
                open(category)
            }
            note(getString(R.string.dark_note))
            if (settings.darkMode == DarkMode.POWER_OFF) {
                if (!runtime.kiosk.canPowerOff) {
                    note(getString(R.string.admin_needed), Tone.WARN)
                    buttons(button(getString(R.string.allow), true) { launch(runtime.kiosk.adminRequest(getString(R.string.admin_reason))) })
                }
                if (runtime.kiosk.hasScreenLock) note(getString(R.string.screen_lock_warning), Tone.WARN)
            }
            buttons(button(getString(R.string.test_dark)) { testDark() })
        }
        page.card(getString(R.string.brightness_title)) {
            toggle(getString(R.string.auto_brightness), getString(R.string.auto_brightness_note), settings.autoBrightness) { settings.autoBrightness = it }
            slider(getString(R.string.min_brightness), settings.minBrightness, 1..100, 1, ::percent) { settings.minBrightness = it }
            slider(getString(R.string.day_brightness), settings.dayBrightness, 5..100, 1, ::percent) { settings.dayBrightness = it }
            val now = value(getString(R.string.d_light_now), "-")
            live = { now.text = runtime.lux?.let { "%.0f lux".format(it) } ?: "-" }
        }
    }

    private fun testDark() {
        finish()
        // After the panel is back in front, so that the test shows the real thing.
        Handler(Looper.getMainLooper()).postDelayed({ runtime.turnOff() }, 1500)
    }

    private fun night(page: Page) = page.card(getString(R.string.cat_night)) {
        toggle(getString(R.string.night_mode), getString(R.string.night_note), settings.night) { settings.night = it }
        slider(getString(R.string.night_start), settings.nightStart, 0..1425, 15, ::clock) { settings.nightStart = it }
        slider(getString(R.string.night_end), settings.nightEnd, 0..1425, 15, ::clock) { settings.nightEnd = it }
        slider(getString(R.string.night_brightness), settings.nightBrightness, 1..100, 1, ::percent) { settings.nightBrightness = it }
        slider(getString(R.string.dim_after), settings.nightDimAfter, 0..300, 5, ::duration) { settings.nightDimAfter = it }
        slider(getString(R.string.off_after), settings.nightOffAfter, 0..600, 15, ::duration) { settings.nightOffAfter = it }
        toggle(getString(R.string.night_motion), getString(R.string.night_motion_note), settings.nightMotion) { settings.nightMotion = it }
    }

    private fun kiosk(page: Page) {
        val kiosk = runtime.kiosk
        page.card(getString(R.string.kiosk_title)) {
            toggle(getString(R.string.kiosk_lock), getString(if (kiosk.isOwner) R.string.kiosk_owner else R.string.kiosk_pinning), settings.lockTask) { settings.lockTask = it }
        }
        page.card(getString(R.string.start_title)) {
            note(getString(R.string.start_note))
            toggle(getString(R.string.autostart), null, settings.autostart) { settings.autostart = it }
            say(value(getString(R.string.d_start_alone), ""), getString(if (kiosk.canStartAlone) R.string.yes else R.string.no), if (kiosk.canStartAlone) Tone.GOOD else Tone.WARN)
            toggle(getString(R.string.offer_home), getString(R.string.offer_home_note), kiosk.homeOffered) {
                kiosk.offerHome(it)
                if (!kiosk.isOwner) launch(Intent(AndroidSettings.ACTION_HOME_SETTINGS))
            }
            buttons(button(getString(R.string.allow_overlay)) {
                launch(Intent(AndroidSettings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
            })
            toggle(getString(R.string.crash_restart), null, settings.restartAfterCrash) { settings.restartAfterCrash = it }
        }
        if (kiosk.isOwner || kiosk.isAdmin) page.card(getString(R.string.release_title)) {
            note(getString(R.string.release_note))
            buttons(button(getString(R.string.release), tone = Palette.ROSE) {
                confirm(R.string.release_confirm) {
                    settings.lockTask = false
                    settings.darkMode = DarkMode.BLACK
                    kiosk.release(this@SettingsActivity)
                    open(category)
                }
            })
        }
    }

    private fun power(page: Page) {
        page.card(getString(R.string.cat_power)) {
            val battery = value(getString(R.string.d_battery), "")
            val heat = value(getString(R.string.d_temperature), "")
            val level = value(getString(R.string.d_protection), "")
            live = {
                val reading = runtime.reading
                battery.text = (reading.percent.takeIf { it >= 0 }?.let { "$it %, " } ?: "") + getString(if (reading.plugged) R.string.plugged else R.string.unplugged)
                say(heat, reading.temperature?.let { "%.1f °C".format(it) } ?: "-", diagnostics.temperatureTone())
                level.text = Diagnostics.levelText(this@SettingsActivity, runtime.limits.level)
            }
            note(getString(R.string.heat_note))
            slider(getString(R.string.hot_at), settings.hotAt, 35..55, 1, { "$it °C" }) { settings.hotAt = it }
            slider(getString(R.string.critical_at), settings.criticalAt, 40..60, 1, { "$it °C" }) { settings.criticalAt = it }
            toggle(getString(R.string.save_on_battery), getString(R.string.save_on_battery_note), settings.saveOnBattery) { settings.saveOnBattery = it }
        }
        page.card(getString(R.string.always_charging)) { note(getString(R.string.always_charging_note)) }
    }

    private fun network(page: Page) {
        page.card(getString(R.string.cat_network)) {
            diagnostics.connection().forEach { value(it.name, it.value, it.tone) }
            val status = note("")
            buttons(
                button(getString(R.string.test_now), true) {
                    if (settings.address == null) say(status, getString(R.string.address_empty), Tone.BAD) else {
                        saveAddress(settings.addressText, status)
                        handler.postDelayed({ if (category == Category.NETWORK && !isFinishing) open(category) }, 9000)
                    }
                },
                button("Wi-Fi") { launch(Intent(AndroidSettings.ACTION_WIFI_SETTINGS)) },
            )
        }
        page.card(getString(R.string.recovery_title)) { note(getString(R.string.recovery_note)) }
    }

    private fun homeAssistant(page: Page) = page.card(getString(R.string.cat_ha)) {
        note(getString(R.string.ha_planned), Tone.WARN)
        note(getString(R.string.ha_note))
    }

    private fun security(page: Page) {
        page.card(getString(R.string.pin_title)) {
            val active = settings.pinHash.isNotEmpty()
            note(getString(if (active) R.string.pin_on else R.string.pin_off), if (active) Tone.GOOD else Tone.WARN)
            val first = field(getString(R.string.pin_new), "", getString(R.string.pin_hint), PIN_INPUT)
            val second = field(getString(R.string.pin_repeat), "", getString(R.string.pin_hint), PIN_INPUT)
            val status = note(getString(R.string.pin_forgotten))
            val save = button(getString(R.string.pin_save), true) {
                val pin = first.text.toString()
                when {
                    !Pin.FORMAT.matches(pin) -> say(status, getString(R.string.pin_format), Tone.BAD)
                    pin != second.text.toString() -> say(status, getString(R.string.pin_mismatch), Tone.BAD)
                    else -> {
                        settings.pinHash = Pin.hash(pin)
                        settings.pinAttempts = PinAttempts()
                        hideKeyboard()
                        open(category)
                    }
                }
            }
            if (!active) buttons(save) else buttons(save, button(getString(R.string.remove), tone = Palette.ROSE) {
                confirm(R.string.pin_remove_confirm) {
                    settings.pinHash = ""
                    open(category)
                }
            })
        }
        page.card(getString(R.string.trust_title)) { note(getString(R.string.trust_note)) }
    }

    private fun diagnostics(page: Page) {
        page.card(getString(R.string.tests_title)) {
            note(getString(R.string.tests_note))
            buttons(
                button(getString(R.string.open_test_page), true) {
                    runtime.testPage = true
                    finish()
                },
                button(getString(R.string.test_dark)) { testDark() },
                button(getString(R.string.copy_report)) {
                    getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("WallPanel", diagnostics.report()))
                    toast(R.string.copied)
                },
            )
            if (runtime.testPage) buttons(button(getString(R.string.leave_test_page)) {
                runtime.testPage = false
                finish()
            })
        }
        diagnostics.run().forEach { group -> page.card(group.title) { group.findings.forEach { value(it.name, it.value, it.tone) } } }
        page.card(getString(R.string.log_title)) {
            note(PanelLog.recent().reversed().joinToString("\n")).typeface = android.graphics.Typeface.MONOSPACE
        }
    }

    private fun about(page: Page) {
        page.card(getString(R.string.language)) {
            choice(null, listOf("" to getString(R.string.language_system), "nb" to "Norsk", "en" to "English"), settings.language) {
                settings.language = it
                recreate()
            }
        }
        update(page)
        page.card(getString(R.string.cat_about)) {
            note(getString(R.string.about_note))
            note(getString(R.string.licences))
        }
    }

    private fun update(page: Page) = page.card(getString(R.string.update_title)) {
        val updater = panel.updater
        value(getString(R.string.update_installed), "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})")
        val offered = value(getString(R.string.update_offered), "")
        val status = note("")
        val install = button(getString(R.string.update_now), true) { updater.start(true) }
        val check = button(getString(R.string.update_check)) {
            if (settings.address == null) toast(R.string.address_empty) else saveAddress(settings.addressText, status)
        }
        buttons(check, install)
        toggle(getString(R.string.update_auto), getString(R.string.update_auto_note), settings.autoUpdate) { settings.autoUpdate = it }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            note(getString(R.string.update_alone_android), Tone.WARN)
        } else {
            if (!updater.mayInstall) {
                note(getString(R.string.update_alone_allow), Tone.WARN)
                buttons(button(getString(R.string.update_allow)) {
                    launch(Intent(AndroidSettings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
                })
            }
            if (!runtime.kiosk.canReopen) {
                note(getString(R.string.update_alone_restart), Tone.WARN)
                buttons(button(getString(R.string.allow_overlay)) {
                    launch(Intent(AndroidSettings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                })
            }
        }
        live = {
            val probe = runtime.lastProbe
            val next = updater.available
            offered.text = probe?.release?.let { "${it.versionName} (${it.versionCode})" } ?: "-"
            install.visibility = if (next != null && updater.step in listOf(Updater.Step.IDLE, Updater.Step.CONFIRM)) View.VISIBLE else View.GONE
            val fault = updater.fault
            when {
                updater.step == Updater.Step.DOWNLOADING -> say(status, getString(R.string.update_downloading), Tone.PLAIN)
                updater.step == Updater.Step.INSTALLING -> say(status, getString(R.string.update_installing), Tone.PLAIN)
                updater.step == Updater.Step.CONFIRM -> say(status, getString(R.string.update_confirm), Tone.WARN)
                fault != null -> say(status, getString(faultText(fault)), Tone.BAD)
                probe?.release == null -> say(status, getString(if (probe?.result == ProbeResult.OK) R.string.update_none_offered else R.string.update_no_contact), Tone.PLAIN)
                next == null -> say(status, getString(R.string.update_newest), Tone.GOOD)
                else -> say(status, getString(R.string.update_ready), Tone.PLAIN)
            }
            updater.takeConfirmation()?.let(::launch)
        }
    }

    private fun faultText(fault: UpdateFault) = when (fault) {
        UpdateFault.STORAGE -> R.string.update_f_storage
        UpdateFault.NETWORK -> R.string.update_f_network
        UpdateFault.DECLINED -> R.string.update_f_declined
        UpdateFault.DAMAGED -> R.string.update_f_damaged
        UpdateFault.WRONG_APP -> R.string.update_f_wrong
        UpdateFault.REFUSED -> R.string.update_f_refused
    }

    // ---- Help ----

    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        val uri = data?.data
        if (request != PICK_CERTIFICATE || result != RESULT_OK || uri == null) return
        try {
            val bytes = contentResolver.openInputStream(uri)!!.use { it.readNBytesCompat(LocalAuthority.MAX_BYTES + 1) }
            require(bytes.size <= LocalAuthority.MAX_BYTES) { "File too large" }
            val authority = LocalAuthority.parse(bytes)
            // Trust is only given after the user has compared the fingerprint.
            AlertDialog.Builder(this)
                .setTitle(R.string.ca_confirm_title)
                .setMessage(getString(R.string.ca_confirm, authority.fingerprint))
                .setPositiveButton(R.string.ca_matches) { _, _ ->
                    settings.importAuthority(authority)
                    PanelLog.add("Household certificate imported")
                    open(category)
                }
                .setNegativeButton(R.string.cancel, null)
                .show()
        } catch (e: Exception) {
            PanelLog.add("Certificate not imported: $e")
            toast(R.string.ca_bad)
        }
    }

    private fun java.io.InputStream.readNBytesCompat(limit: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (out.size() < limit) {
            val count = read(buffer, 0, minOf(buffer.size, limit - out.size()))
            if (count < 0) break
            out.write(buffer, 0, count)
        }
        return out.toByteArray()
    }

    override fun onRequestPermissionsResult(request: Int, permissions: Array<out String>, results: IntArray) {
        if (request != CAMERA || results.isEmpty()) return
        if (results[0] == PackageManager.PERMISSION_GRANTED) runtime.onVisible()
        else if (!shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
            // Android no longer asks. The user has to allow it on the app's own page.
            toast(R.string.camera_denied)
            launch(Intent(AndroidSettings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
        if (unlocked) open(category)
    }

    private fun hasCamera() = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    private fun launch(intent: Intent, request: Int = 0) {
        try {
            startActivityForResult(intent, request)
        } catch (_: ActivityNotFoundException) {
            toast(R.string.not_on_this_tablet)
        } catch (e: SecurityException) {
            PanelLog.add("Could not open ${intent.action}: ${e.message}")
            toast(R.string.not_on_this_tablet)
        }
    }

    private fun confirm(message: Int, action: () -> Unit) {
        AlertDialog.Builder(this).setMessage(message)
            .setPositiveButton(R.string.confirm) { _, _ -> action() }
            .setNegativeButton(R.string.cancel, null).show()
    }

    private fun say(view: TextView, text: String, tone: Tone) {
        view.text = text
        view.setTextColor(tone.color)
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()
    private fun hideKeyboard() {
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(window.decorView.windowToken, 0)
    }

    private fun spaced() = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { leftMargin = dp(12) }
    private fun clock(minutes: Int) = "%02d:%02d".format(minutes / 60, minutes % 60)
    private fun percent(value: Int) = "$value %"
    private fun duration(seconds: Int) = when {
        seconds == 0 -> getString(R.string.never)
        seconds < 60 -> getString(R.string.seconds, seconds)
        seconds % 60 == 0 -> getString(R.string.minutes, seconds / 60)
        else -> getString(R.string.minutes_seconds, seconds / 60, seconds % 60)
    }

    companion object {
        const val CATEGORY = "category"
        const val CONNECTION = "CONNECTION"
        private const val CAMERA = 1
        private const val PICK_CERTIFICATE = 2
        private const val IDLE_CLOSE = 5 * 60_000L
        private const val PIN_INPUT = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
    }
}
