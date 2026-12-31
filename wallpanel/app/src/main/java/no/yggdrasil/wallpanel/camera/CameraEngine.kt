package no.yggdrasil.wallpanel.camera

/** One brightness plane. Colour is never read, and frames are never stored or sent anywhere. */
class LumaFrame(val data: ByteArray, val width: Int, val height: Int, val rowStride: Int, val lux: Float?)

class CameraRequest(
    /** Bigger pictures are only used while reading a QR code. */
    val minWidth: Int,
    val minHeight: Int,
    val intervalMs: () -> Long,
    /** Both are called on the camera thread. */
    val onFrame: (LumaFrame) -> Unit,
    val onError: (String) -> Unit,
)

interface CameraEngine {
    val description: String
    fun start(request: CameraRequest)
    fun stop()
}
