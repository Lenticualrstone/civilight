package io.github.lenticualrstone.civilight.scene3d.math

import kotlin.math.pow

/**
 * Colours of the engine. `"#rrggbb"` / `"#rgb"` strings are sRGB and become linear; a [Rgb] is linear already.
 * Port of `color`, `srgbToLinear`, `hexToSrgb` in `engine.js`.
 */
data class Rgb(val r: Double, val g: Double, val b: Double) {
    operator fun times(s: Double) = Rgb(r * s, g * s, b * s)

    companion object {
        val WHITE = Rgb(1.0, 1.0, 1.0)
        val BLACK = Rgb(0.0, 0.0, 0.0)
        fun grey(v: Double) = Rgb(v, v, v)
    }
}

object Colors {
    private val cache = HashMap<String, Rgb>()

    fun srgbToLinear(c: Double): Double = if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)

    /** `'#rrggbb'` → sRGB 0..1 components. */
    fun hexToSrgb(hex: String): Rgb {
        var h = hex.removePrefix("#")
        if (h.length == 3) h = h.map { "$it$it" }.joinToString("")
        val n = h.toInt(16)
        return Rgb(((n shr 16) and 255) / 255.0, ((n shr 8) and 255) / 255.0, (n and 255) / 255.0)
    }

    /** sRGB hex → linear. Cached like the web engine. */
    fun linear(hex: String): Rgb = synchronized(cache) {
        cache.getOrPut(hex) { hexToSrgb(hex).let { Rgb(srgbToLinear(it.r), srgbToLinear(it.g), srgbToLinear(it.b)) } }
    }
}

/** A colour value as the web engine accepts it: hex (sRGB) or linear. */
sealed interface ColorValue {
    fun linear(): Rgb

    data class Hex(val hex: String) : ColorValue {
        override fun linear() = Colors.linear(hex)
    }

    data class Linear(val rgb: Rgb) : ColorValue {
        override fun linear() = rgb
    }
}

fun hex(h: String): ColorValue = ColorValue.Hex(h)
fun lin(r: Double, g: Double, b: Double): ColorValue = ColorValue.Linear(Rgb(r, g, b))
