package no.yggdrasil.wallpanel

import android.Manifest
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.EditText
import android.widget.TextView
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import no.yggdrasil.wallpanel.camera.CameraEngine
import no.yggdrasil.wallpanel.camera.CameraHub
import no.yggdrasil.wallpanel.camera.CameraRequest
import no.yggdrasil.wallpanel.camera.CameraStatus
import no.yggdrasil.wallpanel.camera.LumaFrame
import no.yggdrasil.wallpanel.camera.QrReader
import no.yggdrasil.wallpanel.core.CameraRetry
import no.yggdrasil.wallpanel.core.Pin
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.core.ScreenState
import no.yggdrasil.wallpanel.data.SessionStore
import no.yggdrasil.wallpanel.data.Settings
import no.yggdrasil.wallpanel.net.ProbeReport
import no.yggdrasil.wallpanel.system.PanelRuntime
import no.yggdrasil.wallpanel.ui.PanelProblem
import no.yggdrasil.wallpanel.ui.WebPanel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration

private val app get() = RuntimeEnvironment.getApplication() as PanelApp
private fun pass(seconds: Long) = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(seconds))
private fun views(root: View): Sequence<View> =
    sequenceOf(root) + if (root is ViewGroup) (0 until root.childCount).asSequence().flatMap { views(root.getChildAt(it)) } else emptySequence()
private fun texts(root: View) = views(root).filterIsInstance<TextView>().filter { it.isShown || it.parent != null }.map { it.text.toString() }.toList()

