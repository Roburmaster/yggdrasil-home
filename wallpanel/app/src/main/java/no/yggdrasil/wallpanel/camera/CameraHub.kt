package no.yggdrasil.wallpanel.camera

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import no.yggdrasil.wallpanel.core.CameraRetry
import no.yggdrasil.wallpanel.core.LumaGrid
import no.yggdrasil.wallpanel.core.MotionDetector
import no.yggdrasil.wallpanel.core.MotionResult
import no.yggdrasil.wallpanel.data.Settings
import no.yggdrasil.wallpanel.system.PanelLog

enum class CameraStatus { OFF, NO_PERMISSION, STARTING, RUNNING, RETRYING }

/** Keeps one camera engine alive and turns its frames into movement. Used from the main thread. */
class CameraHub(
    private val context: Context,
    private val settings: Settings,
    first: CameraRetry.Engine = Camera2Engine.preferred(context),
    private val engines: (CameraRetry.Engine) -> CameraEngine = {
        if (it == CameraRetry.Engine.CAMERA2) Camera2Engine(context) else Camera1Engine()
    },
) {
    private val main = Handler(Looper.getMainLooper())
    private val detector = MotionDetector()
    private val retry = CameraRetry(first = first)
    private var engine: CameraEngine? = null
    private var generation = 0
    private var wanted = false
    private var retryAt = 0L
    private var startedAt = 0L
    @Volatile private var relearn = false
    @Volatile private var interval = 250L

    var onMotion: () -> Unit = {}
    /** Preview for the settings page: the cell averages and what changed. */
    var onAnalysis: ((FloatArray, MotionResult) -> Unit)? = null
    /** Receives whole frames on the camera thread while a QR code is being read. */
    @Volatile private var frameReader: ((LumaFrame) -> Unit)? = null

    var status = CameraStatus.OFF
        private set
    var lastError: String? = null
        private set
    var lastFrameAt = 0L
        private set
    var frames = 0L
        private set
    var lux: Float? = null
        private set
    var lastResult: MotionResult? = null
        private set
    val description get() = engine?.description ?: "-"
    val healthy get() = status == CameraStatus.RUNNING && SystemClock.elapsedRealtime() - lastFrameAt < STALL_MS

    /** Call every second. Starts, stops and restarts the camera as needed. */
    fun update(want: Boolean, frameFactor: Int) {
        interval = 1000L / settings.framesPerSecond * frameFactor
        val now = SystemClock.elapsedRealtime()
        wanted = want || frameReader != null
        if (!wanted) {
            if (engine != null) shutDown()
            status = CameraStatus.OFF
            return
        }
        if (context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            if (engine != null) shutDown()
            status = CameraStatus.NO_PERMISSION
            return
        }
        if (engine == null) {
            if (now >= retryAt) startUp(now)
        } else if (now - maxOf(lastFrameAt, startedAt) > STALL_MS) {
            failed("No frames for ${STALL_MS / 1000} s")
        }
    }

    /** Our own screen just changed the light in the room. */
    fun relearn() {
        relearn = true
    }

    fun readFrames(reader: ((LumaFrame) -> Unit)?) {
        frameReader = reader
        if (engine != null) shutDown()
        retryAt = 0
        relearn = true
    }

    fun stop() {
        wanted = false
        shutDown()
        status = CameraStatus.OFF
    }

    private fun startUp(now: Long) {
        val run = ++generation
        val reading = frameReader
        startedAt = now
        status = CameraStatus.STARTING
        relearn = true
        engine = engines(retry.engine).also {
            it.start(CameraRequest(
                minWidth = if (reading == null) 320 else 1024,
                minHeight = if (reading == null) 240 else 720,
                intervalMs = { if (reading == null) interval else 200L },
                onFrame = { frame -> analyse(run, frame) },
                onError = { message -> main.post { if (run == generation) failed(message) } },
            ))
        }
    }

    private fun analyse(run: Int, frame: LumaFrame) {
        frameReader?.invoke(frame)
        val grid = LumaGrid.reduce(frame.data, frame.width, frame.height, frame.rowStride)
        if (relearn) {
            relearn = false
            detector.reset()
        }
        val result = detector.process(grid, settings.sensitivity, settings.mask)
        val light = frame.lux
        main.post {
            if (run != generation) return@post
            if (status != CameraStatus.RUNNING) {
                status = CameraStatus.RUNNING
                retry.succeeded()
                PanelLog.add("Camera running: $description")
            }
            lastFrameAt = SystemClock.elapsedRealtime()
            frames++
            lux = light
            lastResult = result
            onAnalysis?.invoke(grid, result)
            // Movement seen before a pending relearn belongs to the old light.
            if (result.motion && !relearn) onMotion()
        }
    }

    private fun failed(message: String) {
        val attempt = retry.failed()
        lastError = message
        PanelLog.add("Camera failed ($message). Next try: ${attempt.engine} in ${attempt.delayMs / 1000} s")
        shutDown()
        status = CameraStatus.RETRYING
        retryAt = SystemClock.elapsedRealtime() + attempt.delayMs
    }

    private fun shutDown() {
        generation++
        engine?.stop()
        engine = null
        lux = null
    }

    companion object {
        const val STALL_MS = 12_000L
    }
}
