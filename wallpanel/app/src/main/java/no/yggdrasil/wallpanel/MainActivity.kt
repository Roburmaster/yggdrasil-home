package no.yggdrasil.wallpanel

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import no.yggdrasil.wallpanel.core.ScreenState
import no.yggdrasil.wallpanel.system.PanelRuntime
import no.yggdrasil.wallpanel.ui.Palette
import no.yggdrasil.wallpanel.ui.PanelProblem
import no.yggdrasil.wallpanel.ui.WebPanel
import no.yggdrasil.wallpanel.ui.button
import no.yggdrasil.wallpanel.ui.column
import no.yggdrasil.wallpanel.ui.dp
import no.yggdrasil.wallpanel.ui.hideSystemBars
import no.yggdrasil.wallpanel.ui.label
import no.yggdrasil.wallpanel.ui.put
import no.yggdrasil.wallpanel.ui.rounded
import no.yggdrasil.wallpanel.ui.settingsButton

/** The panel itself: the dashboard, and nothing else unless something is wrong. */
class MainActivity : Activity(), PanelRuntime.Host {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var runtime: PanelRuntime
    private lateinit var problemView: FrameLayout
    private lateinit var blackView: View
    private lateinit var web: WebPanel
    private var problem: PanelProblem? = null
    private var swallowing = false
    private var language = ""

    override fun attachBaseContext(base: Context) = super.attachBaseContext(PanelApp.localized(base))

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        runtime = panel.runtime
        language = panel.settings.language
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setShowWhenLocked(true)
        setTurnScreenOn(true)

        val root = TouchRoot(this)
        val page = FrameLayout(this)
        problemView = FrameLayout(this).apply {
            setBackgroundColor(Palette.BACKGROUND)
            isClickable = true
            visibility = View.GONE
        }
        blackView = View(this).apply {
            setBackgroundColor(0xFF000000.toInt())
            visibility = View.GONE
        }
        listOf(page, problemView, blackView).forEach {
            root.addView(it, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        }
        // Above the page, but under the problem card and the black picture.
        root.addView(settingsButton { openSettings() }, 1, FrameLayout.LayoutParams(dp(56), dp(56), Gravity.BOTTOM or Gravity.END))
        setContentView(root)
        web = WebPanel(page, ::showProblem)
        runtime.host = this
    }

    override fun onResume() {
        super.onResume()
        if (language != panel.settings.language) return recreate()
        hideSystemBars()
        runtime.onVisible()
        web.refresh()
        if (panel.settings.lockTask) runtime.kiosk.lock(this)
    }

    override fun onWindowFocusChanged(focused: Boolean) {
        super.onWindowFocusChanged(focused)
        if (focused) hideSystemBars()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        if (runtime.host === this) runtime.host = null
        web.close()
        super.onDestroy()
    }

    @Deprecated("A wall panel has nowhere to go back to")
    override fun onBackPressed() = Unit

    override fun showScreen(state: ScreenState, brightness: Int) {
        val dark = state == ScreenState.OFF
        blackView.visibility = if (dark) View.VISIBLE else View.GONE
        web.setDark(dark)
        val wanted = if (dark) 0f else brightness.coerceIn(1, 100) / 100f
        if (window.attributes.screenBrightness != wanted) {
            window.attributes = window.attributes.apply { screenBrightness = wanted }
        }
    }

    override fun reloadPage(reason: String) = web.reload(reason)

    private fun openSettings(category: String? = null) {
        val open = { startActivity(Intent(this, SettingsActivity::class.java).putExtra(SettingsActivity.CATEGORY, category)) }
        val keyguard = getSystemService(KeyguardManager::class.java)
        if (!keyguard.isKeyguardLocked) return open()
        // The panel shows on top of the lock screen, but the settings do not. A lock with a code still asks for it.
        keyguard.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() = open()
        })
    }

    private fun showProblem(next: PanelProblem?) {
        if (next == problem) return
        problem = next
        problemView.removeAllViews()
        problemView.visibility = if (next == null) View.GONE else View.VISIBLE
        if (next == null) return
        val (title, text) = when (next) {
            PanelProblem.SETUP -> R.string.setup_title to R.string.setup_text
            PanelProblem.OFFLINE -> R.string.offline_title to R.string.offline_text
            PanelProblem.SERVER -> R.string.server_title to R.string.server_text
            PanelProblem.CERTIFICATE -> R.string.certificate_title to R.string.certificate_text
            PanelProblem.CLOCK -> R.string.clock_title to R.string.clock_text
            PanelProblem.BROWSER -> R.string.browser_title to R.string.browser_text
        }
        val card = column(32).apply { background = rounded(this@MainActivity, Palette.CARD_BOTTOM, 24, Palette.BORDER) }
        card.put(ImageView(this).apply { setImageResource(R.drawable.ic_tree_color) }, width = dp(72))
        card.put(label(getString(title), 26f, bold = true), 18)
        card.put(label(getString(text), 17f, Palette.MUTED).apply { setLineSpacing(0f, 1.2f) }, 10)
        val row = LinearLayout(this)
        if (next == PanelProblem.SETUP) {
            row.addView(button(getString(R.string.setup_start), true) { openSettings(SettingsActivity.CONNECTION) })
            row.addView(button(getString(R.string.setup_test)) {
                runtime.testPage = true
                web.refresh()
            }, spaced())
        } else {
            row.addView(button(getString(R.string.retry), true) { web.reload("asked by the user") })
            row.addView(button(getString(R.string.settings)) { openSettings() }, spaced())
        }
        card.put(row, 26)
        problemView.addView(card, FrameLayout.LayoutParams(dp(620), ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER))
    }

    private fun spaced() = LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        .apply { leftMargin = dp(12) }

    /** Sees every touch first, to wake the panel. */
    private inner class TouchRoot(context: Context) : FrameLayout(context) {
        override fun dispatchTouchEvent(event: MotionEvent): Boolean {
            when (event.actionMasked) {
                // The touch that lights a dark panel must not also switch a lamp.
                MotionEvent.ACTION_DOWN -> swallowing = runtime.touch()
                MotionEvent.ACTION_MOVE -> runtime.touch()
            }
            if (swallowing) return true
            return super.dispatchTouchEvent(event)
        }
    }
}
