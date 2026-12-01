package io.github.lenticualrstone.civilight.scene3d.biome.resort

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 휴양지 — not ported yet. Source: scenes/resort.js — pool shader, sampleOpaque.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object ResortBiome : BiomeFactory {
    override val key = BiomeKey.RESORT
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
