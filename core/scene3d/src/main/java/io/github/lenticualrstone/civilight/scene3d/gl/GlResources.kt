package io.github.lenticualrstone.civilight.scene3d.gl

import android.opengl.GLES30
import android.util.Log
import io.github.lenticualrstone.civilight.scene3d.geometry.Mesh
import io.github.lenticualrstone.civilight.scene3d.render.TextureSpec
import io.github.lenticualrstone.civilight.scene3d.render.UboBindings
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.scene.ShaderFailure
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.IntBuffer
import java.util.IdentityHashMap

internal const val TAG = "scene3d"

internal fun floatBuffer(n: Int): FloatBuffer = ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
internal fun intBuffer(n: Int): IntBuffer = ByteBuffer.allocateDirect(n * 4).order(ByteOrder.nativeOrder()).asIntBuffer()

internal fun gen(f: (Int, IntArray, Int) -> Unit): Int { val a = IntArray(1); f(1, a, 0); return a[0] }

/** Applies a [TextureSpec]'s filter and compare mode to the bound 2D texture. */
internal fun applySpec(spec: TextureSpec) {
    val filter = if (spec.linear) GLES30.GL_LINEAR else GLES30.GL_NEAREST
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MIN_FILTER, filter)
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_MAG_FILTER, filter)
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_S, GLES30.GL_CLAMP_TO_EDGE)
    GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_WRAP_T, GLES30.GL_CLAMP_TO_EDGE)
    if (spec.depth) {
        GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_COMPARE_MODE,
            if (spec.compare) GLES30.GL_COMPARE_REF_TO_TEXTURE else GLES30.GL_NONE)
        // GL default is LEQUAL; the web sampler compares with 'less'
        if (spec.compare) GLES30.glTexParameteri(GLES30.GL_TEXTURE_2D, GLES30.GL_TEXTURE_COMPARE_FUNC, GLES30.GL_LESS)
    }
}

/** A linked program and its uniform locations. */
internal class GlProgram(val id: Int, val key: String) {
    private val locs = HashMap<String, Int>()
    fun loc(name: String): Int = locs.getOrPut(name) { GLES30.glGetUniformLocation(id, name) }
}

/** Compiles [ProgramSpec]s (cached by key) and binds the engine's blocks and sampler units by name. */
internal class ProgramCache {
    private val map = HashMap<String, GlProgram>()
    private val failed = HashMap<String, String>()

    fun get(spec: ProgramSpec): GlProgram {
        map[spec.key]?.let { return it }
        failed[spec.key]?.let { throw ShaderFailure(spec.key, it) }
        try {
            return link(spec).also { map[spec.key] = it }
        } catch (e: ShaderFailure) {
            failed[spec.key] = e.log
            Log.w(TAG, "shader ${e.key} failed: ${e.log.lineSequence().take(4).joinToString(" | ")}")
            throw e
        }
    }

    private fun compile(type: Int, src: String, key: String): Int {
        val s = GLES30.glCreateShader(type)
        GLES30.glShaderSource(s, src); GLES30.glCompileShader(s)
        val ok = IntArray(1); GLES30.glGetShaderiv(s, GLES30.GL_COMPILE_STATUS, ok, 0)
        if (ok[0] == 0) {
            val log = GLES30.glGetShaderInfoLog(s); GLES30.glDeleteShader(s)
            throw ShaderFailure(key, (if (type == GLES30.GL_VERTEX_SHADER) "vert: " else "frag: ") + log)
        }
        return s
    }

