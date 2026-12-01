package io.github.lenticualrstone.civilight.scene3d.biome.desertblack

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 검은사막 — not ported yet. Source: scenes/desert-black.js — imports desert-gold.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object DesertBlackBiome : BiomeFactory {
    override val key = BiomeKey.DESERT_BLACK
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
