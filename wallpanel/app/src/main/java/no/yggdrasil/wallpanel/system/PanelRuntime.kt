package no.yggdrasil.wallpanel.system

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.BatteryManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import no.yggdrasil.wallpanel.camera.CameraHub
import no.yggdrasil.wallpanel.camera.MotionService
import no.yggdrasil.wallpanel.core.BrightnessFollower
import no.yggdrasil.wallpanel.core.NightSchedule
import no.yggdrasil.wallpanel.core.PowerLimits
import no.yggdrasil.wallpanel.core.PowerPolicy
import no.yggdrasil.wallpanel.core.PowerReading
import no.yggdrasil.wallpanel.core.ScreenController
import no.yggdrasil.wallpanel.core.ScreenState
import no.yggdrasil.wallpanel.core.ScreenTimings
import no.yggdrasil.wallpanel.core.UpdateMoment
import no.yggdrasil.wallpanel.data.DarkMode
import no.yggdrasil.wallpanel.data.Settings
import no.yggdrasil.wallpanel.net.ProbeReport
import java.util.Calendar

/** Runs the panel's hardware. Belongs to the process, so it outlives the activity while the screen is off. */
class PanelRuntime(
    private val context: Context,
    val settings: Settings,
    val kiosk: Kiosk = Kiosk(context),
    val camera: CameraHub = CameraHub(context, settings),
    private val clock: () -> Long = SystemClock::elapsedRealtime,
    private val calendar: () -> Calendar = Calendar::getInstance,
) {
    interface Host {
        fun showScreen(state: ScreenState, brightness: Int)
        fun reloadPage(reason: String)
    }

    var host: Host? = null
    /** The settings are open: never dim behind the user's back. */
    var keepAwake = false
    /** Show the built-in test page instead of the dashboard. */
    var testPage = false
    @Volatile var lastProbe: ProbeReport? = null
    var onTick: () -> Unit = {}
    var rendererCrashes = 0

    val controller = ScreenController(clock())
    private val handler = Handler(Looper.getMainLooper())
    private val power = context.getSystemService(PowerManager::class.java)
    private val sensors = context.getSystemService(SensorManager::class.java)
    private val policy = PowerPolicy()
    private val follower = BrightnessFollower()
    private var sensorLux: Float? = null
    private var poweredOffAt = 0L
    private var litByMotionAt = Long.MIN_VALUE / 2
    private var touchedAt = clock()
    private var movedAt = clock()
    private var reloadedDay = -1
    private var reloadedAt = 0L
    private var started = false

    @Suppress("DEPRECATION") // Still the only way to light the screen from outside an activity.
    private val wakeScreen = power.newWakeLock(
        PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP or PowerManager.ON_AFTER_RELEASE, "wallpanel:wake",
    ).apply { setReferenceCounted(false) }
    private val stayAwake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "wallpanel:camera").apply { setReferenceCounted(false) }

    @Volatile var reading = PowerReading(null, true, -1)
        private set
    var limits: PowerLimits = policy.evaluate(reading, 100, 100, false)
        private set
    var brightness = 100
        private set
    val lightSensor: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_LIGHT)
    val proximitySensor: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_PROXIMITY)
    val lux get() = sensorLux ?: camera.lux
    val isNight: Boolean
        get() = settings.night && NightSchedule.isNight(minuteOfDay(), settings.nightStart, settings.nightEnd)
    private val wantsCamera get() = settings.motion && limits.camera && (!isNight || settings.nightMotion)

    private val ticker = object : Runnable {
        override fun run() {
            tick()
            handler.postDelayed(this, 1000)
        }
    }

    private val sensorListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            when (event.sensor.type) {
                Sensor.TYPE_LIGHT -> sensorLux = event.values[0]
                // A hand held close wakes the panel even when the camera does not work.
                Sensor.TYPE_PROXIMITY -> if (event.values[0] < minOf(5f, event.sensor.maximumRange)) motion()
            }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
    }

    @SuppressLint("WakelockTimeout") // Held for as long as the screen is off. Released when it lights up.
    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            camera.relearn()
            if (intent.action == Intent.ACTION_SCREEN_OFF) {
                controller.turnOff(clock())
                // Without this the processor sleeps and the camera never sees anyone.
                if (wantsCamera) stayAwake.acquire()
            } else {
                stayAwake.release()
                poweredOffAt = 0
                controller.activity(clock())
            }
            render()
        }
    }

    fun start() {
        if (started) return
        started = true
        camera.onMotion = ::motion
        context.registerReceiver(screenReceiver, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_SCREEN_ON) })
        listOfNotNull(lightSensor, proximitySensor).forEach {
            sensors.registerListener(sensorListener, it, SensorManager.SENSOR_DELAY_NORMAL)
        }
        handler.post(ticker)
    }

    /** Called while the activity is visible, which is when Android permits the camera service. */
    fun onVisible() {
        start()
        if (settings.motion && context.checkSelfPermission(android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            MotionService.start(context)
        } else {
            MotionService.stop(context)
        }
    }

    /**
     * Returns true when the touch was aimed at a dark panel and should not reach the dashboard. The camera
     * often sees the arm and lights the panel just before the finger lands, so that counts as dark too.
     */
    fun touch(): Boolean {
        val wasOff = controller.state == ScreenState.OFF || clock() - litByMotionAt < BLIND_TOUCH_MS
        touchedAt = clock()
        if (controller.activity(clock())) changed()
        return wasOff
    }

    fun motion() {
        val wasOff = controller.state == ScreenState.OFF
        movedAt = clock()
        val woke = controller.motion(clock())
        if (woke && wasOff) litByMotionAt = clock()
        if (woke) changed()
        if (controller.state == ScreenState.ON) wakeHardware()
    }

    fun turnOff() {
        controller.turnOff(clock())
        changed()
    }

    fun tick() {
        val now = clock()
        readPower()
        camera.update(wantsCamera, limits.frameFactor)
        if (keepAwake) controller.activity(now)
        val before = controller.state
        controller.tick(now, timings())
        if (controller.state != before) changed() else render()

        if (poweredOffAt > 0 && !power.isInteractive && now - poweredOffAt > 30_000 && !(wantsCamera && camera.healthy)) {
            // Nothing could wake a powered-off panel now, so fall back to a black picture that reacts to touch.
            PanelLog.add("Camera unavailable while powered off. Waking the panel")
            poweredOffAt = 0
            wakeHardware()
        }
        maintain(now)
        onTick()
    }

    /** Nobody is using the panel, so it may be away for a few seconds. */
    fun isQuiet(requested: Boolean) = !keepAwake &&
        UpdateMoment.isQuiet(controller.state == ScreenState.OFF, clock() - touchedAt, clock() - movedAt, requested)

    fun timings(): ScreenTimings {
        val (dim, off) = if (isNight) settings.nightDimAfter to settings.nightOffAfter else settings.dimAfter to settings.offAfter
        return ScreenTimings((dim * 1000 * limits.timeoutFactor).toLong(), (off * 1000 * limits.timeoutFactor).toLong())
    }

    private fun changed() {
        camera.relearn()
        render()
        if (controller.state == ScreenState.OFF && settings.darkMode == DarkMode.POWER_OFF && power.isInteractive &&
            kiosk.canPowerOff && wantsCamera && camera.healthy && MotionService.running
        ) {
            if (kiosk.powerOff()) poweredOffAt = clock()
        }
    }

    private fun render() {
        brightness = when (controller.state) {
            ScreenState.ON -> onBrightness()
            ScreenState.DIM -> minOf(settings.dimLevel, onBrightness())
            ScreenState.OFF -> 0
        }
        host?.showScreen(controller.state, brightness)
    }

    private fun onBrightness(): Int {
        val ceiling = minOf(if (isNight) settings.nightBrightness else settings.dayBrightness, limits.maxBrightness)
        val light = lux
        if (!settings.autoBrightness || light == null) return ceiling
        // While dark the camera sees the room without our own light. Only follow while lit.
        return follower.update(light, minOf(settings.minBrightness, ceiling), ceiling)
    }

    private fun wakeHardware() {
        if (!power.isInteractive) wakeScreen.acquire(3000)
    }

    private fun readPower() {
        val battery = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE, 100)?.coerceAtLeast(1) ?: 100
        val tenths = battery?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE) ?: Int.MIN_VALUE
        reading = PowerReading(
            temperature = if (tenths == Int.MIN_VALUE) null else tenths / 10f,
            plugged = (battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 1) ?: 1) != 0,
            percent = (battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, scale) ?: scale) * 100 / scale,
            thermalStatus = power.currentThermalStatus,
        )
        val before = limits.level
        limits = policy.evaluate(reading, settings.hotAt, settings.criticalAt, settings.saveOnBattery)
        if (limits.level != before) PanelLog.add("Power: ${limits.level}, ${reading.temperature} C, ${reading.percent} %")
    }

    /** Reloads only while nobody can see it. */
    private fun maintain(now: Long) {
        if (controller.state != ScreenState.OFF || testPage) return
        val today = calendar().get(Calendar.DAY_OF_YEAR)
        val sinceDue = minuteOfDay() - settings.nightlyReloadAt
        if (settings.nightlyReload && reloadedDay != today && sinceDue in 0..59) {
            reloadedDay = today
            reloadedAt = now
            host?.reloadPage("nightly refresh")
            return
        }
        if (now - reloadedAt < 30 * 60_000) return
        val memory = ActivityManager.MemoryInfo().also(context.getSystemService(ActivityManager::class.java)::getMemoryInfo)
        if (memory.lowMemory) {
            reloadedAt = now
            host?.reloadPage("low memory")
        }
    }

    private fun minuteOfDay() = calendar().let { it.get(Calendar.HOUR_OF_DAY) * 60 + it.get(Calendar.MINUTE) }

    private companion object {
        const val BLIND_TOUCH_MS = 700L
    }
}
