package no.yggdrasil.wallpanel

import no.yggdrasil.wallpanel.core.Backoff
import no.yggdrasil.wallpanel.core.Brightness
import no.yggdrasil.wallpanel.core.BrightnessFollower
import no.yggdrasil.wallpanel.core.CameraRetry
import no.yggdrasil.wallpanel.core.NightSchedule
import no.yggdrasil.wallpanel.core.Pin
import no.yggdrasil.wallpanel.core.PinAttempts
import no.yggdrasil.wallpanel.core.PowerLevel
import no.yggdrasil.wallpanel.core.PowerPolicy
import no.yggdrasil.wallpanel.core.PowerReading
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.core.RecoveryPolicy
import no.yggdrasil.wallpanel.core.RestartBudget
import no.yggdrasil.wallpanel.core.ScreenController
import no.yggdrasil.wallpanel.core.ScreenState
import no.yggdrasil.wallpanel.core.ScreenTimings
import no.yggdrasil.wallpanel.core.ServerAddress
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenControllerTest {
    private val timings = ScreenTimings(dimAfter = 60_000, offAfter = 180_000)
    private val screen = ScreenController(0)

    @Test fun `dims, then goes dark`() {
        assertEquals(ScreenState.ON, screen.tick(59_999, timings))
        assertEquals(ScreenState.DIM, screen.tick(60_000, timings))
        assertEquals(ScreenState.OFF, screen.tick(180_000, timings))
    }

    @Test fun `movement and touch keep it on`() {
        screen.motion(50_000)
        assertEquals(ScreenState.ON, screen.tick(100_000, timings))
        assertFalse(screen.activity(100_000))
        assertEquals(ScreenState.ON, screen.tick(159_000, timings))
    }

    @Test fun `movement wakes it, but not the change of light when it went dark`() {
        screen.tick(180_000, timings)
        assertFalse(screen.motion(180_500))
        assertEquals(ScreenState.OFF, screen.state)
        assertTrue(screen.motion(182_500))
        assertEquals(ScreenState.ON, screen.state)
    }

    @Test fun `touch wakes it at once`() {
        screen.tick(180_000, timings)
        assertTrue(screen.activity(180_001))
        assertEquals(ScreenState.ON, screen.tick(180_002, timings))
    }

    @Test fun `zero means never`() {
        assertEquals(ScreenState.ON, screen.tick(9_000_000, ScreenTimings(0, 0)))
        assertEquals(ScreenState.OFF, screen.tick(9_000_000, ScreenTimings(0, 60_000)))
    }

    @Test fun `longer times do not light a dark screen by themselves`() {
        screen.tick(180_000, timings)
        assertEquals(ScreenState.OFF, screen.tick(181_000, ScreenTimings(600_000, 900_000)))
    }
}

class LightTest {
    @Test fun `night may cross midnight`() {
        assertTrue(NightSchedule.isNight(23 * 60, 22 * 60, 6 * 60))
        assertTrue(NightSchedule.isNight(5 * 60, 22 * 60, 6 * 60))
        assertFalse(NightSchedule.isNight(6 * 60, 22 * 60, 6 * 60))
        assertTrue(NightSchedule.isNight(60, 0, 120))
        assertFalse(NightSchedule.isNight(60, 60, 60))
    }

    @Test fun `brightness follows the light between the limits`() {
        assertEquals(10, Brightness.fromLux(0f, 10, 80))
        assertEquals(80, Brightness.fromLux(5000f, 10, 80))
        assertTrue(Brightness.fromLux(20f, 10, 80) in 35..60)
        assertEquals(50, Brightness.fromLux(5000f, 50, 20))
    }

    @Test fun `small changes in light do not make the screen flicker`() {
        val follower = BrightnessFollower()
        val first = follower.update(100f, 10, 80)
        repeat(50) { assertEquals(first, follower.update(100f + it % 5, 10, 80)) }
        repeat(50) { follower.update(0f, 10, 80) }
        assertTrue(follower.update(0f, 10, 80) < 16)
    }

    @Test fun `exposure gives a believable light level`() {
        // f/2.0, 1/30 s, ISO 200 is an ordinary living room.
        assertTrue(Brightness.luxFromExposure(1 / 30.0, 200, 2f)!! in 100f..200f)
        assertNull(Brightness.luxFromExposure(0.0, 200, 2f))
    }
}

