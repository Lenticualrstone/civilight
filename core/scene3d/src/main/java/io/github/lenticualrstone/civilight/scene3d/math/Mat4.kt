package io.github.lenticualrstone.civilight.scene3d.math

import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * Vectors as plain `DoubleArray(3)` (the web engine uses JS number arrays, i.e. doubles).
 * Port of `vec3` in `design/3d-prototype/engine.js`.
 */
object Vec3 {
    fun of(x: Double, y: Double, z: Double) = doubleArrayOf(x, y, z)
    fun add(a: DoubleArray, b: DoubleArray) = doubleArrayOf(a[0] + b[0], a[1] + b[1], a[2] + b[2])
    fun sub(a: DoubleArray, b: DoubleArray) = doubleArrayOf(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    fun scale(a: DoubleArray, s: Double) = doubleArrayOf(a[0] * s, a[1] * s, a[2] * s)
    fun dot(a: DoubleArray, b: DoubleArray) = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    fun cross(a: DoubleArray, b: DoubleArray) =
        doubleArrayOf(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])

    fun len(a: DoubleArray) = hypot3(a[0], a[1], a[2])
    fun norm(a: DoubleArray): DoubleArray {
        val l = hypot3(a[0], a[1], a[2]).let { if (it == 0.0) 1.0 else it }
        return doubleArrayOf(a[0] / l, a[1] / l, a[2] / l)
    }

    fun lerp(a: DoubleArray, b: DoubleArray, t: Double) =
        doubleArrayOf(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)

    /** `Math.hypot(x, y, z)`. */
    fun hypot3(x: Double, y: Double, z: Double): Double = sqrt(x * x + y * y + z * z)
}

/**
 * Column-major 4×4 matrices in `FloatArray(16)` with the web engine's conventions: right-handed, camera looks
 * down −z, and **clip depth 0..1** (WebGPU). GLSL vertex shaders convert to GL clip space with `clipFix()`
 * (see `Glsl.kt`), so depth buffer values, `linDepth` and the shadow compare stay identical to the web.
 * Do not use `android.opengl.Matrix` here: it is a stub on the JVM test classpath.
 */
object Mat4 {
    fun identity(): FloatArray = FloatArray(16).also { it[0] = 1f; it[5] = 1f; it[10] = 1f; it[15] = 1f }

    fun multiply(a: FloatArray, b: FloatArray): FloatArray {
        val o = FloatArray(16)
        for (c in 0 until 4) for (r in 0 until 4) {
            var s = 0.0
            for (k in 0 until 4) s += a[k * 4 + r].toDouble() * b[c * 4 + k].toDouble()
            o[c * 4 + r] = s.toFloat()
        }
        return o
    }

    fun perspective(fovy: Double, aspect: Double, near: Double, far: Double): FloatArray {
        val f = 1.0 / tan(fovy / 2)
        val m = FloatArray(16)
        m[0] = (f / aspect).toFloat(); m[5] = f.toFloat(); m[10] = (far / (near - far)).toFloat(); m[11] = -1f
        m[14] = ((near * far) / (near - far)).toFloat()
        return m
    }

    fun ortho(l: Double, r: Double, b: Double, t: Double, n: Double, f: Double): FloatArray {
        val m = identity()
        m[0] = (2 / (r - l)).toFloat(); m[5] = (2 / (t - b)).toFloat(); m[10] = (1 / (n - f)).toFloat()
        m[12] = (-(r + l) / (r - l)).toFloat(); m[13] = (-(t + b) / (t - b)).toFloat(); m[14] = (n / (n - f)).toFloat()
        return m
    }

    fun lookAt(eye: DoubleArray, target: DoubleArray, up: DoubleArray = doubleArrayOf(0.0, 1.0, 0.0)): FloatArray {
        val z = Vec3.norm(Vec3.sub(eye, target))
        val x = Vec3.norm(Vec3.cross(up, z))
        val y = Vec3.cross(z, x)
        return floatArrayOf(
            x[0].toFloat(), y[0].toFloat(), z[0].toFloat(), 0f,
            x[1].toFloat(), y[1].toFloat(), z[1].toFloat(), 0f,
            x[2].toFloat(), y[2].toFloat(), z[2].toFloat(), 0f,
            (-Vec3.dot(x, eye)).toFloat(), (-Vec3.dot(y, eye)).toFloat(), (-Vec3.dot(z, eye)).toFloat(), 1f,
        )
    }

