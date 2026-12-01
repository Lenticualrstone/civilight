package io.github.lenticualrstone.civilight.scene3d.gl

import android.opengl.GLES30
import io.github.lenticualrstone.civilight.scene3d.camera.CameraMatrices
import io.github.lenticualrstone.civilight.scene3d.geometry.Mesh
import io.github.lenticualrstone.civilight.scene3d.math.Vec3
import io.github.lenticualrstone.civilight.scene3d.render.FrameLayout
import io.github.lenticualrstone.civilight.scene3d.render.GlFeatures
import io.github.lenticualrstone.civilight.scene3d.render.ObjLayout
import io.github.lenticualrstone.civilight.scene3d.render.Packing
import io.github.lenticualrstone.civilight.scene3d.render.RenderBudget
import io.github.lenticualrstone.civilight.scene3d.render.RenderTier
import io.github.lenticualrstone.civilight.scene3d.render.SurfaceKind
import io.github.lenticualrstone.civilight.scene3d.render.UboBindings
import io.github.lenticualrstone.civilight.scene3d.scene.BackdropColors
import io.github.lenticualrstone.civilight.scene3d.scene.Item
import io.github.lenticualrstone.civilight.scene3d.scene.Material
import io.github.lenticualrstone.civilight.scene3d.scene.PassContext
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.scene.SceneGl
import io.github.lenticualrstone.civilight.scene3d.shader.EngineShaders
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec
import java.util.EnumMap
import java.util.IdentityHashMap

/** What the renderer needs from a view for one frame. */
internal class FrameJob(
    val scene: Scene,
    val matrices: (aspect: Double) -> CameraMatrices,
    val kind: SurfaceKind,
    val transparent: Boolean,
    val width: Int,
    val height: Int,
    val samples: Int,
    val exposure: Float,
    val bloom: Float,
    val backdrop: BackdropColors?,
)

/**
 * The passes of one view (plan 7 "패스"), GL thread only. The caller has made the view's window surface current;
 * the result is drawn into framebuffer 0 and the caller swaps.
 *
 * 1. shadow maps A (opaque casters) / B (transmissive casters), polygon offset (2, 2), cull off;
 * 2. opaque pass into the MSAA FBO: sky (not on cards), opaque items, inner faces, `onOpaque`;
 * 3. resolve colour + depth (only when a transparent pass follows); cards then fill the sky under the copy;
 * 4. transparent pass: transmissive items back to front, `onTransparent`, haze;
 * 5. resolve → bloom chain (HDR) → composite (tone map, sRGB, dither; premultiplied alpha on cards).
 */
internal class Renderer(val features: GlFeatures, private var tier: RenderTier) {
    private val programs = ProgramCache()
    val meshes = MeshCache()
    private val targets = EnumMap<SurfaceKind, FrameTargets>(SurfaceKind::class.java)
    private val shadows = EnumMap<SurfaceKind, ShadowMaps>(SurfaceKind::class.java)
    private val objStride = ObjLayout.stride(features.uboOffsetAlignment)
    private var frameUbo = 0
    private var objUbo = 0; private var objCap = 0
    private var hookUbo = 0
    private var emptyVao = 0
    private val frameData = FloatArray(FrameLayout.FLOATS)
    private val frameBuf = floatBuffer(FrameLayout.FLOATS)
    private var objData = FloatArray(0)
    private var objBuf = floatBuffer(1)
    private val hookData = FloatArray(ObjLayout.FLOATS)
    private val hookBuf = floatBuffer(ObjLayout.FLOATS)
    private var frameId = 0L
    private val updatedAt = IdentityHashMap<Scene, Long>()

    /** Bloom defaults (web `createEngine` opts). */
    var bloomStrength = 0.06f
    var bloomThreshold = 1.2f
    var bloomKnee = 0.7f
    var bloomRadius = 1f

