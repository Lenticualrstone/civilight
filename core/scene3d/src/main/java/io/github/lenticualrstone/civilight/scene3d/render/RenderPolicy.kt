package io.github.lenticualrstone.civilight.scene3d.render

import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** What the GL probe found at start (filled on the render thread; pure data here). */
data class GlFeatures(
    val es3: Boolean,
    val extensions: Set<String> = emptySet(),
    val maxSamples: Int = 0,
    /** Sample counts `glGetInternalformativ(GL_RENDERBUFFER, GL_RGBA16F, GL_SAMPLES)` reports. */
    val rgba16fSamples: IntArray = IntArray(0),
    val maxTextureSize: Int = 2048,
    val uboOffsetAlignment: Int = 256,
    val renderer: String = "",
) {
    val colorBufferHalfFloat: Boolean
        get() = "GL_EXT_color_buffer_half_float" in extensions || "GL_EXT_color_buffer_float" in extensions

    companion object {
        val NONE = GlFeatures(es3 = false)
    }
}

/** The render path chosen from [GlFeatures]. */
data class RenderTier(
    val ok: Boolean,
    /** RGBA16F targets + bloom chain; false = LDR RGBA8 (tone map inside shaders, no bloom). */
    val hdr: Boolean,
    /** Largest MSAA sample count usable for the colour target (0 = off). */
    val maxMsaa: Int,
    val reason: String = "",
) {
    companion object {
        fun choose(f: GlFeatures): RenderTier {
            if (!f.es3) return RenderTier(false, false, 0, "no ES 3.0 context")
            val hdr = f.colorBufferHalfFloat
            val samples = if (hdr) f.rgba16fSamples.filter { it <= f.maxSamples }.maxOrNull() ?: 0 else f.maxSamples
            return RenderTier(true, hdr, min(4, max(0, samples)).let { if (it == 1) 0 else it })
        }
    }
}

/** `PowerManager.THERMAL_STATUS_*` buckets the engine reacts to. */
enum class Thermal { NORMAL, MODERATE, SEVERE;
    companion object {
        /** From `PowerManager.THERMAL_STATUS_*` (NONE 0, LIGHT 1, MODERATE 2, SEVERE 3, CRITICAL 4, …). */
        fun of(status: Int): Thermal = when {
            status >= 3 -> SEVERE
            status >= 2 -> MODERATE
            else -> NORMAL
        }
    }
}

enum class SurfaceKind { CARD, HERO, BACKDROP }

/** Internal resolution, MSAA, shadow size and frame rate per surface (plan 7: memory, heat and power). */
object RenderBudget {
    /** Internal pixels = dp × min(density, 2), like the web `dprMax: 2`. */
    fun internalSize(widthPx: Int, heightPx: Int, density: Float): Pair<Int, Int> {
        val d = if (density <= 0f) 1f else density
        val scale = min(d, 2f) / d
        return max(1, (widthPx * scale).roundToInt()) to max(1, (heightPx * scale).roundToInt())
    }

    /** MSAA samples: hero 4 → 2 on memory pressure or heat → 0 when severe; cards 4 (small) until severe. */
    fun msaa(kind: SurfaceKind, tier: RenderTier, thermal: Thermal, lowMemory: Boolean): Int {
        val want = when (kind) {
            SurfaceKind.BACKDROP -> 0
            SurfaceKind.CARD -> if (thermal == Thermal.SEVERE) 2 else 4
            SurfaceKind.HERO -> when {
                thermal == Thermal.SEVERE -> 0
                lowMemory || thermal == Thermal.MODERATE -> 2
                else -> 4
            }
        }
        return clampSamples(want, tier.maxMsaa)
    }

    private fun clampSamples(want: Int, maxMsaa: Int): Int {
        val s = min(want, maxMsaa)
        return when {
            s >= 4 -> 4
            s >= 2 -> 2
            else -> 0
        }
    }

    fun shadowSize(kind: SurfaceKind): Int = if (kind == SurfaceKind.HERO) 2048 else 1024

    /** Live frame cap: 60 (the Fold 8 panel runs 120 Hz), 30 when warm, 0 = no live animation when severe. */
    fun liveFps(thermal: Thermal): Int = when (thermal) {
        Thermal.NORMAL -> 60
        Thermal.MODERATE -> 30
        Thermal.SEVERE -> 0
    }

    /** Most window surfaces attached at once (library cards); the rest show their cover. */
    const val MAX_SURFACES = 12

    /** Bloom mip levels: half resolution down to about 8 px, at most [maxLevels]. */
    fun bloomLevels(w: Int, h: Int, maxLevels: Int = 6): List<Pair<Int, Int>> {
        val out = ArrayList<Pair<Int, Int>>()
        var lw = w; var lh = h
        for (i in 0 until max(1, min(8, maxLevels))) {
            lw = max(1, lw shr 1); lh = max(1, lh shr 1)
            out.add(lw to lh)
            if (min(lw, lh) <= 8) break
        }
        return out
    }

    /** Scratch target size: grows only, rounded up to 64. */
    fun scratchSize(current: Int, need: Int): Int = if (need <= current) current else ((max(need, 64) + 63) / 64) * 64
}

/**
 * Render-on-change: a view draws a frame only when one of these holds (plan 7). Otherwise the TextureView keeps
 * showing its last frame.
 */
data class FrameNeeds(
    val firstFrame: Boolean,
    val sizeChanged: Boolean,
    val sceneChanged: Boolean,
    val cameraMoving: Boolean,
    val live: Boolean,
    val sceneWantsFrame: Boolean,
) {
    fun shouldRender(scrolling: Boolean, liveAllowed: Boolean): Boolean {
        if (firstFrame || sizeChanged) return true
        // While a card row scrolls, resting cards are not redrawn (swap buffers could block the render thread).
        if (scrolling && !live) return false
        return sceneChanged || cameraMoving || sceneWantsFrame || (live && liveAllowed)
    }
}