/** A camera whose pictures the test decides. */
private class FakeCamera(val kind: CameraRetry.Engine) : CameraEngine {
    override val description = "fake"
    var request: CameraRequest? = null
    var stopped = false
    override fun start(request: CameraRequest) { this.request = request }
    override fun stop() { stopped = true }
    fun send(frame: ByteArray) =
        request!!.onFrame(LumaFrame(frame, FakeRoom.WIDTH, FakeRoom.HEIGHT, FakeRoom.STRIDE, null)).also { pass(0) }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class CameraHubTest {
    private val cameras = mutableListOf<FakeCamera>()
    private val settings = Settings(app)
    private val hub = CameraHub(app, settings) { kind -> FakeCamera(kind).also(cameras::add) }
    private var motions = 0

    private fun allow() = shadowOf(app).grantPermissions(Manifest.permission.CAMERA)

    @Test fun `does nothing without permission, and starts once it is given`() {
        hub.update(true, 1)
        assertEquals(CameraStatus.NO_PERMISSION, hub.status)
        allow()
        hub.update(true, 1)
        assertEquals(CameraStatus.STARTING, hub.status)
    }

    @Test fun `reports a person from simulated pictures`() {
        allow()
        hub.onMotion = { motions++ }
        hub.update(true, 1)
        val room = FakeRoom()
        repeat(20) { cameras[0].send(room.frame()) }
        assertTrue(hub.healthy)
        assertEquals(0, motions)
        repeat(4) { cameras[0].send(room.frame(40 + it * 30)) }
        assertTrue(motions > 0)
    }

    @Test fun `replaces a camera that stops sending, then tries the old interface`() {
        allow()
        hub.update(true, 1)
        repeat(90) { pass(1); hub.update(true, 1) }
        assertTrue(cameras.size >= 4)
        assertTrue(cameras.dropLast(1).all { it.stopped })
        assertEquals(CameraRetry.Engine.CAMERA1, cameras[3].kind)
    }

    @Test fun `a late error from a replaced camera is ignored`() {
        allow()
        hub.update(true, 1)
        cameras[0].request!!.onError("first")
        pass(3)
        hub.update(true, 1)
        cameras[0].request!!.onError("late")
        pass(0)
        assertEquals("first", hub.lastError)
        assertFalse(cameras[1].stopped)
    }

    @Test fun `is released when not wanted`() {
        allow()
        hub.update(true, 1)
        hub.update(false, 1)
        assertTrue(cameras[0].stopped)
        assertEquals(CameraStatus.OFF, hub.status)
    }

    @Test fun `reads the address from a QR code, also mirrored`() {
        val address = "https://10.0.0.10:8099/"
        val code = QRCodeWriter().encode(address, BarcodeFormat.QR_CODE, 400, 400)
        for (mirrored in listOf(false, true)) {
            val stride = 1100
            val data = ByteArray(stride * 720) { 120 }
            for (y in 0 until 400) for (x in 0 until 400) {
                data[(y + 150) * stride + (if (mirrored) 399 - x else x) + 300] = if (code[x, y]) 20 else -56
            }
            assertEquals(address, QrReader.read(LumaFrame(data, 1024, 720, stride, null)))
        }
        assertNull(QrReader.read(LumaFrame(ByteArray(1024 * 720), 1024, 720, 1024, null)))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class RuntimeTest {
    private val settings = Settings(app).apply { night = false; motion = true }
    private val runtime = PanelRuntime(app, settings)
    private val shown = mutableListOf<ScreenState>()
    private val reloads = mutableListOf<String>()

    init {
        runtime.host = object : PanelRuntime.Host {
            override fun showScreen(state: ScreenState, brightness: Int) { if (shown.lastOrNull() != state) shown += state }
            override fun reloadPage(reason: String) { reloads += reason }
        }
    }

    @Test fun `goes dim and dark by itself and wakes on movement`() {
        runtime.start()
        pass(190)
        assertEquals(listOf(ScreenState.ON, ScreenState.DIM, ScreenState.OFF), shown)
        runtime.motion()
        assertEquals(ScreenState.ON, runtime.controller.state)
        assertTrue(runtime.brightness > 0)
    }

    @Test fun `the touch that wakes a dark panel does not reach the dashboard`() {
        assertFalse(runtime.touch())
        runtime.turnOff()
        assertTrue(runtime.touch())
        assertFalse(runtime.touch())
    }

    @Test fun `a touch just after movement lit a dark panel does not reach the dashboard`() {
        runtime.start()
        pass(190)
        runtime.motion()
        assertEquals(ScreenState.ON, runtime.controller.state)
        assertTrue(runtime.touch())
        pass(1)
        assertFalse(runtime.touch())
        // Movement in front of a panel that is already lit must never cost a touch.
        runtime.motion()
        assertFalse(runtime.touch())
    }

    @Test fun `stays on while the settings are open`() {
        runtime.keepAwake = true
        runtime.start()
        pass(400)
        assertEquals(listOf(ScreenState.ON), shown)
    }

    @Test fun `keeps the black picture when Android has not allowed screen off`() {
        settings.darkMode = no.yggdrasil.wallpanel.data.DarkMode.POWER_OFF
        runtime.turnOff()
        assertEquals(ScreenState.OFF, runtime.controller.state)
        assertFalse(runtime.kiosk.canPowerOff)
    }

    @Test fun `refreshes once at night, and only in the dark`() {
        val calendar = java.util.Calendar.getInstance().apply { set(2026, 0, 5, 4, 10) }
        val night = PanelRuntime(app, settings, calendar = { calendar })
        night.host = runtime.host
        night.tick()
        assertEquals(0, reloads.size)
        night.turnOff()
        repeat(5) { night.tick() }
        assertEquals(1, reloads.size)
    }

    @Test fun `bad stored numbers cannot make the panel unusable`() {
        settings.prefs.edit().putInt("day_brightness", -50).putInt("off_after", Int.MAX_VALUE).putInt("fps", 0).putString("dark_mode", "nonsense").commit()
        assertEquals(5, settings.dayBrightness)
        assertEquals(7200, settings.offAfter)
        assertEquals(2, settings.framesPerSecond)
        assertEquals(no.yggdrasil.wallpanel.data.DarkMode.BLACK, settings.darkMode)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class SessionTest {
    private val value = "0123456789abcdef".repeat(4)

    @Test fun `picks up a pairing and drops it when the server ends it`() {
        val store = SessionStore(app, Settings(app))
        store.remember("null")
        assertNull(store.current)
        store.remember(value)
        assertEquals(value, store.current)
        store.reject()
        // The page still holds the old one after the reload.
        store.remember(value)
        assertNull(store.current)
        store.remember("f".repeat(64))
        assertNotNull(store.current)
    }

    @Test fun `forgetting also reaches the page, a refusal from the server does not`() {
        val store = SessionStore(app, Settings(app))
        store.remember(value)
        store.reject()
        assertFalse(store.clearPage)
        store.forget()
        store.remember("f".repeat(64))
        assertNull(store.current)
        // Still waiting after a restart.
        assertTrue(SessionStore(app, Settings(app)).clearPage)
        store.pageCleared()
        store.remember("f".repeat(64))
        assertNotNull(store.current)
    }

    @Test fun `a pairing that should not be kept is cleared from the page at every start`() {
        val settings = Settings(app)
        SessionStore(app, settings).load()
        assertFalse(SessionStore(app, settings).clearPage)
        settings.keepSession = false
        SessionStore(app, settings).load()
        assertTrue(SessionStore(app, settings).clearPage)
    }

    @Test fun `is never stored as plain text`() {
        SessionStore(app, Settings(app)).remember(value)
        assertFalse(app.getSharedPreferences("session", 0).all.values.any { it.toString().contains(value) })
    }

    @Test fun `only a real session can become part of a script`() {
        assertTrue(WebPanel.sessionScript(value).contains(value))
        assertThrows(IllegalArgumentException::class.java) { WebPanel.sessionScript("');alert(1);//") }
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [33])
class WebPanelTest {
    private var answer = ProbeReport(ProbeResult.OK)
    private var problem: PanelProblem? = null
    private val container = android.widget.FrameLayout(app)
    private val web get() = container.getChildAt(0) as WebView
    private val client get() = shadowOf(web).webViewClient
    private lateinit var panel: WebPanel

    private fun open() {
        app.settings.addressText = "10.0.0.10"
        panel = WebPanel(container, { problem = it }, { _, _ -> answer })
        panel.refresh()
    }

    /** Lets the probe thread finish and its answer arrive. */
    private fun settle(seconds: Long) {
        pass(seconds)
        Thread.sleep(60)
        pass(0)
    }

    private fun fail() {
        val request = object : android.webkit.WebResourceRequest {
            override fun getUrl() = android.net.Uri.parse("https://10.0.0.10:8099/")
            override fun isForMainFrame() = true
            override fun isRedirect() = false
            override fun hasGesture() = false
            override fun getMethod() = "GET"
            override fun getRequestHeaders() = emptyMap<String, String>()
        }
        client.onReceivedHttpError(web, request, android.webkit.WebResourceResponse("text/plain", "utf-8", null))
    }

    @Test fun `asks for setup without an address`() {
        panel = WebPanel(container, { problem = it }, { _, _ -> answer })
        panel.refresh()
        assertEquals(PanelProblem.SETUP, problem)
        assertEquals(0, container.childCount)
    }

    @Test fun `loads the dashboard, and only loads it again when something changed`() {
        open()
        assertEquals("https://10.0.0.10:8099/", shadowOf(web).lastLoadedUrl)
        val first = web
        panel.refresh()
        assertTrue(first === web)
    }

    @Test fun `shows a fault, and returns by itself`() {
        open()
        fail()
        assertEquals(PanelProblem.SERVER, problem)
        answer = ProbeReport(ProbeResult.OFFLINE)
        settle(10)
        assertEquals(PanelProblem.OFFLINE, problem)
        answer = ProbeReport(ProbeResult.OK)
        repeat(4) { settle(30) }
        client.onPageStarted(web, "https://10.0.0.10:8099/", null)
        client.onPageFinished(web, "https://10.0.0.10:8099/")
        assertNull(problem)
    }

    @Test fun `a crashed browser is replaced`() {
        open()
        val crashed = web
        val handled = client.onRenderProcessGone(crashed, object : android.webkit.RenderProcessGoneDetail() {
            override fun didCrash() = true
            override fun rendererPriorityAtExit() = 0
        })
        assertTrue(handled)
        settle(2)
        assertFalse(crashed === web)
        assertEquals(1, app.runtime.rendererCrashes)
    }

    @Test fun `an ended pairing is forgotten`() {
        app.session.remember("a".repeat(64))
        open()
        client.onPageFinished(web, "https://10.0.0.10:8099/")
        answer = ProbeReport(ProbeResult.UNPAIRED)
        settle(5)
        assertNull(app.session.current)
    }

    @Test fun `the pairing page is loaded again when the server has been away`() {
        val url = "https://10.0.0.10:8099/"
        fun reloads() = no.yggdrasil.wallpanel.system.PanelLog.recent().count { "pairing page may be old" in it }
        val before = reloads()
        answer = ProbeReport(ProbeResult.UNPAIRED)
        open()
        client.onPageStarted(web, url, null)
        client.onPageFinished(web, url)
        settle(5)
        assertEquals(before, reloads())
        answer = ProbeReport(ProbeResult.OFFLINE)
        repeat(3) { settle(70) }
        assertEquals(before, reloads())
        answer = ProbeReport(ProbeResult.UNPAIRED)
        repeat(3) { settle(70) }
        assertEquals(before + 1, reloads())
    }

    @Test fun `forgetting removes the dashboard's own key, once`() {
        open()
        val url = "https://10.0.0.10:8099/"
        client.onPageStarted(web, url, null)
        client.onPageFinished(web, url)
        val before = web
        app.session.forget()
        panel.refresh()
        assertFalse(before === web)
        client.onPageStarted(web, url, null)
        assertEquals(WebPanel.FORGET_SCRIPT, shadowOf(web).lastEvaluatedJavascript)
        client.onPageFinished(web, url)
        assertFalse(app.session.clearPage)
        // The page reloads itself after a new pairing, which must stay.
        val fresh = web
        client.onPageStarted(web, url, null)
        assertFalse(WebPanel.FORGET_SCRIPT == shadowOf(web).lastEvaluatedJavascript)
        panel.refresh()
        assertTrue(fresh === web)
    }

    @Test fun `stops drawing in the dark but keeps the page`() {
        open()
        val page = web
        panel.setDark(true)
        assertEquals(View.INVISIBLE, page.visibility)
        panel.setDark(false)
        assertEquals(View.VISIBLE, page.visibility)
        assertTrue(page === web)
    }
}

/** Runs the real screens at the tablet's size and saves pictures of them in build/screens. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [33], qualifiers = "nb-rNO-w1280dp-h800dp-land-hdpi")
class ScreensTest {
    private fun picture(root: View, name: String, wholePage: Boolean = false) {
        val scroll = views(root).filterIsInstance<android.widget.ScrollView>().lastOrNull()
        val height = if (wholePage && scroll != null) maxOf(1200, scroll.getChildAt(0).height) else 1200
        root.measure(View.MeasureSpec.makeMeasureSpec(1920, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, 1920, height)
        val bitmap = Bitmap.createBitmap(1920, height, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bitmap))
        File("build/screens").apply { mkdirs() }.resolve("$name.png").outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 90, it) }
    }

    private fun settings(category: String) = Robolectric.buildActivity(
        SettingsActivity::class.java, Intent().putExtra(SettingsActivity.CATEGORY, category),
    ).setup().also { pass(1) }

    @Test fun `every settings page opens and no text is missing`() {
        for (category in listOf("CONNECTION", "MOTION", "SCREEN", "NIGHT", "KIOSK", "POWER", "NETWORK", "HOME_ASSISTANT", "SECURITY", "DIAGNOSTICS", "ABOUT")) {
            val controller = settings(category)
            val root = controller.get().window.decorView
            assertTrue(category, texts(root).size > 12)
            picture(root, "settings-${category.lowercase()}", wholePage = true)
            controller.pause().stop().destroy()
        }
    }

    @Test fun `asks for the code before showing anything`() {
        app.settings.pinHash = Pin.hash("4711")
        val controller = settings("SECURITY")
        val root = controller.get().window.decorView
        picture(root, "pin")
        assertTrue(texts(root).size < 8)
        val field = views(root).filterIsInstance<EditText>().first()
        val open = views(root).filterIsInstance<TextView>().first { it.text == "Åpne" }
        field.setText("1111")
        open.performClick()
        assertEquals(1, app.settings.pinAttempts.failures)
        field.setText("4711")
        open.performClick()
        assertTrue(texts(controller.get().window.decorView).size > 12)
        assertEquals(0, app.settings.pinAttempts.failures)
    }

    @Test fun `welcomes a new user`() {
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        pass(1)
        val root = controller.get().window.decorView
        assertTrue(texts(root).contains("Velkommen"))
        picture(root, "welcome")
    }

    private fun touch(activity: MainActivity, action: Int, x: Float, y: Float, start: Long) {
        val event = MotionEvent.obtain(start, SystemClock.uptimeMillis(), action, x, y, 0)
        activity.dispatchTouchEvent(event)
        event.recycle()
    }

    @Test fun `the small button opens the settings, but only wakes a dark panel`() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().visible().get()
        app.runtime.testPage = true
        activity.reloadPage("test")
        pass(1)
        val root = activity.window.decorView
        root.measure(View.MeasureSpec.makeMeasureSpec(1920, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(1200, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, 1920, 1200)
        picture(root, "panel-button")
        fun tap() {
            val start = SystemClock.uptimeMillis()
            touch(activity, MotionEvent.ACTION_DOWN, 1880f, 1160f, start)
            touch(activity, MotionEvent.ACTION_UP, 1880f, 1160f, start)
            pass(1)
        }
        app.runtime.turnOff()
        tap()
        assertNull(shadowOf(activity).nextStartedActivity)
        tap()
        assertEquals(SettingsActivity::class.java.name, shadowOf(activity).nextStartedActivity?.component?.className)
    }

    @Test fun `the settings open after the lock screen is gone`() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().visible().get()
        pass(1)
        val keyguard = shadowOf(activity.getSystemService(android.app.KeyguardManager::class.java))
        keyguard.setKeyguardLocked(true)
        fun find(view: View): View? = when {
            view.contentDescription == activity.getString(R.string.settings) -> view
            view is android.view.ViewGroup -> (0 until view.childCount).firstNotNullOfOrNull { find(view.getChildAt(it)) }
            else -> null
        }
        find(activity.window.decorView)!!.performClick()
        assertNull(shadowOf(activity).nextStartedActivity)
        keyguard.setKeyguardLocked(false)
        assertEquals(SettingsActivity::class.java.name, shadowOf(activity).nextStartedActivity?.component?.className)
    }

    @Test fun `the panel goes black and lights up again`() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).setup().get()
        app.runtime.turnOff()
        assertEquals(0f, activity.window.attributes.screenBrightness)
        app.runtime.touch()
        assertTrue(activity.window.attributes.screenBrightness > 0)
    }
}