    fun invert(a: FloatArray): FloatArray {
        val a00 = a[0].toDouble(); val a01 = a[1].toDouble(); val a02 = a[2].toDouble(); val a03 = a[3].toDouble()
        val a10 = a[4].toDouble(); val a11 = a[5].toDouble(); val a12 = a[6].toDouble(); val a13 = a[7].toDouble()
        val a20 = a[8].toDouble(); val a21 = a[9].toDouble(); val a22 = a[10].toDouble(); val a23 = a[11].toDouble()
        val a30 = a[12].toDouble(); val a31 = a[13].toDouble(); val a32 = a[14].toDouble(); val a33 = a[15].toDouble()
        val b00 = a00 * a11 - a01 * a10; val b01 = a00 * a12 - a02 * a10; val b02 = a00 * a13 - a03 * a10
        val b03 = a01 * a12 - a02 * a11; val b04 = a01 * a13 - a03 * a11; val b05 = a02 * a13 - a03 * a12
        val b06 = a20 * a31 - a21 * a30; val b07 = a20 * a32 - a22 * a30; val b08 = a20 * a33 - a23 * a30
        val b09 = a21 * a32 - a22 * a31; val b10 = a21 * a33 - a23 * a31; val b11 = a22 * a33 - a23 * a32
        var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06
        if (det == 0.0) return identity()
        det = 1 / det
        val o = DoubleArray(16)
        o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det
        o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det
        o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det
        o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det
        o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det
        o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det
        o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det
        o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det
        return FloatArray(16) { o[it].toFloat() }
    }

    fun transpose(a: FloatArray): FloatArray {
        val o = FloatArray(16)
        for (i in 0 until 4) for (j in 0 until 4) o[i * 4 + j] = a[j * 4 + i]
        return o
    }

    fun translation(p: DoubleArray): FloatArray =
        identity().also { it[12] = p[0].toFloat(); it[13] = p[1].toFloat(); it[14] = p[2].toFloat() }

    fun scaling(s: DoubleArray): FloatArray =
        identity().also { it[0] = s[0].toFloat(); it[5] = s[1].toFloat(); it[10] = s[2].toFloat() }

    fun rotX(a: Double): FloatArray = identity().also {
        val c = cos(a).toFloat(); val s = sin(a).toFloat(); it[5] = c; it[6] = s; it[9] = -s; it[10] = c
    }

    fun rotY(a: Double): FloatArray = identity().also {
        val c = cos(a).toFloat(); val s = sin(a).toFloat(); it[0] = c; it[2] = -s; it[8] = s; it[10] = c
    }

    fun rotZ(a: Double): FloatArray = identity().also {
        val c = cos(a).toFloat(); val s = sin(a).toFloat(); it[0] = c; it[1] = s; it[4] = -s; it[5] = c
    }

    /** T · Rz · Ry · Rx · S (euler radians, applied X then Y then Z). */
    fun trs(
        p: DoubleArray = doubleArrayOf(0.0, 0.0, 0.0),
        r: DoubleArray = doubleArrayOf(0.0, 0.0, 0.0),
        s: DoubleArray = doubleArrayOf(1.0, 1.0, 1.0),
    ): FloatArray {
        var m = translation(p)
        if (r[2] != 0.0) m = multiply(m, rotZ(r[2]))
        if (r[1] != 0.0) m = multiply(m, rotY(r[1]))
        if (r[0] != 0.0) m = multiply(m, rotX(r[0]))
        return multiply(m, scaling(s))
    }

    fun transformPoint(m: FloatArray, p: DoubleArray): DoubleArray {
        val x = p[0]; val y = p[1]; val z = p[2]
        var w = m[3] * x + m[7] * y + m[11] * z + m[15]
        if (w == 0.0) w = 1.0
        return doubleArrayOf(
            (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
            (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
            (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
        )
    }

    /** GL clip z from the engine's 0..1 clip z: `z' = 2z − w` (what GLSL `clipFix()` does). */
    fun glClipZ(z: Double, w: Double): Double = 2 * z - w

    internal fun nearlyEqual(a: FloatArray, b: FloatArray, eps: Float = 1e-5f): Boolean =
        a.indices.all { abs(a[it] - b[it]) <= eps }
}
