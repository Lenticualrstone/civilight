package io.github.lenticualrstone.civilight.scene3d.shader

/**
 * A GLSL ES 3.00 program: full vertex and fragment sources (header included). [key] is unique across the app
 * and names the program in logs and in `GlslCompileTest`.
 *
 * Build sources with [Glsl] chunks through [EngineShaders.objectProgram] / [EngineShaders.fullscreenProgram] or
 * the preludes, so scene shaders get the same `Frame`, lighting and conventions as the engine.
 */
data class ProgramSpec(val key: String, val vertex: String, val fragment: String)

object EngineShaders {
    /** Vertex prelude: header + `Frame` (+ `Obj` + vertex inputs when [obj]). */
    fun vertexPrelude(obj: Boolean = true): String =
        Glsl.HEADER + Glsl.FRAME + (if (obj) Glsl.OBJ + Glsl.VERTEX_INPUTS else "")

    /**
     * Fragment prelude: header + `Frame` + shadow samplers + lighting (+ `Obj` helpers when [obj], + `opaqueTex` /
     * `sceneDepth` helpers when [trans]) + `outColor`.
     */
    fun fragmentPrelude(obj: Boolean = true, trans: Boolean = false): String =
        Glsl.HEADER + Glsl.FRAME + (if (obj) Glsl.OBJ else "") + Glsl.FRAME_TEX + Glsl.LIGHTING +
            (if (obj) Glsl.OBJ_FS else "") + (if (trans) Glsl.TRANS_BIND else "") + Glsl.OUT

    /** A program drawing engine meshes with the engine vertex shader and a custom fragment [body]. */
    fun objectProgram(key: String, body: String, trans: Boolean = false): ProgramSpec =
        ProgramSpec(key, vertexPrelude(true) + Glsl.OBJ_VS, fragmentPrelude(true, trans) + body)

    /** A full-screen program (`gl_VertexID` triangle, `vNdc`) with the frame/lighting prelude. */
    fun fullscreenProgram(key: String, body: String, trans: Boolean = false): ProgramSpec =
        ProgramSpec(key, Glsl.HEADER + Glsl.FULLSCREEN_VS, fragmentPrelude(false, trans) + body)

    private fun post(key: String, body: String) =
        ProgramSpec(key, Glsl.HEADER + Glsl.FULLSCREEN_VS, Glsl.HEADER + Glsl.POST_COMMON + Glsl.OUT + body)

    val OPAQUE = objectProgram("engine.opaque", Glsl.OPAQUE_FS)
    val BACK = objectProgram("engine.back", Glsl.BACK_FS)
    val TRANS = objectProgram("engine.trans", Glsl.TRANS_FS, trans = true)
    val SKY = fullscreenProgram("engine.sky", Glsl.SKY_FS)
    val HAZE = fullscreenProgram("engine.haze", Glsl.HAZE_FS, trans = true)
    val SHADOW = ProgramSpec(
        "engine.shadow",
        vertexPrelude(true) + Glsl.SHADOW_VS,
        Glsl.HEADER + Glsl.EMPTY_FS,
    )
    val BLOOM_DOWN = post("engine.bloomDown", Glsl.BLOOM_COMMON + Glsl.BLOOM_DOWN_FS)
    val BLOOM_UP = post("engine.bloomUp", Glsl.BLOOM_COMMON + Glsl.BLOOM_UP_FS)
    val COMPOSITE = post("engine.composite", Glsl.COMPOSITE_FS)

    val all: List<ProgramSpec> = listOf(OPAQUE, BACK, TRANS, SKY, HAZE, SHADOW, BLOOM_DOWN, BLOOM_UP, COMPOSITE)
}

/**
 * Every program in the app — the engine's plus each ported scene's. `GlslCompileTest` compiles and links all of
 * them with glslangValidator.
 *
 * **Biome porters:** add your scene's `ProgramSpec` list to [sceneSets] (one line per biome, keep the order of
 * PORTING.md). Do not build shader strings anywhere else, so the test sees exactly what the device compiles.
 */
object ShaderCatalog {
    val sceneSets: List<List<ProgramSpec>> = listOf(
        // CoastShaders.all,  (7c and later add their lists here)
    )

    val all: List<ProgramSpec> get() = EngineShaders.all + sceneSets.flatten()
}