    /** Compiles the engine programs and creates the shared buffers. Returns false (= no 3D) on any failure. */
    fun init(): Boolean {
        frameUbo = gen(GLES30::glGenBuffers)
        GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, frameUbo)
        GLES30.glBufferData(GLES30.GL_UNIFORM_BUFFER, FrameLayout.BYTES, null, GLES30.GL_DYNAMIC_DRAW)
        hookUbo = gen(GLES30::glGenBuffers)
        GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, hookUbo)
        GLES30.glBufferData(GLES30.GL_UNIFORM_BUFFER, ObjLayout.BYTES, null, GLES30.GL_DYNAMIC_DRAW)
        GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, 0)
        emptyVao = gen(GLES30::glGenVertexArrays)
        return try {
            EngineShaders.all.forEach { programs.get(it) }
            GLES30.glGetError() == GLES30.GL_NO_ERROR
        } catch (e: RuntimeException) {
            false
        }
    }

    val hdr: Boolean get() = tier.hdr

    /** Highest MSAA that produced a complete FBO (starts at the probe's value, only goes down). */
    val maxMsaa: Int get() = tier.maxMsaa

    /** Frees size-dependent targets (memory trim). They are rebuilt on the next frame. */
    fun dropTargets(kinds: Collection<SurfaceKind> = SurfaceKind.entries) {
        for (k in kinds) { targets.remove(k)?.delete(); shadows.remove(k)?.delete() }
    }

    private val dataTextures = DataTextures()

    fun releaseScene(scene: Scene) { meshes.releaseScene(scene); dataTextures.release(scene, true); updatedAt.remove(scene) }

    /** Forget every GL name without deleting (context lost) or delete them (shutdown). */
    fun clear(deleteGl: Boolean) {
        if (deleteGl) {
            dropTargets()
            GLES30.glDeleteBuffers(3, intArrayOf(frameUbo, objUbo, hookUbo), 0)
            GLES30.glDeleteVertexArrays(1, intArrayOf(emptyVao), 0)
        } else { targets.clear(); shadows.clear() }
        programs.clear(deleteGl); meshes.clear(deleteGl); dataTextures.clear(deleteGl); updatedAt.clear()
        objCap = 0
    }

    fun beginFrame() { frameId++ }

    // ── targets with tier step-down ──
    private fun ensureTargets(kind: SurfaceKind, w: Int, h: Int, wanted: Int): FrameTargets? {
        val samples = minOf(wanted, tier.maxMsaa)
        val cur = targets[kind]
        if (cur != null && cur.w >= w && cur.h >= h && cur.samples == samples && cur.hdr == tier.hdr) return cur
        cur?.delete(); targets.remove(kind)
        val sw = RenderBudget.scratchSize(cur?.w ?: 0, w).coerceAtMost(features.maxTextureSize)
        val sh = RenderBudget.scratchSize(cur?.h ?: 0, h).coerceAtMost(features.maxTextureSize)
        val ladder = listOf(samples, 2, 0).filter { it <= samples }.distinct()
        for (hdr in listOf(tier.hdr, false).distinct()) {
            for (s in ladder) {
                val t = FrameTargets.create(sw, sh, s, hdr, 6)
                if (t != null) {
                    if (hdr != tier.hdr) tier = tier.copy(hdr = false, reason = "RGBA16F FBO incomplete")
                    if (s < samples) tier = tier.copy(maxMsaa = s)
                    targets[kind] = t
                    return t
                }
            }
        }
        return null
    }

    private fun shadowMaps(kind: SurfaceKind): ShadowMaps? {
        shadows[kind]?.let { return it }
        val m = ShadowMaps(minOf(RenderBudget.shadowSize(kind), features.maxTextureSize))
        if (!m.ok) { m.delete(); return null }
        shadows[kind] = m
        return m
    }

    // ── one view ──
    /** Renders [job]. Throws [io.github.lenticualrstone.civilight.scene3d.scene.ShaderFailure] or returns false on failure. */
    fun render(job: FrameJob, time: Double, dt: Double): Boolean {
        val w = job.width; val h = job.height
        viewW = w; viewH = h
        val tg = ensureTargets(job.kind, w, h, job.samples) ?: return false
        val backdropOnly = job.kind == SurfaceKind.BACKDROP
        val sm = if (backdropOnly) null else (shadowMaps(job.kind) ?: return false)
        val shadowSize = sm?.size ?: RenderBudget.shadowSize(SurfaceKind.CARD)
        val scene = job.scene
        if (updatedAt[scene] != frameId) { updatedAt[scene] = frameId; scene.update?.invoke(time, dt) }
        val ldr = !tg.hdr
        val cam = job.matrices(w.toDouble() / h)

        val items = if (backdropOnly) emptyList() else scene.items.filter { it.visible }
        val worlds = IdentityHashMap<Item, FloatArray>(items.size)
        for (it in items) worlds[it] = it.world()
        val sun = Vec3.norm(scene.env.sunDir)
        val light = Packing.fitLightFrustum(sun, Packing.casters(scene, worlds).let { c -> if (backdropOnly) emptyList() else c })
        val anyHaze = Packing.packFrame(
            frameData, scene, cam, light, time, w, h, tg.w, tg.h, shadowSize,
            transparentSurface = job.transparent, ldr = ldr, backdrop = job.backdrop,
        ) && !backdropOnly
        frameBuf.position(0); frameBuf.put(frameData).position(0)
        GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, frameUbo)
        GLES30.glBufferSubData(GLES30.GL_UNIFORM_BUFFER, 0, FrameLayout.BYTES, frameBuf)
        GLES30.glBindBufferBase(GLES30.GL_UNIFORM_BUFFER, UboBindings.FRAME, frameUbo)

        // objects (one UBO, one std140 block per item at an aligned stride)
        val index = IdentityHashMap<Item, Int>(items.size)
        if (items.isNotEmpty()) {
            val sf = objStride / 4
            if (items.size > objCap) {
                objCap = maxOf(items.size, objCap * 2, 8)
                if (objUbo == 0) objUbo = gen(GLES30::glGenBuffers)
                GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, objUbo)
                GLES30.glBufferData(GLES30.GL_UNIFORM_BUFFER, objCap * objStride, null, GLES30.GL_DYNAMIC_DRAW)
                objData = FloatArray(objCap * sf); objBuf = floatBuffer(objCap * sf)
            }
            items.forEachIndexed { i, it ->
                index[it] = i
                Packing.packMaterial(objData, i * sf, worlds[it]!!, it.material, it.mesh.bounds)
            }
            objBuf.position(0); objBuf.put(objData, 0, items.size * sf).position(0)
            GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, objUbo)
            GLES30.glBufferSubData(GLES30.GL_UNIFORM_BUFFER, 0, items.size * objStride, objBuf)
        }
        fun draw(it: Item) {
            GLES30.glBindBufferRange(GLES30.GL_UNIFORM_BUFFER, UboBindings.OBJECT, objUbo, index[it]!! * objStride, ObjLayout.BYTES)
            drawMesh(it.mesh, scene, 1)
        }

        // 1. shadow maps
        GLES30.glDisable(GLES30.GL_SCISSOR_TEST); GLES30.glDisable(GLES30.GL_BLEND)
        GLES30.glEnable(GLES30.GL_DEPTH_TEST); GLES30.glDepthFunc(GLES30.GL_LESS); GLES30.glDepthMask(true)
        GLES30.glColorMask(true, true, true, true)
        if (sm != null) for ((map, wantT) in listOf(sm.a to false, sm.b to true)) {
            GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, map.fbo)
            GLES30.glViewport(0, 0, sm.size, sm.size)
            GLES30.glClearDepthf(1f); GLES30.glClear(GLES30.GL_DEPTH_BUFFER_BIT)
            if (!scene.shadow.enabled) continue
            use(EngineShaders.SHADOW)
            GLES30.glDisable(GLES30.GL_CULL_FACE)
            GLES30.glEnable(GLES30.GL_POLYGON_OFFSET_FILL); GLES30.glPolygonOffset(2f, 2f)
            for (it in items) if (it.material.castShadow && it.material.transmissive == wantT) draw(it)
            GLES30.glDisable(GLES30.GL_POLYGON_OFFSET_FILL)
        }

        // 2. opaque pass
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, tg.msFbo)
        GLES30.glViewport(0, 0, w, h)
        GLES30.glClearColor(0f, 0f, 0f, if (job.transparent) 0f else 1f)
        GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT or GLES30.GL_DEPTH_BUFFER_BIT)
        bindEngineTextures(sm, null)
        if (!job.transparent) {
            GLES30.glDisable(GLES30.GL_DEPTH_TEST)
            val sky = use(EngineShaders.SKY)
            GLES30.glUniform1f(sky.loc("uFill"), 0f)
            fullscreen()
            GLES30.glEnable(GLES30.GL_DEPTH_TEST)
        }
        for (it in items) {
            val m = it.material
            if (m.transmissive) {
                if (m.innerFaces && !m.doubleSided) { use(EngineShaders.BACK); cull(GLES30.GL_FRONT); draw(it) }
                continue
            }
            use(EngineShaders.OPAQUE); cull(if (m.doubleSided) 0 else GLES30.GL_BACK); draw(it)
        }
        val gl = HookGl(scene, sm, tg)
        scene.onOpaque?.let { hook ->
            cull(GLES30.GL_BACK); GLES30.glUseProgram(0)
            hook(PassContext(PassContext.Pass.OPAQUE, time, dt, cam, w, h, job.transparent, ldr, tg.samples, gl))
            restore(tg, sm, null, depthWrite = true)
        }

        // 3 + 4. transparent pass
        val trans = items.filter { it.material.transmissive }
        if (trans.isNotEmpty() || scene.onTransparent != null || anyHaze) {
            blit(tg.msFbo, tg.resolve.fbo, w, h, GLES30.GL_COLOR_BUFFER_BIT or GLES30.GL_DEPTH_BUFFER_BIT)
            if (job.transparent) {
                // refraction must see the sky: fill it under the copy ("destination-over")
                GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, tg.resolve.fbo)
                GLES30.glViewport(0, 0, w, h)
                GLES30.glDisable(GLES30.GL_DEPTH_TEST); GLES30.glDepthMask(false)
                GLES30.glEnable(GLES30.GL_BLEND); GLES30.glBlendFunc(GLES30.GL_ONE_MINUS_DST_ALPHA, GLES30.GL_ONE)
                val sky = use(EngineShaders.SKY)
                GLES30.glUniform1f(sky.loc("uFill"), 1f)
                fullscreen()
                GLES30.glDisable(GLES30.GL_BLEND)
            }
            restore(tg, sm, tg, depthWrite = false)
            val eye = cam.eye
            val sorted = trans.sortedByDescending { val m = worlds[it]!!; Vec3.len(Vec3.sub(doubleArrayOf(m[12].toDouble(), m[13].toDouble(), m[14].toDouble()), eye)) }
            for (it in sorted) { use(EngineShaders.TRANS); cull(if (it.material.doubleSided) 0 else GLES30.GL_BACK); draw(it) }
            scene.onTransparent?.let { hook ->
                cull(GLES30.GL_BACK); GLES30.glUseProgram(0)
                hook(PassContext(PassContext.Pass.TRANSPARENT, time, dt, cam, w, h, job.transparent, ldr, tg.samples, gl))
                restore(tg, sm, tg, depthWrite = false)
            }
            if (anyHaze) {
                GLES30.glDisable(GLES30.GL_DEPTH_TEST); GLES30.glDisable(GLES30.GL_CULL_FACE)
                GLES30.glEnable(GLES30.GL_BLEND)
                GLES30.glBlendFuncSeparate(GLES30.GL_ONE, GLES30.GL_ONE, GLES30.GL_ZERO, GLES30.GL_ONE)
                use(EngineShaders.HAZE); fullscreen()
                GLES30.glDisable(GLES30.GL_BLEND); GLES30.glEnable(GLES30.GL_DEPTH_TEST)
            }
        }
        GLES30.glDepthMask(true)

        // 5. resolve, bloom, composite
        blit(tg.msFbo, tg.final.fbo, w, h, GLES30.GL_COLOR_BUFFER_BIT)
        GLES30.glDisable(GLES30.GL_DEPTH_TEST); GLES30.glDisable(GLES30.GL_CULL_FACE); GLES30.glDisable(GLES30.GL_BLEND)
        val levels = RenderBudget.bloomLevels(w, h).take(tg.bloom.size)
        val strength = bloomStrength * job.bloom
        val useBloom = tg.hdr && !backdropOnly && strength > 0f && levels.isNotEmpty()
        if (useBloom) {
            val down = use(EngineShaders.BLOOM_DOWN)
            for (i in levels.indices) {
                val (dw, dh) = levels[i]
                val src = if (i == 0) tg.final else tg.bloom[i - 1]
                val (sw, sh) = if (i == 0) w to h else levels[i - 1]
                GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, tg.bloom[i].fbo)
                GLES30.glViewport(0, 0, dw, dh)
                bloomUniforms(down, dw, dh, sw, sh, src, if (i == 0) 1f else 0f)
                fullscreen()
            }
            val up = use(EngineShaders.BLOOM_UP)
            GLES30.glEnable(GLES30.GL_BLEND)
            GLES30.glBlendFuncSeparate(GLES30.GL_ONE, GLES30.GL_ONE, GLES30.GL_ZERO, GLES30.GL_ONE)
            for (i in levels.size - 2 downTo 0) {
                val (dw, dh) = levels[i]
                GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, tg.bloom[i].fbo)
                GLES30.glViewport(0, 0, dw, dh)
                bloomUniforms(up, dw, dh, levels[i + 1].first, levels[i + 1].second, tg.bloom[i + 1], 0f)
                fullscreen()
            }
            GLES30.glDisable(GLES30.GL_BLEND)
        }
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
        GLES30.glViewport(0, 0, w, h)
        GLES30.glClearColor(0f, 0f, 0f, 0f); GLES30.glClear(GLES30.GL_COLOR_BUFFER_BIT)
        val comp = use(EngineShaders.COMPOSITE)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0); GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tg.final.tex)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE1)
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, if (useBloom) tg.bloom[0].tex else tg.final.tex)
        GLES30.glUniform1i(comp.loc("hdr"), 0); GLES30.glUniform1i(comp.loc("blm"), 1)
        GLES30.glUniform4f(comp.loc("uInfo"), if (useBloom) strength / levels.size else 0f, 0f,
            if (job.transparent) 1f else 0f, if (tg.hdr) 0f else 1f)
        val l0 = levels.firstOrNull() ?: (1 to 1)
        val b0 = tg.bloom.firstOrNull()
        GLES30.glUniform2f(comp.loc("uBloomMap"), if (b0 != null) l0.first.toFloat() / b0.w else 1f, if (b0 != null) l0.second.toFloat() / b0.h else 1f)
        GLES30.glUniform2f(comp.loc("uSize"), w.toFloat(), h.toFloat())
        GLES30.glUniform1f(comp.loc("uExposure"), job.exposure)
        fullscreen()
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        val ok = GLES30.glGetError() == GLES30.GL_NO_ERROR
        // the backdrop redraws only on size / colour change: do not keep a third full-screen target set around
        if (backdropOnly) dropTargets(listOf(SurfaceKind.BACKDROP))
        return ok
    }

    private fun bloomUniforms(p: GlProgram, dw: Int, dh: Int, sw: Int, sh: Int, src: TexTarget, prefilter: Float) {
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0); GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, src.tex)
        GLES30.glUniform1i(p.loc("src"), 0)
        GLES30.glUniform4f(p.loc("uMap"), 1f / dw, 1f / dh, sw.toFloat() / src.w, sh.toFloat() / src.h)
        GLES30.glUniform4f(p.loc("uA"), 1f / src.w, 1f / src.h, prefilter, bloomRadius)
        GLES30.glUniform2f(p.loc("uThr"), bloomThreshold, bloomKnee)
    }

    private fun blit(from: Int, to: Int, w: Int, h: Int, mask: Int) {
        GLES30.glBindFramebuffer(GLES30.GL_READ_FRAMEBUFFER, from)
        GLES30.glBindFramebuffer(GLES30.GL_DRAW_FRAMEBUFFER, to)
        GLES30.glBlitFramebuffer(0, 0, w, h, 0, 0, w, h, mask, GLES30.GL_NEAREST)
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, 0)
    }

    private fun cull(face: Int) {
        if (face == 0) GLES30.glDisable(GLES30.GL_CULL_FACE)
        else { GLES30.glEnable(GLES30.GL_CULL_FACE); GLES30.glCullFace(face) }
    }

    private fun use(spec: ProgramSpec): GlProgram = programs.get(spec).also { GLES30.glUseProgram(it.id) }

    private fun bindEngineTextures(sm: ShadowMaps?, tg: FrameTargets?) {
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0 + UboBindings.UNIT_SHADOW_A); GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, sm?.a?.tex ?: 0)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0 + UboBindings.UNIT_SHADOW_B); GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, sm?.b?.tex ?: 0)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0 + UboBindings.UNIT_OPAQUE); GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tg?.resolve?.tex ?: 0)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0 + UboBindings.UNIT_DEPTH); GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, tg?.depthTex ?: 0)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
    }

    /** Engine state for a pass, re-established after a scene hook. [resolved] binds opaqueTex / sceneDepth. */
    private fun restore(tg: FrameTargets, sm: ShadowMaps?, resolved: FrameTargets?, depthWrite: Boolean) {
        GLES30.glBindFramebuffer(GLES30.GL_FRAMEBUFFER, tg.msFbo)
        GLES30.glDisable(GLES30.GL_SCISSOR_TEST); GLES30.glDisable(GLES30.GL_BLEND)
        GLES30.glEnable(GLES30.GL_DEPTH_TEST); GLES30.glDepthFunc(GLES30.GL_LESS); GLES30.glDepthMask(depthWrite)
        GLES30.glColorMask(true, true, true, true)
        cull(GLES30.GL_BACK)
        GLES30.glBindBufferBase(GLES30.GL_UNIFORM_BUFFER, UboBindings.FRAME, frameUbo)
        GLES30.glBindVertexArray(0)
        bindEngineTextures(sm, resolved)
        GLES30.glViewport(0, 0, viewW, viewH)
    }

    private var viewW = 1; private var viewH = 1

    private fun fullscreen() {
        GLES30.glBindVertexArray(emptyVao)
        GLES30.glDrawArrays(GLES30.GL_TRIANGLES, 0, 3)
        GLES30.glBindVertexArray(0)
    }

    private fun drawMesh(mesh: Mesh, scene: Scene, instances: Int) {
        val g = meshes.get(mesh, scene)
        GLES30.glBindVertexArray(g.vao)
        if (instances <= 1) GLES30.glDrawElements(GLES30.GL_TRIANGLES, g.count, GLES30.GL_UNSIGNED_INT, 0)
        else GLES30.glDrawElementsInstanced(GLES30.GL_TRIANGLES, g.count, GLES30.GL_UNSIGNED_INT, 0, instances)
        GLES30.glBindVertexArray(0)
    }

    /** [SceneGl] for hooks of one view. */
    private inner class HookGl(val scene: Scene, val sm: ShadowMaps?, val tg: FrameTargets) : SceneGl {
        override fun program(spec: ProgramSpec): Int = programs.get(spec).id
        override fun use(program: Int) { GLES30.glUseProgram(program) }
        override fun setObject(model: FloatArray, material: Material, mesh: Mesh) {
            Packing.packMaterial(hookData, 0, model, material, mesh.bounds)
            hookBuf.position(0); hookBuf.put(hookData).position(0)
            GLES30.glBindBuffer(GLES30.GL_UNIFORM_BUFFER, hookUbo)
            GLES30.glBufferSubData(GLES30.GL_UNIFORM_BUFFER, 0, ObjLayout.BYTES, hookBuf)
            GLES30.glBindBufferRange(GLES30.GL_UNIFORM_BUFFER, UboBindings.OBJECT, hookUbo, 0, ObjLayout.BYTES)
        }
        override fun draw(mesh: Mesh, instances: Int) = drawMesh(mesh, scene, instances)
        override fun fullscreen() = this@Renderer.fullscreen()
        override fun drawProcedural(mode: Int, count: Int, instances: Int) {
            GLES30.glBindVertexArray(emptyVao)
            GLES30.glDrawArraysInstanced(mode, 0, count, maxOf(1, instances))
            GLES30.glBindVertexArray(0)
        }
        override fun dataTexture(key: String, width: Int, height: Int, channels: Int, data: FloatArray?): Int =
            dataTextures.get(scene, key, width, height, channels, data)
        override fun bindTexture(program: Int, uniform: String, unit: Int, texture: Int) {
            require(unit >= UboBindings.FIRST_SCENE_UNIT) { "scene texture units start at ${UboBindings.FIRST_SCENE_UNIT}" }
            GLES30.glActiveTexture(GLES30.GL_TEXTURE0 + unit)
            GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, texture)
            GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
            val loc = GLES30.glGetUniformLocation(program, uniform)
            if (loc >= 0) { GLES30.glUseProgram(program); GLES30.glUniform1i(loc, unit) }
        }
    }
}
