package no.yggdrasil.wallpanel.core

import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.pow

enum class ScreenState { ON, DIM, OFF }

/** Milliseconds since the last activity. 0 means never. */
data class ScreenTimings(val dimAfter: Long, val offAfter: Long)

/** Decides when the screen is on, dimmed or dark. Times are monotonic milliseconds. */
class ScreenController(now: Long) {
    var state = ScreenState.ON
        private set
    private var lastActivity = now
    private var darkenedAt = Long.MIN_VALUE / 2

    /** A touch or another certain sign of a person. Returns true when the screen was not fully on. */
    fun activity(now: Long): Boolean {
        lastActivity = now
        val woke = state != ScreenState.ON
        state = ScreenState.ON
        return woke
    }

    /**
     * Movement seen by the camera. Ignored just after the screen got darker, because the light
     * from the screen itself changes the room and would wake it again at once.
     */
    fun motion(now: Long): Boolean {
        if (state != ScreenState.ON && now - darkenedAt < SETTLE_MS) return false
        return activity(now)
    }

    fun tick(now: Long, timings: ScreenTimings): ScreenState {
        val idle = now - lastActivity
        val target = when {
            timings.offAfter > 0 && idle >= timings.offAfter -> ScreenState.OFF
            timings.dimAfter > 0 && idle >= timings.dimAfter -> ScreenState.DIM
            else -> ScreenState.ON
        }
        // Waiting only ever darkens the screen. Waking takes activity.
        if (target > state) darken(now, target)
        return state
    }

    fun turnOff(now: Long) {
        if (state != ScreenState.OFF) darken(now, ScreenState.OFF)
    }

    private fun darken(now: Long, target: ScreenState) {
        state = target
        darkenedAt = now
    }

    companion object {
        const val SETTLE_MS = 2000L
    }
}

object NightSchedule {
    /** Minutes since midnight. The period may cross midnight. */
    fun isNight(minute: Int, start: Int, end: Int) =
        if (start <= end) minute in start until end else minute >= start || minute < end
}

object Brightness {
    /** Eyes respond to light roughly logarithmically. 400 lux is a well lit room. */
    fun fromLux(lux: Float, min: Int, max: Int): Int {
        val share = (log10(1f + lux.coerceAtLeast(0f)) / log10(401f)).coerceIn(0f, 1f)
        return (min + (max.coerceAtLeast(min) - min) * share).toInt()
    }

    /** Rough room light from what the camera's automatic exposure settled on. */
    fun luxFromExposure(exposureSeconds: Double, iso: Int, aperture: Float): Float? {
        if (exposureSeconds <= 0 || iso <= 0 || aperture <= 0) return null
        return (2.5 * aperture.toDouble().pow(2) / exposureSeconds * 100 / iso).toFloat()
    }
}

/** Smooths room light and holds the brightness still until the change is worth seeing. */
class BrightnessFollower {
    private var lux = Float.NaN
    private var level = -1

    fun update(sample: Float, min: Int, max: Int): Int {
        lux = if (lux.isNaN()) sample else lux + 0.25f * (sample - lux)
        val target = Brightness.fromLux(lux, min, max)
        if (level !in min..max || abs(target - level) >= 4) level = target
        return level
    }
}

enum class PowerLevel { NORMAL, SAVING, HOT, CRITICAL }

data class PowerReading(val temperature: Float?, val plugged: Boolean, val percent: Int, val thermalStatus: Int = 0) {
    /** What the server needs to keep the battery between two limits. Null until the battery has been read. */
    fun report() = if (percent in 0..100) "$percent; plugged=" + (if (plugged) "yes" else "no") else null
}

data class PowerLimits(val level: PowerLevel, val frameFactor: Int, val camera: Boolean, val maxBrightness: Int, val timeoutFactor: Float)

/** Protects a panel that is on charge around the clock: heat first, then an empty battery. */
class PowerPolicy {
    private var level = PowerLevel.NORMAL

    fun evaluate(reading: PowerReading, hotAt: Int, criticalAt: Int, saveOnBattery: Boolean): PowerLimits {
        val t = reading.temperature ?: 0f
        // Android's thermal scale: 3 is severe, 4 is critical.
        val hot = t >= hotAt || reading.thermalStatus >= 3
        val critical = t >= criticalAt || reading.thermalStatus >= 4
        level = when {
            critical || (level == PowerLevel.CRITICAL && t > criticalAt - COOL_DOWN) -> PowerLevel.CRITICAL
            hot || (level >= PowerLevel.HOT && t > hotAt - COOL_DOWN) -> PowerLevel.HOT
            saveOnBattery && !reading.plugged && reading.percent in 0..30 -> PowerLevel.SAVING
            else -> PowerLevel.NORMAL
        }
        return when (level) {
            PowerLevel.NORMAL -> PowerLimits(level, 1, true, 100, 1f)
            PowerLevel.SAVING -> PowerLimits(level, 2, true, 50, 0.5f)
            PowerLevel.HOT -> PowerLimits(level, 3, true, 45, 0.5f)
            PowerLevel.CRITICAL -> PowerLimits(level, 3, false, 20, 0.25f)
        }
    }

    private companion object {
        const val COOL_DOWN = 3
    }
}
