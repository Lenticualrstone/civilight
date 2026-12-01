package io.github.lenticualrstone.civilight.scene3d.shader

import io.github.lenticualrstone.civilight.scene3d.render.TextureTable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Static checks on every shader string (plan 7 "셰이더 정적 검사"), runnable without glslang. */
class GlslLintTest {
    private val sources: List<Pair<String, String>> =
        ShaderCatalog.all.flatMap { listOf("${it.key}.vert" to it.vertex, "${it.key}.frag" to it.fragment) }

    @Test
    fun headerAndPrecision() {
        for ((name, s) in sources) {
            assertTrue("$name: first line must be #version 300 es", s.lineSequence().first() == "#version 300 es")
            assertTrue("$name: precision", Regex("""precision\s+(highp|mediump)\s+float;""").containsMatchIn(s))
        }
    }

    @Test
    fun noWgslLeftovers() {
        val bad = listOf(Regex("""\bfn\s"""), Regex("""\blet\s"""), Regex("""var<"""), Regex("""@group"""), Regex("""\bvec3f\b"""),
            Regex("""\bvec4f\b"""), Regex("""\btextureLoad\b"""), Regex("""\bf32\b"""), Regex("""@builtin"""))
        for ((name, s) in sources) for (r in bad) assertFalse("$name contains WGSL token ${r.pattern}", r.containsMatchIn(s))
    }

    @Test
    fun nothingBeyondEs30() {
        val bad = listOf(Regex("""\bbuffer\s+\w+\s*\{"""), Regex("""layout\s*\(\s*local_size"""), Regex("""\bimageLoad\b"""),
            Regex("""\bimageStore\b"""), Regex("""#version\s+3[12]0"""), Regex("""layout\s*\(\s*binding"""), Regex("""\btextureGather\b"""))
        for ((name, s) in sources) for (r in bad) assertFalse("$name uses non-ES3.0 ${r.pattern}", r.containsMatchIn(s))
    }

    @Test
    fun programKeysUnique() {
        val keys = ShaderCatalog.all.map { it.key }
        assertEquals(keys.size, keys.toSet().size)
    }

    @Test
    fun textureTableFilters() {
        for (t in TextureTable.all) {
            if (t.depth && !t.compare) assertFalse("${t.name}: non-compare depth must be NEAREST", t.linear)
            if (t.float32 && !t.depth) assertFalse("${t.name}: 32F colour must be NEAREST", t.linear)
        }
    }
}