class PowerPolicyTest {
    @Test fun `tells the server about the battery once it has been read`() {
        assertEquals("72; plugged=yes", PowerReading(20f, true, 72).report())
        assertEquals("0; plugged=no", PowerReading(20f, false, 0).report())
        assertEquals(null, PowerReading(null, true, -1).report())
    }

    private val policy = PowerPolicy()
    private fun at(t: Float?, plugged: Boolean = true, percent: Int = 100, status: Int = 0) =
        policy.evaluate(PowerReading(t, plugged, percent, status), 43, 50, true)

    @Test fun `heat reduces work, and critical heat stops the camera`() {
        assertEquals(PowerLevel.NORMAL, at(35f).level)
        assertEquals(PowerLevel.HOT, at(43f).level)
        assertTrue(at(44f).camera)
        assertFalse(at(50f).camera)
    }

    @Test fun `it must cool down before returning to normal`() {
        at(51f)
        assertEquals(PowerLevel.CRITICAL, at(48f).level)
        assertEquals(PowerLevel.HOT, at(46f).level)
        assertEquals(PowerLevel.HOT, at(41f).level)
        assertEquals(PowerLevel.NORMAL, at(39f).level)
    }

    @Test fun `low battery saves power only without a charger`() {
        assertEquals(PowerLevel.SAVING, at(30f, plugged = false, percent = 20).level)
        assertEquals(PowerLevel.NORMAL, at(30f, plugged = false, percent = 60).level)
        assertEquals(PowerLevel.NORMAL, at(30f, plugged = true, percent = 20).level)
    }

    @Test fun `Android's own heat warning counts, and a missing thermometer is fine`() {
        assertEquals(PowerLevel.HOT, at(30f, status = 3).level)
        assertEquals(PowerLevel.NORMAL, at(null).level)
    }
}

class ServerAddressTest {
    private fun url(text: String) = ServerAddress.of(text)?.url

    @Test fun `fills in what is missing`() {
        assertEquals("https://10.0.0.10:8099/", url(" 10.0.0.10 "))
        assertEquals("https://10.0.0.10:8099/", url("https://10.0.0.10:8099/"))
        assertEquals("https://homeassistant.local:8099/", url("HomeAssistant.local"))
        assertEquals("https://home.example:9443/", url("home.example:9443/some/page?x=1"))
        assertEquals("https://home.example/", url("https://home.example:443"))
    }

    @Test fun `refuses unsafe and broken addresses`() {
        assertEquals(ServerAddress.Invalid.INSECURE, ServerAddress.parse("http://10.0.0.10:8099"))
        assertEquals(ServerAddress.Invalid.EMPTY, ServerAddress.parse("  "))
        for (bad in listOf("javascript:alert(1)", "https://", "file:///etc", "a b", "https://user:pw@host", "https://host:99999", "ftp://host"))
            assertEquals(bad, ServerAddress.Invalid.MALFORMED, ServerAddress.parse(bad))
    }

    @Test fun `only its own pages belong to it`() {
        val address = ServerAddress.of("10.0.0.10")!!
        assertTrue(address.owns("https://10.0.0.10:8099/assets/x.js"))
        for (other in listOf("https://10.0.0.10/", "http://10.0.0.10:8099/", "https://10.0.0.10.evil.com:8099/",
            "https://10.0.0.10:8099@evil.com/", "https://evil.com/?https://10.0.0.10:8099/", null, "about:blank"))
            assertFalse("$other", address.owns(other))
    }
}

class RecoveryPolicyTest {
    private val policy = RecoveryPolicy()

    @Test fun `a running dashboard survives an outage without a reload`() {
        policy.pageFinished()
        assertFalse(policy.probed(ProbeResult.OK))
        repeat(5) { assertFalse(policy.probed(ProbeResult.OFFLINE)) }
        assertFalse(policy.probed(ProbeResult.OK))
    }

    @Test fun `a page that failed is loaded again on contact`() {
        policy.pageFailed()
        assertFalse(policy.probed(ProbeResult.OFFLINE))
        assertTrue(policy.probed(ProbeResult.UNPAIRED))
    }

