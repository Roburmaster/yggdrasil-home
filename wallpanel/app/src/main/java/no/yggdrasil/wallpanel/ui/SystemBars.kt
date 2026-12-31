package no.yggdrasil.wallpanel.ui

import android.app.Activity
import android.view.WindowInsets
import android.view.WindowInsetsController

/** Full screen. A swipe from the edge shows the bars for a moment, unless the kiosk lock hides them. */
fun Activity.hideSystemBars() {
    window.insetsController?.apply {
        systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        hide(WindowInsets.Type.systemBars())
    }
}
