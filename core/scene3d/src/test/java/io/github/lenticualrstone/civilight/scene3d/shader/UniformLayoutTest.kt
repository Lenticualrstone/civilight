package io.github.lenticualrstone.civilight.scene3d.shader

import io.github.lenticualrstone.civilight.scene3d.render.FrameLayout
import io.github.lenticualrstone.civilight.scene3d.render.ObjLayout
import io.github.lenticualrstone.civilight.scene3d.render.UboBindings
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The std140 offsets in `FrameLayout` / `ObjLayout` match the GLSL blocks (all members are vec4/mat4/struct of vec4). */
class UniformLayoutTest {
    private fun offsets(block: String, name: String): Map<String, Int> {
        val body = Regex("""uniform\s+$name\s*\{(.*?)\}""", RegexOption.DOT_MATCHES_ALL).find(block)!!.groupValues[1]
            .lines().map { it.substringBefore("//") }.joinToString(" ")
        val out = LinkedHashMap<String, Int>(); var off = 0
        for (decl in body.split(';').map { it.trim() }.filter { it.isNotEmpty() }) {
            val parts = decl.split(Regex("\\s+"))
            val type = parts[0]
            for (n in parts.drop(1).joinToString(" ").split(',').map { it.trim() }) {
                val arr = Regex("""(\w+)\[(\d+)]""").find(n)
                val id = arr?.groupValues?.get(1) ?: n
                val count = arr?.groupValues?.get(2)?.toInt() ?: 1
                val size = when (type) { "mat4" -> 16; "vec4" -> 4; "GlowLight" -> 16; else -> error("unexpected $type") }
                out[id] = off; off += size * count
            }
        }
        out["__end"] = off
        return out
    }

    @Test
    fun frameBlock() {
        val o = offsets(Glsl.FRAME, "Frame")
        assertEquals(FrameLayout.VIEW_PROJ, o["viewProj"]); assertEquals(FrameLayout.LIGHT_VIEW_PROJ, o["lightViewProj"])
        assertEquals(FrameLayout.CAM_POS, o["camPos"]); assertEquals(FrameLayout.FOG, o["fog"])
        assertEquals(FrameLayout.VIEWPORT, o["viewport"]); assertEquals(FrameLayout.MISC, o["misc"])
        assertEquals(FrameLayout.LIGHT_INFO, o["lightInfo"]); assertEquals(FrameLayout.LIGHTS, o["lights"])
        assertEquals(FrameLayout.MODE, o["mode"]); assertEquals(FrameLayout.FLOATS, o["__end"])
        assertEquals(Scene.MAX_LIGHTS * FrameLayout.LIGHT_FLOATS, FrameLayout.MODE - FrameLayout.LIGHTS)
        assertTrue("Frame fits the ES 3.0 minimum UBO size", FrameLayout.BYTES <= 16384)
    }

    @Test
    fun objBlock() {
        val o = offsets(Glsl.OBJ, "Obj")
        assertEquals(ObjLayout.MODEL, o["model"]); assertEquals(ObjLayout.BASE, o["base"]); assertEquals(ObjLayout.TRANS, o["trans"])
        assertEquals(ObjLayout.BAND0, o["band0"]); assertEquals(ObjLayout.BAND_P, o["bandP"]); assertEquals(ObjLayout.EXTRA, o["extra"])
        assertEquals(ObjLayout.EXTRA2, o["extra2"]); assertEquals(ObjLayout.FLOATS, o["__end"])
        assertEquals(512, ObjLayout.stride(256)); assertEquals(320, ObjLayout.stride(16))
    }

    @Test
    fun blockNamesAndUnits() {
        // the runtime binds blocks and samplers by these names (gl/GlResources.kt)
        for (p in ShaderCatalog.all) {
            val src = p.vertex + p.fragment
            Regex("""uniform\s+(\w+)\s*\{""").findAll(src).forEach { assertTrue("${p.key}: block ${it.groupValues[1]}", it.groupValues[1] in setOf("Frame", "Obj", "SceneU")) }
        }
        assertEquals(0, UboBindings.FRAME); assertEquals(1, UboBindings.OBJECT)
        assertTrue(UboBindings.FIRST_SCENE_UNIT > UboBindings.UNIT_DEPTH)
    }
}