    @Test fun `a page that started during an outage is loaded again once`() {
        policy.pageFinished()
        policy.probed(ProbeResult.SERVER_ERROR)
        assertTrue(policy.probed(ProbeResult.OK))
        policy.pageStarted()
        policy.pageFinished()
        assertFalse(policy.probed(ProbeResult.OK))
    }

    @Test fun `a failed page stays failed when the browser reports it as finished`() {
        policy.pageFailed()
        policy.pageFinished()
        assertEquals(RecoveryPolicy.PageState.FAILED, policy.page)
    }

    @Test fun `waits longer and longer, also when only the browser fails`() {
        assertEquals(listOf(3000L, 6000L, 12000L, 24000L, 48000L, 60000L, 60000L), (0..6).map(Backoff::delay))
        var previous = 0L
        repeat(6) {
            policy.pageStarted()
            policy.pageFailed()
            assertTrue(policy.probed(ProbeResult.OK))
            assertTrue(policy.nextProbe(false) >= previous)
            previous = policy.nextProbe(false)
        }
        assertEquals(60_000, previous)
    }

    @Test fun `checks less often in the dark`() {
        policy.pageFinished()
        policy.probed(ProbeResult.OK)
        assertTrue(policy.nextProbe(true) > policy.nextProbe(false))
    }
}

class GuardsTest {
    @Test fun `restarts are limited within the period`() {
        val budget = RestartBudget(3, 1000)
        assertTrue(budget.allow(0) && budget.allow(1) && budget.allow(2))
        assertFalse(budget.allow(500))
        assertTrue(budget.allow(1001))
        assertFalse(RestartBudget(2, 1000, budget.history).allow(1001))
    }

    @Test fun `a clock set back does not block restarts`() {
        assertTrue(RestartBudget(1, 1000, listOf(99_999)).allow(5))
    }

    @Test fun `the camera can start with the old interface and still try both`() {
        val retry = CameraRetry(first = CameraRetry.Engine.CAMERA1)
        assertEquals(CameraRetry.Engine.CAMERA1, retry.engine)
        repeat(3) { retry.failed() }
        assertEquals(CameraRetry.Engine.CAMERA2, retry.engine)
        retry.succeeded()
        assertEquals(CameraRetry.Engine.CAMERA2, retry.engine)
        assertFalse(retry.exhausted)
    }

    @Test fun `the camera tries both interfaces, then rests`() {
        val retry = CameraRetry()
        val engines = (1..6).map { retry.failed() }
        assertEquals(CameraRetry.Engine.CAMERA2, engines[1].engine)
        assertEquals(CameraRetry.Engine.CAMERA1, engines[2].engine)
        assertTrue(retry.exhausted)
        assertEquals(60_000, engines[5].delayMs)
    }

    @Test fun `the camera stays with the interface that works`() {
        val retry = CameraRetry()
        repeat(3) { retry.failed() }
        retry.succeeded()
        assertEquals(CameraRetry.Engine.CAMERA1, retry.engine)
        assertFalse(retry.exhausted)
        retry.failed()
        assertEquals(CameraRetry.Engine.CAMERA1, retry.engine)
    }

    @Test fun `the code is stored as a salted hash`() {
        val stored = Pin.hash("4711")
        assertTrue(Pin.matches("4711", stored))
        assertFalse(Pin.matches("4712", stored))
        assertFalse(Pin.matches("", stored))
        // Ten digits, because four can turn up in a random hash by chance.
        assertFalse(Pin.hash("4711471147").contains("4711471147"))
        assertFalse(stored == Pin.hash("4711"))
        assertFalse(Pin.matches("4711", "broken"))
    }

    @Test fun `wrong codes lead to a growing wait`() {
        var attempts = PinAttempts()
        repeat(4) { attempts = attempts.failed(0) }
        assertEquals(0, attempts.waitMs(0))
        attempts = attempts.failed(0)
        assertEquals(30_000, attempts.waitMs(0))
        attempts = attempts.failed(30_000)
        assertEquals(60_000, attempts.waitMs(30_000))
        assertEquals("a clock set far back must not lock anyone out for ever", 900_000, attempts.waitMs(-99_999_999))
    }
}
