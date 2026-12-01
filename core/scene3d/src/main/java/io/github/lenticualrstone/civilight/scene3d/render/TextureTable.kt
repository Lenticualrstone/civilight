package io.github.lenticualrstone.civilight.scene3d.render

/**
 * Every texture the engine creates, as pure data. The GL runtime creates its textures from these specs (format
 * and filter come only from here), and `GlslLintTest` checks the filter rules:
 * - a depth texture read without compare (resolved scene depth) must be NEAREST (ES 3.0 §3.8.13);
 * - a 32F colour texture must be NEAREST (no `OES_texture_float_linear` needed);
 * - compare-mode shadow maps may be LINEAR (hardware 2×2 PCF).
 */
data class TextureSpec(
    val name: String,
    val depth: Boolean,
    val compare: Boolean = false,
    val float32: Boolean = false,
    val linear: Boolean,
)

object TextureTable {
    val SHADOW_A = TextureSpec("shadowA", depth = true, compare = true, float32 = true, linear = true)
    val SHADOW_B = TextureSpec("shadowB", depth = true, compare = true, float32 = true, linear = true)
    /** Resolved opaque colour (RGBA16F, or RGBA8 on the LDR path), sampled by refraction. */
    val OPAQUE = TextureSpec("opaqueTex", depth = false, linear = true)
    /** Resolved single-sample scene depth, read with texelFetch. */
    val SCENE_DEPTH = TextureSpec("sceneDepth", depth = true, compare = false, float32 = true, linear = false)
    /** Final resolve of the frame (read by composite with texelFetch, bloom with LINEAR). */
    val FINAL = TextureSpec("final", depth = false, linear = true)
    val BLOOM = TextureSpec("bloom", depth = false, linear = true)
    /** Scene data textures (heightfields, particle tables): RG32F / RGBA32F, texelFetch only. */
    val SCENE_DATA32F = TextureSpec("sceneData32F", depth = false, float32 = true, linear = false)

    val all = listOf(SHADOW_A, SHADOW_B, OPAQUE, SCENE_DEPTH, FINAL, BLOOM, SCENE_DATA32F)
}
