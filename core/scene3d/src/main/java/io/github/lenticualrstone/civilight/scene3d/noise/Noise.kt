package io.github.lenticualrstone.civilight.scene3d.noise

import kotlin.math.floor
import kotlin.math.sqrt

/**
 * Seeded noise set, a bit-exact port of `makeNoise(seed)` in `engine.js` (xorshift32 + permutation table;
 * value, simplex and fBm). All noise functions return roughly −1..1. The same seed gives the same numbers as the
 * web prototype (checked by `NoiseParityTest` against fixtures generated with node).
 *
 * Not thread-safe: [rand] advances internal state. Create one per scene build.
 */
class Noise(seed: Int = 1) {
    private var s: Int = if (seed == 0) 1 else seed
    private val perm = IntArray(512)

    init {
        val p = IntArray(256) { it }
        for (i in 255 downTo 1) {
            val j = floor(rand() * (i + 1)).toInt()
            val t = p[i]; p[i] = p[j]; p[j] = t
        }
        for (i in 0 until 512) perm[i] = p[i and 255]
    }

    /** Uniform 0..1 (xorshift32). */
    fun rand(): Double {
        s = s xor (s shl 13)
        s = s xor (s ushr 17)
        s = s xor (s shl 5)
        return (s.toLong() and 0xFFFFFFFFL).toDouble() / 4294967296.0
    }

    private fun fade(t: Double) = t * t * t * (t * (t * 6 - 15) + 10)
    private fun lerp(a: Double, b: Double, t: Double) = a + (b - a) * t
    private fun h2(i: Int, j: Int) = perm[(i and 255) + perm[j and 255]] / 127.5 - 1
    private fun h3(i: Int, j: Int, k: Int) = perm[(i and 255) + perm[(j and 255) + perm[k and 255]]] / 127.5 - 1

    fun value2(x: Double, y: Double): Double {
        val xf = floor(x); val yf = floor(y)
        val xi = xf.toInt(); val yi = yf.toInt()
        val u = fade(x - xf); val v = fade(y - yf)
        return lerp(lerp(h2(xi, yi), h2(xi + 1, yi), u), lerp(h2(xi, yi + 1), h2(xi + 1, yi + 1), u), v)
    }

    fun value3(x: Double, y: Double, z: Double): Double {
        val xf = floor(x); val yf = floor(y); val zf = floor(z)
        val xi = xf.toInt(); val yi = yf.toInt(); val zi = zf.toInt()
        val u = fade(x - xf); val v = fade(y - yf); val w = fade(z - zf)
        val a = lerp(lerp(h3(xi, yi, zi), h3(xi + 1, yi, zi), u), lerp(h3(xi, yi + 1, zi), h3(xi + 1, yi + 1, zi), u), v)
        val b = lerp(
            lerp(h3(xi, yi, zi + 1), h3(xi + 1, yi, zi + 1), u),
            lerp(h3(xi, yi + 1, zi + 1), h3(xi + 1, yi + 1, zi + 1), u), v,
        )
        return lerp(a, b, w)
    }

    fun simplex2(xin: Double, yin: Double): Double {
        val s0 = (xin + yin) * F2
        val i = floor(xin + s0).toInt(); val j = floor(yin + s0).toInt()
        val t = (i + j) * G2
        val x0 = xin - (i - t); val y0 = yin - (j - t)
        val i1 = if (x0 > y0) 1 else 0; val j1 = if (x0 > y0) 0 else 1
        val x1 = x0 - i1 + G2; val y1 = y0 - j1 + G2; val x2 = x0 - 1 + 2 * G2; val y2 = y0 - 1 + 2 * G2
        val ii = i and 255; val jj = j and 255
        return 70 * (
            c2(perm[ii + perm[jj]] % 12, x0, y0) +
                c2(perm[ii + i1 + perm[jj + j1]] % 12, x1, y1) +
                c2(perm[ii + 1 + perm[jj + 1]] % 12, x2, y2)
            )
    }

    private fun c2(gx: Int, x: Double, y: Double): Double {
        var tt = 0.5 - x * x - y * y
        if (tt < 0) return 0.0
        tt *= tt
        val g = G3[gx]
        return tt * tt * (g[0] * x + g[1] * y)
    }

