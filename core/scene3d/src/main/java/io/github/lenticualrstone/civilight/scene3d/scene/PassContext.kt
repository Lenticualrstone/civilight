package io.github.lenticualrstone.civilight.scene3d.scene

import io.github.lenticualrstone.civilight.scene3d.camera.CameraMatrices
import io.github.lenticualrstone.civilight.scene3d.geometry.Mesh
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec

/**
 * What a scene hook (`Scene.onOpaque` / `Scene.onTransparent`) gets. Port of the web hook `ctx`.
 *
 * State on entry (both hooks):
 * - the view's MSAA framebuffer is bound, viewport `(0, 0, width, height)`, scissor off;
 * - uniform block `Frame` is filled and bound at binding 0 (`UboBindings.FRAME`);
 * - shadow maps on texture units 0 / 1; in [Pass.TRANSPARENT] also `opaqueTex` on unit 2 and `sceneDepth` on unit 3;
 * - depth test on (`LESS`); depth write on in [Pass.OPAQUE], off in [Pass.TRANSPARENT]; blending off; back-face culling.
 *
 * You may change any GL state; the engine resets what it needs after the hook. Use texture units ≥
 * `UboBindings.FIRST_SCENE_UNIT` for your own textures and uniform binding `UboBindings.SCENE` for your own block.
 * Alpha written by your shaders is coverage on a transparent library card: keep it 1 for drawn surfaces (with
 * blending, use `glBlendFuncSeparate(…, GL_ONE, GL_ONE_MINUS_SRC_ALPHA)` or `GL_ZERO, GL_ONE` for additive light).
 */
class PassContext(
    val pass: Pass,
    val time: Double,
    val dt: Double,
    val camera: CameraMatrices,
    val width: Int,
    val height: Int,
    /** Library card (premultiplied output, sky not drawn). */
    val transparentSurface: Boolean,
    /** RGBA8 path: shaders tone map themselves through `finish()`. */
    val ldr: Boolean,
    val samples: Int,
    val gl: SceneGl,
) {
    enum class Pass { OPAQUE, TRANSPARENT }
}

/** Engine services for scene hooks. Implemented by the render thread; only valid inside a hook. */
interface SceneGl {
    /**
     * The linked program for [spec] (cached per key), with `Frame` / `Obj` blocks and the engine samplers already
     * bound to their fixed bindings and units. Throws [ShaderFailure] when it does not compile; the engine then marks
     * this scene broken and the view falls back to the cover.
     */
    fun program(spec: ProgramSpec): Int

    /** `glUseProgram` plus the engine sampler units for this pass. */
    fun use(program: Int)

    /** Writes the `Obj` block for one draw (model matrix + material) and binds it at `UboBindings.OBJECT`. */
    fun setObject(model: FloatArray, material: Material, mesh: Mesh)

    /** Uploads [mesh] once (cached, re-uploaded after context loss) and draws it with `glDrawElements`. */
    fun draw(mesh: Mesh, instances: Int = 1)

    /** Full-screen triangle (vertex shader `Glsl.FULLSCREEN_VS`). */
    fun fullscreen()
}

class ShaderFailure(val key: String, val log: String) : RuntimeException("$key: $log")
