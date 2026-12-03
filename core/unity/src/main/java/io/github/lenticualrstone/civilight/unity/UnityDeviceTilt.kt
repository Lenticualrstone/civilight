package io.github.lenticualrstone.civilight.unity

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlin.math.PI

/**
 * Device orientation for the web's tilt behaviour (engine.js:1383-1390, `deviceorientation` gamma / beta).
 *
 * The web applies it only to a camera in 'tilt' mode (library cards); the viewer's hero is an 'orbit' camera and ignores it.
 * So nothing forwards it today: [FORWARD_IN_HERO] is false and flipping it needs a tilt-mode camera on the Unity side.
 */
internal object UnityDeviceTilt {
    const val FORWARD_IN_HERO = false

    /** Minimum gap between two messages to Unity. */
    const val MIN_INTERVAL_MS = 33L

    /**
     * Rotation-vector pitch / roll (radians, from [SensorManager.getOrientation]) to DeviceOrientationEvent degrees:
     * gamma = roll, beta = -pitch (Android's pitch is -90 with the phone upright, the web's beta is +90).
     */
    fun toGammaBeta(pitchRad: Float, rollRad: Float): Pair<Float, Float> {
        val k = (180.0 / PI).toFloat()
        return Pair(rollRad * k, -pitchRad * k)
    }
}

/** Registers the rotation-vector sensor while started; sends at most one reading per [UnityDeviceTilt.MIN_INTERVAL_MS]. */
internal class DeviceTiltForwarder(
    context: Context,
    private val send: (gamma: Float, beta: Float) -> Unit,
) : SensorEventListener {
    private val manager = context.applicationContext.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    private val sensor = manager?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    private val rotation = FloatArray(9)
    private val orientation = FloatArray(3)
    private var lastSentNs = 0L
    private var started = false

    fun start() {
        if (started || manager == null || sensor == null) return
        started = manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
    }

    fun stop() {
        if (!started) return
        manager?.unregisterListener(this)
        started = false
        lastSentNs = 0L
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.timestamp - lastSentNs < UnityDeviceTilt.MIN_INTERVAL_MS * 1_000_000L) return
        lastSentNs = event.timestamp
        SensorManager.getRotationMatrixFromVector(rotation, event.values)
        SensorManager.getOrientation(rotation, orientation)
        val (gamma, beta) = UnityDeviceTilt.toGammaBeta(orientation[1], orientation[2])
        send(gamma, beta)
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