    private fun link(spec: ProgramSpec): GlProgram {
        val vs = compile(GLES30.GL_VERTEX_SHADER, spec.vertex, spec.key)
        val fs = try { compile(GLES30.GL_FRAGMENT_SHADER, spec.fragment, spec.key) } catch (e: ShaderFailure) { GLES30.glDeleteShader(vs); throw e }
        val p = GLES30.glCreateProgram()
        GLES30.glAttachShader(p, vs); GLES30.glAttachShader(p, fs)
        GLES30.glLinkProgram(p)
        GLES30.glDeleteShader(vs); GLES30.glDeleteShader(fs)
        val ok = IntArray(1); GLES30.glGetProgramiv(p, GLES30.GL_LINK_STATUS, ok, 0)
        if (ok[0] == 0) { val log = GLES30.glGetProgramInfoLog(p); GLES30.glDeleteProgram(p); throw ShaderFailure(spec.key, "link: $log") }
        GLES30.glGetUniformBlockIndex(p, "Frame").let { if (it != GLES30.GL_INVALID_INDEX) GLES30.glUniformBlockBinding(p, it, UboBindings.FRAME) }
        GLES30.glGetUniformBlockIndex(p, "Obj").let { if (it != GLES30.GL_INVALID_INDEX) GLES30.glUniformBlockBinding(p, it, UboBindings.OBJECT) }
        GLES30.glGetUniformBlockIndex(p, "SceneU").let { if (it != GLES30.GL_INVALID_INDEX) GLES30.glUniformBlockBinding(p, it, UboBindings.SCENE) }
        val prog = GlProgram(p, spec.key)
        GLES30.glUseProgram(p)
        for ((name, unit) in ENGINE_UNITS) prog.loc(name).let { if (it >= 0) GLES30.glUniform1i(it, unit) }
        GLES30.glUseProgram(0)
        return prog
    }

    fun clear(deleteGl: Boolean) {
        if (deleteGl) map.values.forEach { GLES30.glDeleteProgram(it.id) }
        map.clear(); failed.clear()
    }

    companion object {
        val ENGINE_UNITS = listOf(
            "shadowMap" to UboBindings.UNIT_SHADOW_A, "shadowMapT" to UboBindings.UNIT_SHADOW_B,
            "opaqueTex" to UboBindings.UNIT_OPAQUE, "sceneDepth" to UboBindings.UNIT_DEPTH,
        )
    }
}

/** A mesh on the GPU: VAO (layout = `Mesh.STRIDE_BYTES`, locations 0..3) + uint32 index buffer. */
internal class GpuMesh(val vao: Int, val vbo: Int, val ibo: Int, var count: Int, var vertexFloats: Int, var revision: Int)

/**
 * Uploaded meshes, keyed by identity. A mesh is re-uploaded when its `revision` changes. Meshes are released when
 * no attached scene uses them any more ([releaseScene]).
 */
internal class MeshCache {
    private val map = IdentityHashMap<Mesh, GpuMesh>()
    private val users = IdentityHashMap<Mesh, MutableSet<Scene>>()

    fun get(mesh: Mesh, scene: Scene?): GpuMesh {
        if (scene != null) users.getOrPut(mesh) { java.util.Collections.newSetFromMap(IdentityHashMap()) }.add(scene)
        val g = map[mesh]
        if (g != null && g.revision == mesh.revision) return g
        val data = mesh.interleaved()
        val fb = floatBuffer(data.size).put(data).also { it.position(0) }
        val ib = intBuffer(mesh.indices.size).put(mesh.indices).also { it.position(0) }
        if (g != null) {
            GLES30.glBindVertexArray(g.vao)
            GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, g.vbo)
            if (data.size == g.vertexFloats) GLES30.glBufferSubData(GLES30.GL_ARRAY_BUFFER, 0, data.size * 4, fb)
            else GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, data.size * 4, fb, GLES30.GL_DYNAMIC_DRAW)
            GLES30.glBindBuffer(GLES30.GL_ELEMENT_ARRAY_BUFFER, g.ibo)
            GLES30.glBufferData(GLES30.GL_ELEMENT_ARRAY_BUFFER, mesh.indices.size * 4, ib, GLES30.GL_DYNAMIC_DRAW)
            GLES30.glBindVertexArray(0)
            g.count = mesh.indices.size; g.vertexFloats = data.size; g.revision = mesh.revision
            return g
        }
        val vao = gen(GLES30::glGenVertexArrays); val vbo = gen(GLES30::glGenBuffers); val ibo = gen(GLES30::glGenBuffers)
        GLES30.glBindVertexArray(vao)
        GLES30.glBindBuffer(GLES30.GL_ARRAY_BUFFER, vbo)
        GLES30.glBufferData(GLES30.GL_ARRAY_BUFFER, data.size * 4, fb, GLES30.GL_STATIC_DRAW)
        val st = Mesh.STRIDE_BYTES
        GLES30.glEnableVertexAttribArray(0); GLES30.glVertexAttribPointer(0, 3, GLES30.GL_FLOAT, false, st, 0)
        GLES30.glEnableVertexAttribArray(1); GLES30.glVertexAttribPointer(1, 3, GLES30.GL_FLOAT, false, st, 12)
        GLES30.glEnableVertexAttribArray(2); GLES30.glVertexAttribPointer(2, 2, GLES30.GL_FLOAT, false, st, 24)
        GLES30.glEnableVertexAttribArray(3); GLES30.glVertexAttribPointer(3, 3, GLES30.GL_FLOAT, false, st, 32)
        GLES30.glBindBuffer(GLES30.GL_ELEMENT_ARRAY_BUFFER, ibo)
        GLES30.glBufferData(GLES30.GL_ELEMENT_ARRAY_BUFFER, mesh.indices.size * 4, ib, GLES30.GL_STATIC_DRAW)
        GLES30.glBindVertexArray(0)
        return GpuMesh(vao, vbo, ibo, mesh.indices.size, data.size, mesh.revision).also { map[mesh] = it }
    }

    /** Frees meshes only [scene] used. Called when a scene leaves its last view. */
    fun releaseScene(scene: Scene) {
        val it = users.entries.iterator()
        while (it.hasNext()) {
            val (mesh, set) = it.next()
            if (set.remove(scene) && set.isEmpty()) {
                it.remove()
                map.remove(mesh)?.let { delete(it) }
            }
        }
    }

    private fun delete(g: GpuMesh) {
        GLES30.glDeleteVertexArrays(1, intArrayOf(g.vao), 0)
        GLES30.glDeleteBuffers(2, intArrayOf(g.vbo, g.ibo), 0)
    }

    fun clear(deleteGl: Boolean) {
        if (deleteGl) map.values.forEach(::delete)
        map.clear(); users.clear()
    }
}

