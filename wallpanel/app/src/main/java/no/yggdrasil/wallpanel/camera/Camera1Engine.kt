@file:Suppress("DEPRECATION") // Kept on purpose: the fallback for drivers where Camera2 does not work.

package no.yggdrasil.wallpanel.camera

import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.Camera
import android.os.Handler
import android.os.HandlerThread

class Camera1Engine : CameraEngine {
    private val thread = HandlerThread("camera1").apply { start() }
    private val handler = Handler(thread.looper)
    private var camera: Camera? = null
    private var texture: SurfaceTexture? = null
    private var stopped = false
    override var description = "Camera1"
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

    private fun open(request: CameraRequest) {
        if (stopped) return
        val count = Camera.getNumberOfCameras()
        if (count == 0) return fail(request, "No camera")
        val info = Camera.CameraInfo()
        val id = (0 until count).firstOrNull {
            Camera.getCameraInfo(it, info)
            info.facing == Camera.CameraInfo.CAMERA_FACING_FRONT
        } ?: 0
        val opened = Camera.open(id)
        camera = opened
        val parameters = opened.parameters
        val size = parameters.supportedPreviewSizes
            .filter { it.width >= request.minWidth && it.height >= request.minHeight }
            .minByOrNull { it.width * it.height } ?: parameters.previewSize
        parameters.setPreviewSize(size.width, size.height)
        parameters.previewFormat = ImageFormat.NV21
        parameters.supportedPreviewFpsRange?.minByOrNull { it[1] }?.let { parameters.setPreviewFpsRange(it[0], it[1]) }
        opened.parameters = parameters
        description = "Camera1 #$id ${size.width}x${size.height}"

        opened.setErrorCallback { error, _ -> fail(request, "Device error $error") }
        // One buffer, handed back when the next picture is due. Until then the driver has nowhere to copy pictures.
        opened.addCallbackBuffer(ByteArray(size.width * size.height * 3 / 2))
        opened.setPreviewCallbackWithBuffer { data, source ->
            if (data != null && !stopped) {
                // NV21 starts with the complete brightness plane.
                request.onFrame(LumaFrame(data, size.width, size.height, size.width, null))
                handler.postDelayed({ if (!stopped) runCatching { source.addCallbackBuffer(data) } }, request.intervalMs())
            }
        }
        // Some drivers deliver nothing without a surface. This one is never drawn.
        texture = SurfaceTexture(0).also(opened::setPreviewTexture)
        opened.startPreview()
    }

    private fun fail(request: CameraRequest, message: String) {
        if (!stopped) request.onError(message)
    }

    override fun stop() {
        handler.post {
            stopped = true
            runCatching {
                camera?.setPreviewCallbackWithBuffer(null)
                camera?.stopPreview()
            }
            runCatching { camera?.release() }
            runCatching { texture?.release() }
            thread.quitSafely()
        }
    }
}
