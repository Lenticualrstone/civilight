package io.github.lenticualrstone.civilight.scene3d.geometry

import io.github.lenticualrstone.civilight.scene3d.math.ColorValue
import io.github.lenticualrstone.civilight.scene3d.math.Mat4
import io.github.lenticualrstone.civilight.scene3d.math.Rgb
import io.github.lenticualrstone.civilight.scene3d.math.Vec3
import kotlin.math.sqrt

/** Axis-aligned bounds. */
class Bounds(val min: DoubleArray, val max: DoubleArray)

/**
 * CPU mesh, the engine's `Mesh = {positions, normals, uvs, colors, indices, bounds}`. Vertex layout on the GPU
 * is interleaved, stride 44 bytes: pos f32×3 @0, normal f32×3 @12, uv f32×2 @24, colour f32×3 @32
 * (attribute locations 0..3, see `Glsl.VERTEX_INPUTS`).
 *
 * The GPU cache keys on identity. To change a mesh already in a scene (CPU-animated geometry), change its arrays
 * on the render thread (inside `Scene.update`) and call [touch]; the engine re-uploads it before the next draw.
 */
class Mesh(
    var positions: FloatArray,
    var normals: FloatArray,
    var uvs: FloatArray,
    var colors: FloatArray,
    var indices: IntArray,
) {
    var bounds: Bounds = computeBounds(positions)

    /** Bumped by [touch]; the GPU cache re-uploads when it differs from the uploaded one. */
    @Volatile var revision: Int = 0
        private set

    /** Marks the arrays changed (recomputes [bounds] when [rebound]). */
    fun touch(rebound: Boolean = false) { if (rebound) bounds = computeBounds(positions); revision++ }

    val vertexCount: Int get() = positions.size / 3

    /** Interleaved vertex data (11 floats per vertex). */
    fun interleaved(): FloatArray {
        val n = vertexCount
        val v = FloatArray(n * 11)
        for (i in 0 until n) {
            System.arraycopy(positions, i * 3, v, i * 11, 3)
            System.arraycopy(normals, i * 3, v, i * 11 + 3, 3)
            System.arraycopy(uvs, i * 2, v, i * 11 + 6, 2)
            System.arraycopy(colors, i * 3, v, i * 11 + 8, 3)
        }
        return v
    }

    companion object {
        const val STRIDE_BYTES = 44
        const val FLOATS_PER_VERTEX = 11
    }
}

/** Per-vertex colour: a fixed value or `fn(position, normal)`. */
fun interface VertexColor {
    fun at(p: DoubleArray, n: DoubleArray): ColorValue
}

internal class DoubleList(cap: Int = 64) {
    var a = DoubleArray(cap)
    var size = 0
    fun add(v: Double) { if (size == a.size) a = a.copyOf(a.size * 2); a[size++] = v }
    operator fun get(i: Int) = a[i]
    operator fun set(i: Int, v: Double) { a[i] = v }
    fun toFloatArray() = FloatArray(size) { a[it].toFloat() }
    fun addAll(f: FloatArray) { for (x in f) add(x.toDouble()) }
}

internal class IntList(cap: Int = 64) {
    var a = IntArray(cap)
    var size = 0
    fun add(v: Int) { if (size == a.size) a = a.copyOf(a.size * 2); a[size++] = v }
    operator fun get(i: Int) = a[i]
    operator fun set(i: Int, v: Int) { a[i] = v }
    fun toIntArray() = a.copyOf(size)
}

/** Port of the engine's `MeshBuilder` (values kept as doubles until [build], like JS arrays). */
class MeshBuilder {
    internal val p = DoubleList(); internal val n = DoubleList(); internal val u = DoubleList(); internal val c = DoubleList()
    internal val i = IntList()
    val count: Int get() = p.size / 3

    fun vert(pos: DoubleArray, nrm: DoubleArray, uv: DoubleArray = ZERO2, col: DoubleArray = ONE3): Int {
        p.add(pos[0]); p.add(pos[1]); p.add(pos[2])
        n.add(nrm[0]); n.add(nrm[1]); n.add(nrm[2])
        u.add(uv[0]); u.add(uv[1])
        c.add(col[0]); c.add(col[1]); c.add(col[2])
        return count - 1
    }

    fun tri(a: Int, b: Int, cc: Int) { i.add(a); i.add(b); i.add(cc) }
    fun quad(a: Int, b: Int, cc: Int, d: Int) { i.add(a); i.add(b); i.add(cc); i.add(a); i.add(cc); i.add(d) }