/** Scene-owned float data textures ([io.github.lenticualrstone.civilight.scene3d.scene.SceneGl.dataTexture]). */
internal class DataTextures {
    private class Tex(val id: Int, val w: Int, val h: Int, val channels: Int) { val buf: FloatBuffer = floatBuffer(w * h * channels) }
    private val map = IdentityHashMap<Scene, HashMap<String, Tex>>()

    fun get(scene: Scene, key: String, w: Int, h: Int, channels: Int, data: FloatArray?): Int {
        val (internal, format) = when (channels) {
            1 -> GLES30.GL_R32F to GLES30.GL_RED
            2 -> GLES30.GL_RG32F to GLES30.GL_RG
            4 -> GLES30.GL_RGBA32F to GLES30.GL_RGBA
            else -> throw IllegalArgumentException("channels must be 1, 2 or 4")
        }
        val m = map.getOrPut(scene) { HashMap() }
        var t = m[key]
        if (t != null && (t.w != w || t.h != h || t.channels != channels)) { GLES30.glDeleteTextures(1, intArrayOf(t.id), 0); m.remove(key); t = null }
        val fresh = t == null
        // work on a scene unit: unit 0 holds shadow map A while a hook runs
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0 + UboBindings.FIRST_SCENE_UNIT)
        if (t == null) {
            val id = gen(GLES30::glGenTextures)
            GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, id)
            GLES30.glTexStorage2D(GLES30.GL_TEXTURE_2D, 1, internal, w, h)
            applySpec(io.github.lenticualrstone.civilight.scene3d.render.TextureTable.SCENE_DATA32F)
            t = Tex(id, w, h, channels).also { m[key] = it }
        }
        if (data != null || fresh) {
            val src = data ?: FloatArray(w * h * channels)
            require(src.size >= w * h * channels) { "data texture $key: ${src.size} < ${w * h * channels}" }
            GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, t.id)
            GLES30.glPixelStorei(GLES30.GL_UNPACK_ALIGNMENT, 4)
            GLES30.glTexSubImage2D(GLES30.GL_TEXTURE_2D, 0, 0, 0, w, h, format, GLES30.GL_FLOAT,
                t.buf.also { it.position(0); it.put(src, 0, w * h * channels); it.position(0) })
        }
        GLES30.glBindTexture(GLES30.GL_TEXTURE_2D, t.id)
        GLES30.glActiveTexture(GLES30.GL_TEXTURE0)
        return t.id
    }

    fun release(scene: Scene, deleteGl: Boolean) {
        val m = map.remove(scene) ?: return
        if (deleteGl) m.values.forEach { GLES30.glDeleteTextures(1, intArrayOf(it.id), 0) }
    }

    fun clear(deleteGl: Boolean) {
        if (deleteGl) map.values.flatMap { it.values }.forEach { GLES30.glDeleteTextures(1, intArrayOf(it.id), 0) }
        map.clear()
    }
}
