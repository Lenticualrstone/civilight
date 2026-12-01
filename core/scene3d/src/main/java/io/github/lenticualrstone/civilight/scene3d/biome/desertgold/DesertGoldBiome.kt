package io.github.lenticualrstone.civilight.scene3d.biome.desertgold

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 황금사막 — not ported yet. Source: scenes/desert-gold.js — owns the sand-wind particle port (RG32F heightmap + RGBA32F particle table, texelFetch) shared with 검은사막 and 빙원.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object DesertGoldBiome : BiomeFactory {
    override val key = BiomeKey.DESERT_GOLD
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