    fun simplex3(xin: Double, yin: Double, zin: Double): Double {
        val f3 = 1.0 / 3; val g3 = 1.0 / 6
        val s0 = (xin + yin + zin) * f3
        val i = floor(xin + s0).toInt(); val j = floor(yin + s0).toInt(); val k = floor(zin + s0).toInt()
        val t = (i + j + k) * g3
        val x0 = xin - (i - t); val y0 = yin - (j - t); val z0 = zin - (k - t)
        val i1: Int; val j1: Int; val k1: Int; val i2: Int; val j2: Int; val k2: Int
        if (x0 >= y0) {
            if (y0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 1; k2 = 0 }
            else if (x0 >= z0) { i1 = 1; j1 = 0; k1 = 0; i2 = 1; j2 = 0; k2 = 1 }
            else { i1 = 0; j1 = 0; k1 = 1; i2 = 1; j2 = 0; k2 = 1 }
        } else {
            if (y0 < z0) { i1 = 0; j1 = 0; k1 = 1; i2 = 0; j2 = 1; k2 = 1 }
            else if (x0 < z0) { i1 = 0; j1 = 1; k1 = 0; i2 = 0; j2 = 1; k2 = 1 }
            else { i1 = 0; j1 = 1; k1 = 0; i2 = 1; j2 = 1; k2 = 0 }
        }
        val x1 = x0 - i1 + g3; val y1 = y0 - j1 + g3; val z1 = z0 - k1 + g3
        val x2 = x0 - i2 + 2 * g3; val y2 = y0 - j2 + 2 * g3; val z2 = z0 - k2 + 2 * g3
        val x3 = x0 - 1 + 0.5; val y3 = y0 - 1 + 0.5; val z3 = z0 - 1 + 0.5
        val ii = i and 255; val jj = j and 255; val kk = k and 255
        return 32 * (
            c3(perm[ii + perm[jj + perm[kk]]] % 12, x0, y0, z0) +
                c3(perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]] % 12, x1, y1, z1) +
                c3(perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]] % 12, x2, y2, z2) +
                c3(perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]] % 12, x3, y3, z3)
            )
    }

    private fun c3(gi: Int, x: Double, y: Double, z: Double): Double {
        var tt = 0.6 - x * x - y * y - z * z
        if (tt < 0) return 0.0
        tt *= tt
        val g = G3[gi]
        return tt * tt * (g[0] * x + g[1] * y + g[2] * z)
    }

    fun fbm2(x: Double, y: Double, octaves: Int = 5, lacunarity: Double = 2.0, gain: Double = 0.5): Double {
        var a = 0.5; var f = 1.0; var sum = 0.0; var norm = 0.0
        for (o in 0 until octaves) { sum += a * simplex2(x * f, y * f); norm += a; a *= gain; f *= lacunarity }
        return sum / norm
    }

    fun fbm3(x: Double, y: Double, z: Double, octaves: Int = 5, lacunarity: Double = 2.0, gain: Double = 0.5): Double {
        var a = 0.5; var f = 1.0; var sum = 0.0; var norm = 0.0
        for (o in 0 until octaves) { sum += a * simplex3(x * f, y * f, z * f); norm += a; a *= gain; f *= lacunarity }
        return sum / norm
    }

    companion object {
        private val F2 = 0.5 * (sqrt(3.0) - 1)
        private val G2 = (3 - sqrt(3.0)) / 6
        private val G3 = arrayOf(
            intArrayOf(1, 1, 0), intArrayOf(-1, 1, 0), intArrayOf(1, -1, 0), intArrayOf(-1, -1, 0),
            intArrayOf(1, 0, 1), intArrayOf(-1, 0, 1), intArrayOf(1, 0, -1), intArrayOf(-1, 0, -1),
            intArrayOf(0, 1, 1), intArrayOf(0, -1, 1), intArrayOf(0, 1, -1), intArrayOf(0, -1, -1),
        )

        /** `makeNoise(seed)`; `seed` is taken as an unsigned 32-bit value like `seed >>> 0`. */
        fun make(seed: Long): Noise = Noise((seed and 0xFFFFFFFFL).toInt())

        /** Stable 32-bit seed from a key (project or place key), FNV-1a. Not stored; see the 0.9.3 plan. */
        fun seedOf(key: String): Int {
            var h = 0x811C9DC5.toInt()
            for (ch in key) { h = h xor ch.code; h *= 0x01000193 }
            return if (h == 0) 1 else h
        }
    }
}
