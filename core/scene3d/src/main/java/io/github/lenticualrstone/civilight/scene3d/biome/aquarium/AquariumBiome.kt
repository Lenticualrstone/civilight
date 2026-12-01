package io.github.lenticualrstone.civilight.scene3d.biome.aquarium

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 아쿠아리움 — not ported yet. Source: scenes/aquarium.js — REVISED: water fills the whole cube (height = width); 5 pipelines, instancing, onOpaque.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object AquariumBiome : BiomeFactory {
    override val key = BiomeKey.AQUARIUM
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
