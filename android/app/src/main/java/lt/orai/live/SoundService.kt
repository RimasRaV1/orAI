package lt.orai.live

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

fun soundTrackFor(weather: Weather?, mode: Mode = Mode.LIVE): Int = when {
    weather == null -> R.raw.water
    weather.snow > 0f -> R.raw.snow
    weather.rain > 0f -> R.raw.rain
    weather.wind > 21f -> R.raw.wind
    mode == Mode.SUNSET -> R.raw.birds
    else -> R.raw.water
}

class SoundService : Service() {
    private lateinit var sound: Sound

    override fun onCreate() {
        super.onCreate()
        sound = Sound(applicationContext)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val app = application as OrAI
        when (intent?.action) {
            ACTION_STOP -> {
                stopPlayback(app)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_TOGGLE -> {
                if (app.state.value.soundPlaying) {
                    stopPlayback(app)
                    stopSelf()
                    return START_NOT_STICKY
                }
                startPlayback(app)
                return START_STICKY
            }
            ACTION_UPDATE_TRACK -> {
                if (app.state.value.soundPlaying) {
                    startPlayback(app)
                    return START_STICKY
                }
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                startPlayback(app)
                return START_STICKY
            }
        }
    }

    private fun startPlayback(app: OrAI) {
        val s = app.state.value
        ensureChannel()
        val notification = buildNotification(s)
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }

        val track = soundTrackFor(s.weather, Mode.LIVE)
        app.setSoundPlaying(true)
        sound.play(track) {
            app.setSoundPlaying(false)
            stopSelf()
        }
    }

    private fun stopPlayback(app: OrAI) {
        sound.stop()
        app.setSoundPlaying(false)
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    override fun onDestroy() {
        val app = application as OrAI
        sound.stop()
        if (app.state.value.soundPlaying) {
            app.setSoundPlaying(false)
        }
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureChannel() {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "orAI Gamtos garsai",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            setShowBadge(false)
            enableLights(false)
            enableVibration(false)
            setSound(null, null)
        }
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(s: State): Notification {
        val openApp = PendingIntent.getActivity(
            this,
            101,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this,
            102,
            Intent(this, SoundService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val weatherLabel = s.weather?.label(s.lt) ?: s.tr("Gamtos garsai", "Nature sounds")
        val contentText = "${s.place.name} · $weatherLabel"
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.i_volume)
            .setContentTitle(s.tr("orAI · Gamtos garsai", "orAI · Nature sounds"))
            .setContentText(contentText)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setContentIntent(openApp)
            .addAction(R.drawable.i_volumeoff, s.tr("Sustabdyti", "Stop"), stopIntent)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "orai_nature_sound"
        private const val NOTIFICATION_ID = 4102
        const val ACTION_START = "lt.orai.live.SOUND_START"
        const val ACTION_STOP = "lt.orai.live.SOUND_STOP"
        const val ACTION_TOGGLE = "lt.orai.live.SOUND_TOGGLE"
        const val ACTION_UPDATE_TRACK = "lt.orai.live.SOUND_UPDATE"

        fun toggle(context: Context) {
            val app = context.applicationContext as OrAI
            if (app.state.value.soundPlaying) {
                stop(context)
            } else {
                start(context)
            }
        }

        fun start(context: Context) {
            val intent = Intent(context, SoundService::class.java).setAction(ACTION_START)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context) {
            val intent = Intent(context, SoundService::class.java).setAction(ACTION_STOP)
            context.startService(intent)
        }
    }
}
