package io.github.lenticualrstone.civilight.scene3d.biome.deepsea

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 심해 — not ported yet. Source: scenes/deep-sea.js — REVISED: water fills the whole cube (height = width), an exception to the shallow block rule.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object DeepSeaBiome : BiomeFactory {
    override val key = BiomeKey.DEEP_SEA
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
