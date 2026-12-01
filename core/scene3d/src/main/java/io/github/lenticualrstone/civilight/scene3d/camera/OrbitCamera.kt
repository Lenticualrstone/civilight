package io.github.lenticualrstone.civilight.scene3d.camera

import io.github.lenticualrstone.civilight.scene3d.math.Mat4
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.atan
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/** Camera matrices of one frame (engine conventions: clip depth 0..1, see [Mat4]). */
class CameraMatrices(
    val eye: DoubleArray,
    val view: FloatArray,
    val proj: FloatArray,
    val viewProj: FloatArray,
    val invViewProj: FloatArray,
    val near: Double,
    val far: Double,
)

enum class CameraMode { ORBIT, TILT, STATIC }

/**
 * Port of `OrbitCamera` in `engine.js`, without DOM: the host feeds pointer events in view pixels.
 *
 * - [CameraMode.ORBIT]: drag rotates (with inertia). [pitchDrag] false = horizontal drag only (work-detail and
 *   place heroes, plan 7 / decision #10: vertical drags go to the page scroll). [pinchZoom] defaults to false
 *   (decision #10: no two-finger zoom).
 * - [CameraMode.TILT]: the pointer position tilts the camera by ±[tiltDeg] with a damped spring and springs back on
 *   up/cancel; device tilt is added for the live card only.
 * - In portrait viewports the vertical fov widens so the horizontal fov stays [fovDeg].
 */
class OrbitCamera(
    var target: DoubleArray = doubleArrayOf(0.0, 0.6, 0.0),
    var yaw: Double = 0.7,
    var pitch: Double = 0.42,
    var distance: Double = 7.0,
    fovDeg: Double = 32.0,
    var near: Double = 0.05,
    var far: Double = 200.0,
    var mode: CameraMode = CameraMode.ORBIT,
    var tiltDeg: Double = 5.0,
    var minDistance: Double = 1.5,
    var maxDistance: Double = 40.0,
    var minPitch: Double = -0.05,
    var maxPitch: Double = 1.45,
    var deviceTilt: Boolean = true,
    var pitchDrag: Boolean = true,
    var pinchZoom: Boolean = false,
) {
    var fov: Double = fovDeg * PI / 180

    private var cy = yaw; private var cp = pitch; private var cd = distance
    private val t = doubleArrayOf(0.0, 0.0); private val tv = doubleArrayOf(0.0, 0.0); private var tg = doubleArrayOf(0.0, 0.0)
    private var yawVel = 0.0
    private class Ptr(var x: Double, var y: Double, val sx: Double, val sy: Double, val tMs: Long)
    private val ptr = LinkedHashMap<Int, Ptr>()
    private var dragging = false
    private var pinchD = 0.0; private var pinchDist = 0.0; private var pinching = false

    /** Snap the damped values to the targets. */
    fun snap() { cy = yaw; cp = pitch; cd = distance }

    private fun rel(x: Double, y: Double, w: Double, h: Double) =
        doubleArrayOf((x / w) * 2 - 1, (y / h) * 2 - 1)

    /** Pointer down at view pixel ([x], [y]) in a view of [w]×[h] px. */
    fun pointerDown(id: Int, x: Double, y: Double, w: Double, h: Double, timeMs: Long) {
        ptr[id] = Ptr(x, y, x, y, timeMs)
        dragging = true; yawVel = 0.0
        if (ptr.size == 2 && pinchZoom) {
            val (a, b) = ptr.values.toList()
            pinchD = hypot(a.x - b.x, a.y - b.y); pinchDist = distance; pinching = true
        }
        if (mode == CameraMode.TILT) tg = rel(x, y, w, h)
    }

    /** Returns true when the camera consumed the move (orbit drag). */
    fun pointerMove(id: Int, x: Double, y: Double, w: Double, h: Double): Boolean {
        val p = ptr[id] ?: return false
        if (mode == CameraMode.TILT) tg = rel(x, y, w, h).map { max(-1.0, min(1.0, it)) }.toDoubleArray()
        val dx = x - p.x; val dy = y - p.y
        p.x = x; p.y = y
        if (mode != CameraMode.ORBIT) return false
        if (ptr.size == 1) {
            yaw -= dx * 0.008
            if (pitchDrag) pitch = max(minPitch, min(maxPitch, pitch + dy * 0.006))
            yawVel = -dx * 0.008 * 60
        } else if (ptr.size == 2 && pinching) {
            val (a, b) = ptr.values.toList()
            val d = hypot(a.x - b.x, a.y - b.y)
            distance = max(minDistance, min(maxDistance, pinchDist * (pinchD / max(d, 1.0))))
        }
        return true
    }

    /** Pointer up / cancel. Returns true when it was a tap (< 8 px, < 350 ms). */
    fun pointerUp(id: Int, x: Double, y: Double, timeMs: Long, cancel: Boolean = false): Boolean {
        val p = ptr.remove(id)
        if (ptr.size < 2) pinching = false
        if (ptr.isEmpty()) { dragging = false; if (mode == CameraMode.TILT) tg = doubleArrayOf(0.0, 0.0) }
        return !cancel && p != null && hypot(x - p.sx, y - p.sy) < 8 && timeMs - p.tMs < 350
    }

    /** Advance damping and springs by [dtIn] seconds. Returns true while anything still moves. */
    fun update(dtIn: Double, devTilt: DoubleArray? = null): Boolean {
        val dt = min(dtIn, 0.05)
        if (!dragging && abs(yawVel) > 1e-4) { yaw += yawVel * dt; yawVel *= exp(-dt * 5) } else if (!dragging) yawVel = 0.0
        val k = 1 - exp(-dt * 16)
        cy += (yaw - cy) * k; cp += (pitch - cp) * k; cd += (distance - cd) * k
        val goal = doubleArrayOf(tg[0] + (devTilt?.get(0) ?: 0.0), tg[1] + (devTilt?.get(1) ?: 0.0))
        val K = 110.0; val C = 2 * sqrt(K) * 0.72; val h = dt / 2
        repeat(2) {
            for (i in 0 until 2) {
                val a = -K * (t[i] - goal[i]) - C * tv[i]
                tv[i] += a * h; t[i] += tv[i] * h
            }
        }
        val e = abs(yaw - cy) + abs(pitch - cp) + abs(distance - cd) * 0.1 +
            abs(t[0] - goal[0]) + abs(t[1] - goal[1]) + abs(tv[0]) + abs(tv[1]) + abs(yawVel)
        val moving = e > 2e-4
        if (!moving) snap()
        return moving
    }

    fun matrices(aspect: Double): CameraMatrices {
        val td = tiltDeg * PI / 180
        val y = cy + t[0] * td
        val p = max(-1.5, min(1.55, cp + t[1] * td))
        val d = cd; val tt = target
        val eye = doubleArrayOf(tt[0] + d * cos(p) * sin(y), tt[1] + d * sin(p), tt[2] + d * cos(p) * cos(y))
        val view = Mat4.lookAt(eye, tt, doubleArrayOf(0.0, 1.0, 0.0))
        val fovY = if (aspect < 1) 2 * atan(tan(fov / 2) / aspect) else fov
        val proj = Mat4.perspective(fovY, aspect, near, far)
        val viewProj = Mat4.multiply(proj, view)
        return CameraMatrices(eye, view, proj, viewProj, Mat4.invert(viewProj), near, far)
    }
}
