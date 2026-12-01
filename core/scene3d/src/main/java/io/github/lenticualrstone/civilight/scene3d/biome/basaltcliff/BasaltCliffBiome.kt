package io.github.lenticualrstone.civilight.scene3d.biome.basaltcliff

import io.github.lenticualrstone.civilight.scene3d.biome.Biome
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeFactory
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeOptions
import io.github.lenticualrstone.civilight.scene3d.biome.NotPortedException
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * 주상절리 — not ported yet. Source: NEW, no web source yet: a cliff of black columnar basalt with breaking waves; some columns are clusters of translucent emerald-to-aqua glass hexagonal prisms. Needs a web prototype (or a direct native design) first.
 * Follow core/scene3d/PORTING.md; keep every file of this port in this package.
 */
object BasaltCliffBiome : BiomeFactory {
    override val key = BiomeKey.BASALT_CLIFF
    override val ported = false
    override val shaders: List<ProgramSpec> = emptyList()
    override fun create(scene: Scene, opts: BiomeOptions): Biome = throw NotPortedException(key)
}
