package io.github.lenticualrstone.civilight.scene3d

import io.github.lenticualrstone.civilight.scene3d.geometry.Geometry
import io.github.lenticualrstone.civilight.scene3d.geometry.Mesh
import io.github.lenticualrstone.civilight.scene3d.math.hex
import io.github.lenticualrstone.civilight.scene3d.math.lin
import io.github.lenticualrstone.civilight.scene3d.noise.Noise
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sin

class GeometryParityTest {
    private fun d(vararg v: Double) = v

    private fun meshes(): Map<String, Mesh> {
        val rn = Noise.make(31); val rr = Noise.make(38); val rs = Noise.make(39)
        return linkedMapOf(
            "roundedBox" to Geometry.roundedBox(2.3, 0.5, 2.3, 0.24, 10, 4),
            "roundedBoxSharp" to Geometry.roundedBox(1.0, 2.0, 3.0, 0.0),
            "lathe" to Geometry.lathe(listOf(d(0.0, 0.0), d(0.4, 0.0), d(0.4, 0.0), d(0.35, 0.6), d(0.2, 0.9), d(0.2, 0.9), d(0.0, 1.0)), segments = 48),
            "loft" to Geometry.loft(listOf(d(0.0, 0.0, 0.0), d(0.5, 0.5, 0.2), d(1.0, 0.4, -0.3), d(1.4, 1.1, 0.0)), { u -> 0.05 + 0.1 * u }, radialSegments = 12, segments = 40),
            "tubeClosed" to Geometry.tube(listOf(d(1.0, 0.0, 0.0), d(0.0, 0.3, 1.0), d(-1.0, 0.0, 0.0), d(0.0, -0.3, -1.0)), 0.07, radialSegments = 10, segments = 32, closed = true),
            "extrude" to Geometry.extrude(listOf(d(0.0, 0.0), d(1.0, 0.0), d(1.2, 0.6), d(0.5, 1.1), d(-0.2, 0.7)), depth = 0.3, bevel = 0.04, bevelSegments = 4),
            "extrudeCW" to Geometry.extrude(listOf(d(0.0, 0.0), d(0.0, 1.0), d(1.0, 1.0), d(1.0, 0.0)), depth = 0.2, bevel = 0.02, bevelSegments = 2),
            "heightfield" to Geometry.heightfield(2.3, 2.3, 48, 40, { x, z -> 0.2 * rn.fbm2(x * 1.3, z * 1.3) + 0.05 * sin(x * 3) }),
            "plane" to Geometry.plane(240.0, 240.0),
            "icosphere" to Geometry.icosphere(0.8, 3),
            "icosphereRock" to Geometry.icosphere(0.11, 2, { v -> 0.22 * rr.simplex3(v[0] * 2.1 + 3, v[1] * 2.1, v[2] * 2.1) }, flat = true),
            "icosphereSmooth" to Geometry.icosphere(0.5, 2, { v -> 0.15 * rs.simplex3(v[0] * 2, v[1] * 2, v[2] * 2) }),
            "painted" to Geometry.roundedBox(1.0, 1.0, 1.0, 0.2, 4, 2, color = { p, _ -> if (p[1] > 0) hex("#D9C6A3") else lin(0.1, 0.2, 0.3) }),
        )
    }

    private fun close(what: String, want: Double, got: Double, rel: Double = 1e-5) {
        // JS Math.hypot (3 args) and Kotlin sqrt can differ by an ulp; sums over ~1000 floats get ~1e-4 absolute noise.
        val tol = max(2e-3, abs(want) * rel)
        assertTrue("$what want $want got $got", abs(want - got) <= tol)
    }

    @Test
    fun meshesMatchWebEngine() {
        val rows = Fixtures.lines("geometry.txt").associate { val f = it.split(' '); f[0] to f }
        val ms = meshes()
        assertEquals(rows.keys, ms.keys)
        for ((name, m) in ms) {
            val f = rows.getValue(name)
            assertEquals("$name vertices", f[1].toInt(), m.vertexCount)
            assertEquals("$name indices", f[2].toInt(), m.indices.size)
            var isum = 0L
            m.indices.forEachIndexed { i, v -> isum = (isum + v.toLong() * ((i % 13) + 1)) % 1000000007L }
            assertEquals("$name index checksum (winding)", f[3].toLong(), isum)
            fun wsum(a: FloatArray): Double { var s = 0.0; a.forEachIndexed { i, v -> s += v * ((i % 7) + 1).toDouble() }; return s }
            close("$name positions", f[4].toDouble(), wsum(m.positions))
            close("$name normals", f[5].toDouble(), wsum(m.normals))
            close("$name uvs", f[6].toDouble(), m.uvs.sumOf { it.toDouble() })
            close("$name colors", f[7].toDouble(), m.colors.sumOf { it.toDouble() })
            for (k in 0 until 3) {
                close("$name min$k", f[8 + k].toDouble(), m.bounds.min[k])
                close("$name max$k", f[11 + k].toDouble(), m.bounds.max[k])
            }
        }
    }

    @Test
    fun windingIsOutward() {
        // Every triangle's geometric normal agrees with its vertex normals (fixWinding contract).
        for ((name, m) in meshes()) {
            val P = m.positions; val N = m.normals; val I = m.indices
            var bad = 0
            var t = 0
            while (t < I.size) {
                val a = I[t] * 3; val b = I[t + 1] * 3; val c = I[t + 2] * 3
                val e1 = doubleArrayOf((P[b] - P[a]).toDouble(), (P[b + 1] - P[a + 1]).toDouble(), (P[b + 2] - P[a + 2]).toDouble())
                val e2 = doubleArrayOf((P[c] - P[a]).toDouble(), (P[c + 1] - P[a + 1]).toDouble(), (P[c + 2] - P[a + 2]).toDouble())
                val g = doubleArrayOf(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
                val s = g[0] * (N[a] + N[b] + N[c]) + g[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + g[2] * (N[a + 2] + N[b + 2] + N[c + 2])
                if (s < -1e-9) bad++
                t += 3
            }
            assertEquals("$name inward triangles", 0, bad)
        }
    }
}
