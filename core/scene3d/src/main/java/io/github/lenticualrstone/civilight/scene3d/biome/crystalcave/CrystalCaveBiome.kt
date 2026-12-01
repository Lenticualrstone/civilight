package io.github.lenticualrstone.civilight.scene3d.biome.crystalcave

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 크리스탈 동굴 — not ported yet. Source: scenes/crystal-cave.js — REVISED by the user: an underground cavity; translucent, softly glowing crystals grow from ceiling, floor and walls (point/line lights, haze, emissive).
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object CrystalCaveBiome : BiomeFactory {
    override val key = BiomeKey.CRYSTAL_CAVE
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
