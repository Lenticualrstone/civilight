package io.github.lenticualrstone.civilight.scene3d.biome.glacier

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 빙하 — not ported yet. Source: scenes/glacier.js — imports CoastSim and the water shader from coast.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object GlacierBiome : BiomeFactory {
    override val key = BiomeKey.GLACIER
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
