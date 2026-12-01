package io.github.lenticualrstone.civilight.scene3d.biome.coast

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 해안 — not ported yet. Source: scenes/coast.js — water family; owns the CoastSim port (CPU) and the water shader shared with 섬 and 빙하.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object CoastBiome : BiomeFactory {
    override val key = BiomeKey.COAST
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
