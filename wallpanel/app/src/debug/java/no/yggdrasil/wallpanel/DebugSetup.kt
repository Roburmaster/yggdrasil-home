package no.yggdrasil.wallpanel

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Base64
import no.yggdrasil.wallpanel.net.LocalAuthority

/** Connects and pairs a debug build from a computer. Not part of a release build. */
class DebugSetup : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = context.panel.run {
        settings.importAuthority(LocalAuthority.parse(Base64.decode(intent.getStringExtra("ca"), Base64.DEFAULT)))
        settings.addressText = intent.getStringExtra("address")!!
        session.remember(intent.getStringExtra("session"))
        settings.motion = false
        settings.night = false
        settings.dimAfter = 5
        settings.offAfter = 10
        runtime.kiosk.offerHome(true)
    }
}