    /** Flip every triangle whose geometric normal disagrees with its vertex normals (CCW outside). */
    fun fixWinding(): MeshBuilder {
        val P = p; val N = n; val I = i
        var t = 0
        while (t < I.size) {
            val a = I[t] * 3; val b = I[t + 1] * 3; val cc = I[t + 2] * 3
            val e1 = doubleArrayOf(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2])
            val e2 = doubleArrayOf(P[cc] - P[a], P[cc + 1] - P[a + 1], P[cc + 2] - P[a + 2])
            val g = Vec3.cross(e1, e2)
            val s = g[0] * (N[a] + N[b] + N[cc]) + g[1] * (N[a + 1] + N[b + 1] + N[cc + 1]) + g[2] * (N[a + 2] + N[b + 2] + N[cc + 2])
            if (s < 0) { val tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp }
            t += 3
        }
        return this
    }

    fun build(color: VertexColor? = null): Mesh {
        val m = Mesh(p.toFloatArray(), n.toFloatArray(), u.toFloatArray(), c.toFloatArray(), i.toIntArray())
        if (color != null) paintMesh(m, color)
        m.bounds = computeBounds(m.positions)
        return m
    }

    internal fun loadFrom(m: Mesh) {
        p.addAll(m.positions); n.addAll(m.normals); u.addAll(m.uvs); c.addAll(m.colors)
        for (x in m.indices) i.add(x)
    }

    private companion object {
        val ZERO2 = doubleArrayOf(0.0, 0.0)
        val ONE3 = doubleArrayOf(1.0, 1.0, 1.0)
    }
}

fun computeBounds(pos: FloatArray): Bounds {
    val min = doubleArrayOf(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY)
    val max = doubleArrayOf(Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY)
    var i = 0
    while (i < pos.size) {
        for (k in 0 until 3) {
            val v = pos[i + k].toDouble()
            if (v < min[k]) min[k] = v
            if (v > max[k]) max[k] = v
        }
        i += 3
    }
    return Bounds(min, max)
}

/** Vertex colours from [col] (linear result written into `colors`). */
fun paintMesh(mesh: Mesh, col: VertexColor): Mesh {
    val P = mesh.positions; val N = mesh.normals; val C = mesh.colors
    var i = 0
    while (i < P.size) {
        val c: Rgb = col.at(
            doubleArrayOf(P[i].toDouble(), P[i + 1].toDouble(), P[i + 2].toDouble()),
            doubleArrayOf(N[i].toDouble(), N[i + 1].toDouble(), N[i + 2].toDouble()),
        ).linear()
        C[i] = c.r.toFloat(); C[i + 1] = c.g.toFloat(); C[i + 2] = c.b.toFloat()
        i += 3
    }
    return mesh
}

/** Recompute smooth area-weighted normals. */
fun computeNormals(mesh: Mesh): Mesh {
    val P = mesh.positions; val I = mesh.indices
    val acc = DoubleArray(P.size)
    var t = 0
    while (t < I.size) {
        val a = I[t] * 3; val b = I[t + 1] * 3; val c = I[t + 2] * 3
        fun d(x: Int, y: Int) = P[x].toDouble() - P[y].toDouble()
        val g = Vec3.cross(
            doubleArrayOf(d(b, a), d(b + 1, a + 1), d(b + 2, a + 2)),
            doubleArrayOf(d(c, a), d(c + 1, a + 1), d(c + 2, a + 2)),
        )
        for (v in intArrayOf(a, b, c)) {
            // JS accumulates into a Float32Array: round after every add.
            acc[v] = (acc[v] + g[0]).toFloat().toDouble()
            acc[v + 1] = (acc[v + 1] + g[1]).toFloat().toDouble()
            acc[v + 2] = (acc[v + 2] + g[2]).toFloat().toDouble()
        }
        t += 3
    }
    val N = FloatArray(P.size)
    var i = 0
    while (i < N.size) {
        var l = sqrt(acc[i] * acc[i] + acc[i + 1] * acc[i + 1] + acc[i + 2] * acc[i + 2])
        if (l == 0.0) l = 1.0
        N[i] = (acc[i] / l).toFloat(); N[i + 1] = (acc[i + 1] / l).toFloat(); N[i + 2] = (acc[i + 2] / l).toFloat()
        i += 3
    }
    mesh.normals = N
    return mesh
}

fun transformMesh(mesh: Mesh, m: FloatArray): Mesh {
    val nm = Mat4.transpose(Mat4.invert(m))
    val P = mesh.positions.copyOf(); val N = mesh.normals.copyOf()
    var i = 0
    while (i < P.size) {
        val p = Mat4.transformPoint(m, doubleArrayOf(P[i].toDouble(), P[i + 1].toDouble(), P[i + 2].toDouble()))
        P[i] = p[0].toFloat(); P[i + 1] = p[1].toFloat(); P[i + 2] = p[2].toFloat()
        val x = N[i].toDouble(); val y = N[i + 1].toDouble(); val z = N[i + 2].toDouble()
        val n = Vec3.norm(
            doubleArrayOf(nm[0] * x + nm[4] * y + nm[8] * z, nm[1] * x + nm[5] * y + nm[9] * z, nm[2] * x + nm[6] * y + nm[10] * z),
        )
        N[i] = n[0].toFloat(); N[i + 1] = n[1].toFloat(); N[i + 2] = n[2].toFloat()
        i += 3
    }
    return Mesh(P, N, mesh.uvs.copyOf(), mesh.colors.copyOf(), mesh.indices.copyOf())
}

fun mergeMeshes(list: List<Mesh>): Mesh {
    val b = MeshBuilder()
    for (m in list) {
        val base = b.count
        b.p.addAll(m.positions); b.n.addAll(m.normals); b.u.addAll(m.uvs); b.c.addAll(m.colors)
        for (x in m.indices) b.i.add(x + base)
    }
    return b.build()
}
