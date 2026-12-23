package app.circleup.location

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder

/**
 * Reference Android Foreground Service for timed CircleUp location sharing (CU-117).
 *
 * Requirements when wired into an Expo prebuild / bare Android project:
 * - Declare in AndroidManifest.xml with android:foregroundServiceType="location".
 * - Request ACCESS_FINE_LOCATION, ACCESS_BACKGROUND_LOCATION, and POST_NOTIFICATIONS at runtime.
 * - Forward fused-location callbacks to the gRPC-Web / native LocationService.UpdateLocation RPC
 *   with the active sessionId, and stopSelf() automatically when expiresAt is reached or the user
 *   invokes stopForegroundTracking() from JS.
 */
class CircleUpLocationService : Service() {

    companion object {
        const val CHANNEL_ID = "circleup_location_sharing"
        const val NOTIFICATION_ID = 4102
        const val EXTRA_TITLE = "notificationTitle"
        const val EXTRA_BODY = "notificationBody"
        const val EXTRA_SESSION_ID = "sessionId"
        const val ACTION_STOP = "app.circleup.location.ACTION_STOP"

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        ensureNotificationChannel()
        val title = intent?.getStringExtra(EXTRA_TITLE) ?: "CircleUp location sharing active"
        val body = intent?.getStringExtra(EXTRA_BODY) ?: "Sharing live location with your group."
        startForeground(NOTIFICATION_ID, buildNotification(title, body))
        isRunning = true

        // Bind FusedLocationProviderClient updates here and emit coordinates to LocationService.
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        super.onDestroy()
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Location Sharing",
                NotificationManager.IMPORTANCE_LOW
            )
            channel.description = "Shown while you are actively sharing your live location."
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(title: String, body: String): Notification {
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        return builder
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setOngoing(true)
            .build()
    }
}
