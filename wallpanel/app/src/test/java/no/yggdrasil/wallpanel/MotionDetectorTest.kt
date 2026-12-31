package no.yggdrasil.wallpanel

import no.yggdrasil.wallpanel.core.IgnoreMask
import no.yggdrasil.wallpanel.core.LumaGrid
import no.yggdrasil.wallpanel.core.MotionDetector
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random

/** Simulated camera: a room with furniture, sensor noise, and people walking through it. */
class FakeRoom(seed: Long = 1, private val noise: Double = 6.0) {
    private val random = Random(seed)
    var light = 1.0

    /** Person as a dark figure: centre, width and height in pixels of a 320x240 frame. */
    fun frame(personX: Int? = null, width: Int = 40, height: Int = 130, shade: Int = 45): ByteArray {
        val data = ByteArray(STRIDE * HEIGHT)
        for (y in 0 until HEIGHT) for (x in 0 until WIDTH) {
            var v = 90.0 + 40 * (x / 80 % 2) + y / 6.0
            if (personX != null && x in personX - width / 2..personX + width / 2 && y in 70..70 + height) v = shade.toDouble()
            data[y * STRIDE + x] = (v * light + random.nextGaussian() * noise).toInt().coerceIn(0, 255).toByte()
        }
        return data
    }

    companion object {
        const val WIDTH = 320
        const val HEIGHT = 240
        const val STRIDE = 384
        fun grid(frame: ByteArray) = LumaGrid.reduce(frame, WIDTH, HEIGHT, STRIDE)
    }
}

class MotionDetectorTest {
    private val room = FakeRoom()
    private val detector = MotionDetector()

    private fun see(frame: ByteArray, sensitivity: Int = 6, mask: IgnoreMask = IgnoreMask()) =
        detector.process(FakeRoom.grid(frame), sensitivity, mask)

    private fun learn(frames: Int = 20) = repeat(frames) { see(room.frame()) }

    @Test fun `average ignores the padding at the end of each row`() {
        val frame = ByteArray(FakeRoom.STRIDE * FakeRoom.HEIGHT) { if (it % FakeRoom.STRIDE < FakeRoom.WIDTH) 100 else -1 }
        assertTrue(FakeRoom.grid(frame).all { it == 100f })
    }

    @Test fun `bright pixels are read as unsigned`() {
        assertTrue(FakeRoom.grid(ByteArray(FakeRoom.STRIDE * FakeRoom.HEIGHT) { -1 }).all { it == 255f })
    }

    @Test fun `an empty room never wakes the panel, not even at the highest sensitivity`() {
        for (sensitivity in 1..10) {
            detector.reset()
            learn(5)
            repeat(400) { assertFalse("sensitivity $sensitivity", see(room.frame(), sensitivity).motion) }
        }
    }

    @Test fun `a person walking in is seen within a second at every sensitivity`() {
        for (sensitivity in 1..10) {
            detector.reset()
            learn()
            val seenAfter = (1..4).firstOrNull { see(room.frame(20 + it * 25), sensitivity).motion }
            assertTrue("sensitivity $sensitivity", seenAfter != null)
        }
    }

    @Test fun `a distant person needs more sensitivity`() {
        fun seen(sensitivity: Int): Boolean {
            detector.reset()
            learn()
            return (1..8).any { see(room.frame(100 + it * 12, width = 16, height = 40), sensitivity).motion }
        }
        assertTrue(seen(9))
        assertFalse(seen(1))
    }

    @Test fun `one single odd picture is not movement`() {
        learn()
        assertFalse(see(room.frame(150)).motion)
        repeat(5) { assertFalse(see(room.frame()).motion) }
    }

    @Test fun `switching the room light is not movement`() {
        learn()
        for (level in listOf(1.6, 0.4, 1.0)) {
            room.light = level
            repeat(20) { assertFalse("light $level", see(room.frame()).motion) }
        }
    }

    @Test fun `slow daylight is not movement`() {
        learn()
        repeat(600) {
            room.light = 1.0 - it / 1200.0
            assertFalse(see(room.frame()).motion)
        }
    }

    @Test fun `a person is still seen after the light changed`() {
        learn()
        room.light = 0.5
        learn(10)
        assertTrue((1..4).any { see(room.frame(it * 30, shade = 10)).motion })
    }

    @Test fun `movement in an ignored area is ignored`() {
        // The person walks in the left half of the picture.
        var left = IgnoreMask()
        for (row in 0 until IgnoreMask.ROWS) for (column in 0 until 4) left = left.toggled(column, row)
        learn()
        repeat(8) { assertFalse(see(room.frame(20 + it * 10), mask = left).motion) }
        detector.reset()
        learn()
        assertTrue((1..4).any { see(room.frame(200 + it * 20), mask = left).motion })
    }

    @Test fun `ignoring everything means no movement`() {
        val all = IgnoreMask.decode("1".repeat(48))
        learn()
        repeat(6) { assertFalse(see(room.frame(it * 40), mask = all).motion) }
    }

    @Test fun `a new piece of furniture is accepted in time`() {
        learn()
        repeat(400) { see(room.frame(150)) }
        assertFalse(see(room.frame(150)).motion)
    }

    @Test fun `a nearly dark room gives no false alarm`() {
        room.light = 0.03
        learn()
        repeat(300) { assertFalse(see(room.frame(), 10).motion) }
    }

    @Test fun `the mask survives storage`() {
        val mask = IgnoreMask().toggled(3, 2).toggled(7, 5)
        assertEquals(mask.encode(), IgnoreMask.decode(mask.encode()).encode())
        assertTrue(IgnoreMask.decode(mask.encode()).ignored(7, 5))
        assertFalse(IgnoreMask.decode("garbage").ignored(3, 2))
    }
}
