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
        assertEquals(Biomes.all.filter { it.ported }, Biomes.ported)
        // a finished port draws something of its own and namespaces its program keys
        for (f in Biomes.ported) {
            assertTrue("${f.key}: ported without shaders", f.shaders.isNotEmpty())
            for (s in f.shaders) assertTrue("${s.key} must start with ${f.key.key}.", s.key.startsWith(f.key.key + "."))
        }
    }

    @Test
    fun seedsAreStableAndSpread() {
        assertEquals(BiomeSeeds.of("p-1"), BiomeSeeds.of("p-1"))
        assertNotEquals(BiomeSeeds.of("p-1"), BiomeSeeds.of("p-2"))
        assertTrue(BiomeSeeds.of("") >= 0)
        assertEquals(0x640C292C, BiomeSeeds.of("a")) // FNV-1a("a") = 0xE40C292C, top bit masked
    }
}
