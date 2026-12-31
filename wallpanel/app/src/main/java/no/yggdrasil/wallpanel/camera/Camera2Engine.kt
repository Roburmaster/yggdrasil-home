package no.yggdrasil.wallpanel.camera

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.CaptureResult
import android.hardware.camera2.TotalCaptureResult
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.util.Size
import no.yggdrasil.wallpanel.core.Brightness
import no.yggdrasil.wallpanel.core.CameraRetry

class Camera2Engine(context: Context) : CameraEngine {
    private val manager = context.getSystemService(CameraManager::class.java)
    private val thread = HandlerThread("camera2").apply { start() }
    private val handler = Handler(thread.looper)
    private var device: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private var reader: ImageReader? = null
    private var stopped = false
    private var lastFrame = 0L
    private var lux: Float? = null
    override var description = "Camera2"
        private set

    override fun start(request: CameraRequest) {
        handler.post {
            try {
                open(request)
            } catch (e: Exception) {
                fail(request, "open: $e")
            }
        }
    }

    @SuppressLint("MissingPermission") // CameraHub checks before it starts an engine.
    private fun open(request: CameraRequest) {
        if (stopped) return
        val id = pickCamera(manager) ?: return fail(request, "No camera")
        val info = manager.getCameraCharacteristics(id)
        val sizes = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)
            ?.getOutputSizes(ImageFormat.YUV_420_888).orEmpty()
        val size = pickSize(sizes.toList(), request.minWidth, request.minHeight)
            ?: return fail(request, "No usable picture size")
        description = "Camera2 #$id ${size.width}x${size.height}"
        val aperture = info.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES)?.firstOrNull() ?: 2.2f
        val images = ImageReader.newInstance(size.width, size.height, ImageFormat.YUV_420_888, 2)
        reader = images
        images.setOnImageAvailableListener({ source -> deliver(source, request) }, handler)

        manager.openCamera(id, object : CameraDevice.StateCallback() {
            override fun onOpened(camera: CameraDevice) {
                if (stopped) return camera.close()
                device = camera
                try {
                    configure(camera, images, info, aperture, request)
                } catch (e: Exception) {
                    fail(request, "configure: $e")
                }
            }

            override fun onDisconnected(camera: CameraDevice) {
                camera.close()
                fail(request, "Taken by another app")
            }

            override fun onError(camera: CameraDevice, error: Int) {
                camera.close()
                fail(request, "Device error $error")
            }
        }, handler)
    }

    @Suppress("DEPRECATION") // The replacement needs level LIMITED. Old tablets are LEGACY.
    private fun configure(
        camera: CameraDevice, images: ImageReader, info: CameraCharacteristics, aperture: Float, request: CameraRequest,
    ) {
        camera.createCaptureSession(listOf(images.surface), object : CameraCaptureSession.StateCallback() {
            override fun onConfigured(configured: CameraCaptureSession) {
                if (stopped) return
                session = configured
                try {
                    val capture = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply {
                        addTarget(images.surface)
                        // The slowest range the driver offers costs the least power and heat.
                        info.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)
                            ?.minWithOrNull(compareBy({ it.upper }, { it.lower }))
                            ?.let { set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, it) }
                    }.build()
                    configured.setRepeatingRequest(capture, object : CameraCaptureSession.CaptureCallback() {
                        override fun onCaptureCompleted(s: CameraCaptureSession, r: CaptureRequest, result: TotalCaptureResult) {
                            val exposure = result.get(CaptureResult.SENSOR_EXPOSURE_TIME)
                            val iso = result.get(CaptureResult.SENSOR_SENSITIVITY)
                            lux = if (exposure == null || iso == null) null
                            else Brightness.luxFromExposure(exposure / 1e9, iso, aperture)
                        }
                    }, handler)
                } catch (e: Exception) {
                    fail(request, "capture: $e")
                }
            }

            override fun onConfigureFailed(failed: CameraCaptureSession) = fail(request, "Configuration refused")
        }, handler)
    }

    private fun deliver(source: ImageReader, request: CameraRequest) {
        try {
            val image = source.acquireLatestImage() ?: return
            image.use {
                val now = SystemClock.elapsedRealtime()
                if (stopped || now - lastFrame < request.intervalMs()) return
                lastFrame = now
                val plane = it.planes[0]
                val bytes = ByteArray(plane.buffer.remaining())
                plane.buffer.get(bytes)
                request.onFrame(LumaFrame(bytes, it.width, it.height, plane.rowStride, lux))
            }
        } catch (e: Exception) {
            fail(request, "frame: $e")
        }
    }

    private fun fail(request: CameraRequest, message: String) {
        if (!stopped) request.onError(message)
    }

    override fun stop() {
        handler.post {
            stopped = true
            runCatching { session?.close() }
            runCatching { device?.close() }
            runCatching { reader?.close() }
            thread.quitSafely()
        }
    }

    companion object {
        /**
         * On LEGACY devices Camera2 only wraps the old interface, and it runs the camera at a much larger size
         * than asked for before it scales the pictures down. The old interface skips that step.
         */
        fun preferred(context: Context): CameraRetry.Engine {
            val level = runCatching {
                val manager = context.getSystemService(CameraManager::class.java)
                pickCamera(manager)?.let { manager.getCameraCharacteristics(it).get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL) }
            }.getOrNull()
            val legacy = level == CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY
            return if (legacy) CameraRetry.Engine.CAMERA1 else CameraRetry.Engine.CAMERA2
        }

        /** The front camera when there is one, otherwise any camera. */
        fun pickCamera(manager: CameraManager): String? {
            val ids = manager.cameraIdList
            return ids.firstOrNull {
                manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_FRONT
            } ?: ids.firstOrNull()
        }

        fun pickSize(sizes: List<Size>, minWidth: Int, minHeight: Int): Size? =
            sizes.filter { it.width >= minWidth && it.height >= minHeight }.minByOrNull { it.width * it.height }
                ?: sizes.maxByOrNull { it.width * it.height }
    }
}
