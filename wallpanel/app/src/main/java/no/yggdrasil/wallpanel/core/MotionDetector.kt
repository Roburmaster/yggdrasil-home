package no.yggdrasil.wallpanel.core

import kotlin.math.abs

/** Average brightness per cell. The only camera data that leaves the camera callback. */
object LumaGrid {
    const val WIDTH = 32
    const val HEIGHT = 24
    const val SIZE = WIDTH * HEIGHT

    fun reduce(luma: ByteArray, width: Int, height: Int, rowStride: Int, out: FloatArray = FloatArray(SIZE)): FloatArray {
        require(width >= WIDTH && height >= HEIGHT) { "Frame too small: ${width}x$height" }
        for (cy in 0 until HEIGHT) {
            val y0 = cy * height / HEIGHT
            val y1 = (cy + 1) * height / HEIGHT
            for (cx in 0 until WIDTH) {
                val x0 = cx * width / WIDTH
                val x1 = (cx + 1) * width / WIDTH
                var sum = 0
                var count = 0
                var y = y0
                while (y < y1) {
                    var x = x0
                    while (x < x1) {
                        sum += luma[y * rowStride + x].toInt() and 0xFF
                        count++
                        x += 2
                    }
                    y += 2
                }
                out[cy * WIDTH + cx] = sum.toFloat() / count
            }
        }
        return out
    }
}

/** Coarse areas of the picture that must not wake the screen, such as a window or a TV. */
class IgnoreMask(private val cells: BooleanArray = BooleanArray(COLUMNS * ROWS)) {
    fun ignored(column: Int, row: Int) = cells[row * COLUMNS + column]
    fun toggled(column: Int, row: Int) = IgnoreMask(cells.copyOf().also { it[row * COLUMNS + column] = !it[row * COLUMNS + column] })
    fun ignoresGrid(index: Int) =
        ignored(index % LumaGrid.WIDTH * COLUMNS / LumaGrid.WIDTH, index / LumaGrid.WIDTH * ROWS / LumaGrid.HEIGHT)

    fun encode() = cells.joinToString("") { if (it) "1" else "0" }

    companion object {
        const val COLUMNS = 8
        const val ROWS = 6
        fun decode(text: String) =
            if (text.length == COLUMNS * ROWS) IgnoreMask(BooleanArray(text.length) { text[it] == '1' }) else IgnoreMask()
    }
}

class MotionResult(
    val motion: Boolean,
    val lightChange: Boolean,
    val learning: Boolean,
    /** Share of the watched area that changed, 0..1. */
    val changed: Float,
    val meanLuma: Float,
    val changedCells: BooleanArray,
)

/**
 * Compares each frame with a slowly learned background. A room light being switched changes
 * every cell alike and is subtracted, so only local changes count as movement.
 */
class MotionDetector {
    private val background = FloatArray(LumaGrid.SIZE)
    private val noise = FloatArray(LumaGrid.SIZE)
    private val sorted = FloatArray(LumaGrid.SIZE)
    private var learned = 0
    private var streak = 0

    /** Forget the background, e.g. after our own screen lit up or went dark. */
    fun reset() {
        learned = 0
        streak = 0
    }

    fun process(grid: FloatArray, sensitivity: Int, mask: IgnoreMask = NO_MASK): MotionResult {
        val level = sensitivity.coerceIn(1, 10)
        val mean = grid.average().toFloat()
        val changedCells = BooleanArray(LumaGrid.SIZE)
        if (learned < LEARN_FRAMES) {
            for (i in grid.indices) {
                if (learned == 0) {
                    background[i] = grid[i]
                    noise[i] = 1f
                } else {
                    noise[i] += 0.3f * (abs(grid[i] - background[i]) - noise[i])
                    background[i] += 0.5f * (grid[i] - background[i])
                }
            }
            learned++
            return MotionResult(false, false, true, 0f, mean, changedCells)
        }

        for (i in grid.indices) sorted[i] = grid[i] - background[i]
        sorted.sort()
        val shift = sorted[sorted.size / 2]

        val base = 4f + (10 - level) * 2.2f
        val raw = BooleanArray(LumaGrid.SIZE) {
            !mask.ignoresGrid(it) && abs(grid[it] - background[it] - shift) > maxOf(base, 4f * noise[it])
        }
        var count = 0
        var watched = 0
        for (i in raw.indices) {
            if (mask.ignoresGrid(i)) continue
            watched++
            // A lone cell is noise. Something moving always covers neighbouring cells.
            if (raw[i] && hasNeighbour(raw, i)) {
                changedCells[i] = true
                count++
            }
        }
        val fraction = if (watched == 0) 0f else count.toFloat() / watched

        if (abs(shift) > LIGHT_SHIFT || fraction > LIGHT_FRACTION) {
            reset()
            return MotionResult(false, true, true, fraction, mean, changedCells)
        }

        for (i in grid.indices) {
            val diff = grid[i] - background[i]
            background[i] += (if (raw[i]) 0.02f else 0.06f) * diff
            if (!raw[i]) noise[i] += 0.03f * (abs(diff - shift) - noise[i])
        }

        val needed = 0.008f + (10 - level) * 0.005f
        streak = if (fraction >= needed) streak + 1 else 0
        return MotionResult(streak >= CONFIRM_FRAMES, false, false, fraction, mean, changedCells)
    }

    private fun hasNeighbour(raw: BooleanArray, i: Int): Boolean {
        val x = i % LumaGrid.WIDTH
        return (x > 0 && raw[i - 1]) || (x < LumaGrid.WIDTH - 1 && raw[i + 1]) ||
            (i >= LumaGrid.WIDTH && raw[i - LumaGrid.WIDTH]) ||
            (i + LumaGrid.WIDTH < raw.size && raw[i + LumaGrid.WIDTH])
    }

    companion object {
        const val LEARN_FRAMES = 4
        const val CONFIRM_FRAMES = 2
        private const val LIGHT_SHIFT = 14f
        private const val LIGHT_FRACTION = 0.7f
        private val NO_MASK = IgnoreMask()
    }
}
