package no.yggdrasil.wallpanel.camera

import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader

object QrReader {
    private val hints = mapOf(
        DecodeHintType.TRY_HARDER to true,
        DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
    )

    fun read(frame: LumaFrame): String? {
        // The last row may be shorter than the row stride. The reader wants a complete rectangle.
        val packed = ByteArray(frame.width * frame.height)
        for (y in 0 until frame.height) {
            System.arraycopy(frame.data, y * frame.rowStride, packed, y * frame.width, frame.width)
        }
        // Front cameras may deliver a mirrored picture.
        return decode(packed, frame, false) ?: decode(packed, frame, true)
    }

    private fun decode(data: ByteArray, frame: LumaFrame, mirrored: Boolean) = runCatching {
        val source = PlanarYUVLuminanceSource(
            // The constructor mirrors the array in place, so it gets its own copy.
            if (mirrored) data.copyOf() else data,
            frame.width, frame.height, 0, 0, frame.width, frame.height, mirrored,
        )
        QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source)), hints).text
    }.getOrNull()
}
