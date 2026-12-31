package no.yggdrasil.wallpanel.camera

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import no.yggdrasil.wallpanel.MainActivity
import no.yggdrasil.wallpanel.R
import no.yggdrasil.wallpanel.system.PanelLog

/**
 * Lets the camera keep running while the panel is powered off. Android only allows that for a
 * foreground service that was started while the app was visible.
 */
class MotionService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL, getString(R.string.service_channel), NotificationManager.IMPORTANCE_LOW),
        )
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_tree)
            .setContentTitle(getString(R.string.service_title))
            .setContentIntent(open)
            .setOngoing(true)
            .build()
        try {
            startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA)
            running = true
        } catch (e: Exception) {
            PanelLog.add("Camera service refused: $e")
            stopSelf()
        }
        // After a crash the activity starts the service again. Android would refuse the camera otherwise.
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
    }

    companion object {
        private const val CHANNEL = "motion"
        var running = false
            private set

        fun start(context: Context) {
            if (running) return
            try {
                // The app is visible here, so an ordinary start is allowed and a refusal is harmless.
                context.startService(Intent(context, MotionService::class.java))
            } catch (e: Exception) {
                PanelLog.add("Camera service not started: $e")
            }
        }

        fun stop(context: Context) {
            if (running) context.stopService(Intent(context, MotionService::class.java))
        }
    }
}
