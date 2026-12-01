package io.github.lenticualrstone.civilight.scene3d

import io.github.lenticualrstone.civilight.scene3d.biome.BiomeKey
import io.github.lenticualrstone.civilight.scene3d.biome.BiomeSeeds
import io.github.lenticualrstone.civilight.scene3d.biome.Biomes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class BiomesTest {
    @Test
    fun oneFactoryPerKeyInOrder() {
        assertEquals(BiomeKey.entries.toList(), Biomes.all.map { it.key })
        assertEquals(13, BiomeKey.entries.size)
        assertEquals(BiomeKey.entries.size, BiomeKey.entries.map { it.key }.toSet().size)
        for (k in BiomeKey.entries) assertEquals(k, BiomeKey.of(k.key))
    }

    @Test
    fun pickerShowsOnlyFinishedPorts() {
        // 7b: nothing is ported yet, so the picker list is empty
        assertTrue(Biomes.ported.isEmpty())
        assertTrue(Biomes.all.filter { !it.ported }.all { it.shaders.isEmpty() || it.shaders.all { s -> s.key.isNotBlank() } })
    }

    @Test
    fun seedsAreStableAndSpread() {
        assertEquals(BiomeSeeds.of("p-1"), BiomeSeeds.of("p-1"))
        assertNotEquals(BiomeSeeds.of("p-1"), BiomeSeeds.of("p-2"))
        assertTrue(BiomeSeeds.of("") >= 0)
        assertEquals(0x640C292C, BiomeSeeds.of("a")) // FNV-1a("a") = 0xE40C292C, top bit masked
    }
}
