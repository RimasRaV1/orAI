package lt.orai.live

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.display.DisplayManager
import android.view.Display
import android.view.Surface
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Pure-Kotlin smoothing & auto-centering filter for gyroscope/rotation parallax.
 * Tracks a slow-adapting neutral posture so holding the phone at any natural angle
 * centers the landscape, then responds smoothly to deliberate tilting.
 */
class ParallaxSmoother(
    private val maxTiltRad: Float = 0.42f,   // ~24 degrees for full deflection
    private val driftAlpha: Float = 0.012f,  // gentle neutral re-centering
    private val smoothAlpha: Float = 0.16f   // silky low-pass filter
) {
    private var hasBaseline = false
    private var baseX = 0f
    private var baseY = 0f

    var x: Float = 0f
        private set
    var y: Float = 0f
        private set

    fun reset() {
        hasBaseline = false
        x = 0f
        y = 0f
    }

    fun updateAngles(rollRad: Float, pitchRad: Float) {
        if (!rollRad.isFinite() || !pitchRad.isFinite()) return
        if (!hasBaseline) {
            baseX = rollRad
            baseY = pitchRad
            hasBaseline = true
            return
        }

        // Wrap angle deltas into [-PI, PI] to avoid jumps across +-180 deg boundaries.
        val dx = wrapDelta(rollRad - baseX)
        val dy = wrapDelta(pitchRad - baseY)

        // Gently adapt neutral posture toward current hold angle.
        baseX = wrapAngle(baseX + dx * driftAlpha)
        baseY = wrapAngle(baseY + dy * driftAlpha)

        val targetX = tanh((dx / maxTiltRad).toDouble()).toFloat().coerceIn(-1f, 1f)
        val targetY = tanh((dy / maxTiltRad).toDouble()).toFloat().coerceIn(-1f, 1f)

        x += (targetX - x) * smoothAlpha
        y += (targetY - y) * smoothAlpha
        if (abs(x) < 0.0005f) x = 0f
        if (abs(y) < 0.0005f) y = 0f
    }

    fun stepTowardsZero() {
        x *= 0.85f
        y *= 0.85f
        if (abs(x) < 0.001f) x = 0f
        if (abs(y) < 0.001f) y = 0f
    }

    companion object {
        private const val PI_F = Math.PI.toFloat()
        private const val TWO_PI_F = (Math.PI * 2.0).toFloat()

        fun wrapDelta(delta: Float): Float {
            var d = delta
            while (d > PI_F) d -= TWO_PI_F
            while (d < -PI_F) d += TWO_PI_F
            return d
        }

        fun wrapAngle(angle: Float): Float {
            var a = angle
            while (a > PI_F) a -= TWO_PI_F
            while (a < -PI_F) a += TWO_PI_F
            return a
        }
    }
}

/**
 * Battery-conscious tilt sensor for LiveWallpaper and Preview.
 * Uses GAME_ROTATION_VECTOR (gyro + accel fusion with zero compass jitter),
 * falling back to ROTATION_VECTOR or ACCELEROMETER when unavailable.
 * Only registered while the surface is visible and parallax is enabled.
 */
class TiltSensor(private val context: Context) : SensorEventListener {
    private val manager = context.getSystemService(SensorManager::class.java)
    private val displayManager = context.getSystemService(DisplayManager::class.java)
    private val sensor: Sensor? = manager?.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
        ?: manager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        ?: manager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

    private val lock = Any()
    private val smoother = ParallaxSmoother()
    private val rotMatrix = FloatArray(9)
    private val remapped = FloatArray(9)
    private val orientation = FloatArray(3)
    private var registered = false

    @Volatile var x: Float = 0f
        private set
    @Volatile var y: Float = 0f
        private set

    fun start() {
        if (registered || manager == null || sensor == null) return
        synchronized(lock) { smoother.reset() }
        x = 0f
        y = 0f
        registered = manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
    }

    fun stop() {
        if (!registered) return
        manager?.unregisterListener(this)
        registered = false
        synchronized(lock) { smoother.reset() }
        x = 0f
        y = 0f
    }

    override fun onSensorChanged(event: SensorEvent) {
        var roll = 0f
        var pitch = 0f
        when (event.sensor.type) {
            Sensor.TYPE_GAME_ROTATION_VECTOR,
            Sensor.TYPE_ROTATION_VECTOR -> {
                SensorManager.getRotationMatrixFromVector(rotMatrix, event.values)
                val rotation = displayManager?.getDisplay(Display.DEFAULT_DISPLAY)?.rotation
                    ?: Surface.ROTATION_0
                when (rotation) {
                    Surface.ROTATION_90 -> SensorManager.remapCoordinateSystem(
                        rotMatrix, SensorManager.AXIS_Y, SensorManager.AXIS_MINUS_X, remapped
                    )
                    Surface.ROTATION_180 -> SensorManager.remapCoordinateSystem(
                        rotMatrix, SensorManager.AXIS_MINUS_X, SensorManager.AXIS_MINUS_Y, remapped
                    )
                    Surface.ROTATION_270 -> SensorManager.remapCoordinateSystem(
                        rotMatrix, SensorManager.AXIS_MINUS_Y, SensorManager.AXIS_X, remapped
                    )
                    else -> System.arraycopy(rotMatrix, 0, remapped, 0, 9)
                }
                SensorManager.getOrientation(remapped, orientation)
                // orientation[2] = roll (left/right tilt), orientation[1] = pitch (up/down tilt)
                roll = orientation[2]
                pitch = orientation[1]
            }
            Sensor.TYPE_ACCELEROMETER -> {
                val ax = event.values[0]
                val ay = event.values[1]
                val az = event.values[2]
                val g = sqrt(ax * ax + ay * ay + az * az).coerceAtLeast(0.001f)
                roll = atan2((-ax / g).toDouble(), (az / g).toDouble()).toFloat()
                pitch = atan2((ay / g).toDouble(), (az / g).toDouble()).toFloat()
            }
            else -> return
        }

        synchronized(lock) {
            smoother.updateAngles(roll, pitch)
            x = smoother.x
            y = smoother.y
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
}
