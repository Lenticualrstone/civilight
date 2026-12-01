package io.github.lenticualrstone.civilight.scene3d.render

import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * The composite maths, mirrored 1:1 by the GLSL in `Glsl.COMPOSITE_FS` (keep both in sync; `CardAlphaTest`
 * tests this copy). Values are linear RGB unless named sRGB.
 */
object Tonemap {
    /** Khronos PBR Neutral. */
    fun neutral(c: DoubleArray): DoubleArray {
        val sc = 0.76; val des = 0.15
        val x = min(c[0], min(c[1], c[2]))
        val off = if (x < 0.08) x - 6.25 * x * x else 0.04
        val o = doubleArrayOf(c[0] - off, c[1] - off, c[2] - off)
        val peak = max(o[0], max(o[1], o[2]))
        if (peak < sc) return o
        val d = 1 - sc
        val np = 1 - d * d / (peak + d - sc)
        for (i in 0 until 3) o[i] *= np / peak
        val g = 1 - 1 / (des * (peak - np) + 1)
        return DoubleArray(3) { o[it] + (np - o[it]) * g }
    }

    fun toSrgb(c: Double): Double {
        val v = c.coerceIn(0.0, 1.0)
        return if (v <= 0.0031308) v * 12.92 else 1.055 * v.pow(1 / 2.4) - 0.055
    }

    fun luma(c: DoubleArray) = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

/**
 * Premultiplied output of a transparent library card (plan 7 "카드 표면").
 *
 * Input: the resolved HDR pixel `hdr = (rgb, a)` where `a` is coverage (models 1, sky 0, a shadow catcher's
 * shadow strength with rgb 0), and the bloom value.
 * - Covered part: tone map of the un-premultiplied colour plus bloom, times `a`.
 * - Light over the empty part (bloom; haze where nothing is drawn): additive, with alpha = its luminance.
 *
 * So: empty → (0, 0); model → (colour, 1); shadow only → (0, shadow).
 */
object CardAlpha {
    fun compose(hdr: DoubleArray, bloom: DoubleArray): DoubleArray {
        val a = hdr[3].coerceIn(0.0, 1.0)
        val lit = DoubleArray(3)
        val glowLin = DoubleArray(3) { bloom[it] }
        if (a > 1.0 / 255) {
            for (i in 0 until 3) lit[i] = hdr[i] / a + bloom[i]
        } else {
            for (i in 0 until 3) glowLin[i] += hdr[i]
        }
        val covered = Tonemap.neutral(lit).map { Tonemap.toSrgb(it) }
        val glow = Tonemap.neutral(glowLin).map { Tonemap.toSrgb(it) }.toDoubleArray()
        val ga = min(1.0, Tonemap.luma(glow))
        return doubleArrayOf(
            covered[0] * a + glow[0] * (1 - a),
            covered[1] * a + glow[1] * (1 - a),
            covered[2] * a + glow[2] * (1 - a),
            min(1.0, a + ga * (1 - a)),
        )
    }
}
