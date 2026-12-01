package io.github.lenticualrstone.civilight.scene3d

import io.github.lenticualrstone.civilight.scene3d.noise.Noise
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

class NoiseParityTest {
    @Test
    fun randMatchesWebEngine() {
        val rows = Fixtures.lines("noise.txt").filter { it.startsWith("rand ") }
        assertEquals(5, rows.size)
        for (row in rows) {
            val f = row.split(' ')
            val n = Noise.make(f[1].toLong())
            for (k in 2 until f.size) assertEquals("seed ${f[1]} #$k", f[k].toDouble(), n.rand(), 0.0)
        }
    }

    @Test
    fun noiseFunctionsMatchWebEngine() {
        val rows = Fixtures.lines("noise.txt").filter { it.startsWith("s ") }
        assertEquals(25, rows.size)
        val cache = HashMap<Long, Noise>()
        for (row in rows) {
            val f = row.split(' ')
            val seed = f[1].toLong()
            // The web runs 8 rand() calls before sampling; noise functions do not depend on rand state.
            val n = cache.getOrPut(seed) { Noise.make(seed) }
            val x = f[2].toDouble(); val y = f[3].toDouble(); val z = f[4].toDouble()
            val want = f.subList(5, 11).map { it.toDouble() }
            val got = listOf(
                n.value2(x, y), n.value3(x, y, z), n.simplex2(x, y), n.simplex3(x, y, z), n.fbm2(x, y),
                n.fbm3(x, y, z, octaves = 3, lacunarity = 2.1, gain = 0.45),
            )
            for (k in want.indices) assertEquals("$row [$k]", want[k], got[k], 1e-12)
        }
    }

    @Test
    fun seedOfIsStableAndSpreads() {
        assertEquals(Noise.seedOf("p-1"), Noise.seedOf("p-1"))
        assertNotEquals(Noise.seedOf("p-1"), Noise.seedOf("p-2"))
        assertNotEquals(0, Noise.seedOf(""))
    }
}
