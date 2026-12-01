package io.github.lenticualrstone.civilight.scene3d.geometry

import io.github.lenticualrstone.civilight.scene3d.math.Vec3
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/**
 * Procedural geometry, ported 1:1 from `engine.js` (`roundedBox`, `lathe`, `catmullRom`, `loft`, `tube`,
 * `triangulate`, `extrude`, `heightfield`, `plane`, `icosphere`). Winding is fixed to CCW-outside.
 * Points are `DoubleArray`s (`[x, y]` for 2D, `[x, y, z]` for 3D). Checked against the web output by
 * `GeometryParityTest`.
 */
object Geometry {

    private fun axisCoords(h: Double, hi: Double, r: Double, seg: Int, inner: Int): DoubleArray {
        val arc = max(1, ceil(seg / 2.0).toInt())
        val out = ArrayList<Double>()
        if (r > 0) for (k in arc downTo 1) out.add(-(hi + r * tan((k.toDouble() / arc) * PI / 4)))
        val n = if (hi > 1e-6) inner else 0
        for (k in 0..n) out.add(if (n != 0) -hi + (2 * hi * k) / n else 0.0)
        if (r > 0) for (k in 1..arc) out.add(hi + r * tan((k.toDouble() / arc) * PI / 4))
        return out.toDoubleArray()
    }

    /** Box with rounded edges, centred at the origin. [segments] = segments per 90° edge. */
    fun roundedBox(
        width: Double = 1.0, height: Double = 1.0, depth: Double = 1.0, radius: Double = 0.1,
        segments: Int = 10, inner: Int = 4, color: VertexColor? = null,
    ): Mesh {
        val H = doubleArrayOf(width / 2, height / 2, depth / 2)
        val r = max(0.0, minOf(radius, H[0], H[1], H[2]))
        val Hi = DoubleArray(3) { H[it] - r }
        val coords = Array(3) { axisCoords(H[it], Hi[it], r, segments, inner) }
        val b = MeshBuilder()
        for (a in 0 until 3) for (s in intArrayOf(-1, 1)) {
            val bA = (a + 1) % 3; val cA = (a + 2) % 3
            val U = coords[bA]; val W = coords[cA]
            val base = b.count
            for (j in W.indices) for (i in U.indices) {
                val P = DoubleArray(3); P[a] = s * H[a]; P[bA] = U[i]; P[cA] = W[j]
                val C = DoubleArray(3) { k -> max(-Hi[k], min(Hi[k], P[k])) }
                val d = Vec3.sub(P, C); val l = Vec3.len(d)
                val N: DoubleArray; val pos: DoubleArray
                if (l < 1e-9 || r == 0.0) { N = DoubleArray(3); N[a] = s.toDouble(); pos = P }
                else { N = Vec3.scale(d, 1 / l); pos = Vec3.add(C, Vec3.scale(N, r)) }
                b.vert(pos, N, doubleArrayOf(i.toDouble() / (U.size - 1), j.toDouble() / (W.size - 1)))
            }
            val nu = U.size
            for (j in 0 until W.size - 1) for (i in 0 until nu - 1) {
                val q = base + j * nu + i
                b.quad(q, q + 1, q + 1 + nu, q + nu)
            }
        }
        return b.fixWinding().build(color)
    }

    /** Revolve a 2D profile `[[r, y], …]` (bottom → top) around Y. Repeat a point for a hard edge. */
    fun lathe(profile: List<DoubleArray>, segments: Int = 64, color: VertexColor? = null): Mesh {
        val n = profile.size
        val b = MeshBuilder()
        fun same(a: DoubleArray, c: DoubleArray) = abs(a[0] - c[0]) < 1e-9 && abs(a[1] - c[1]) < 1e-9
        val n2 = profile.mapIndexed { i, p ->
            val prev = if (i > 0 && !same(profile[i - 1], p)) profile[i - 1] else null
            val next = if (i < n - 1 && !same(profile[i + 1], p)) profile[i + 1] else null
            var t0 = 0.0; var t1 = 0.0
            val dupNext = i < n - 1 && same(profile[i + 1], p)
            val dupPrev = i > 0 && same(profile[i - 1], p)
            if (prev != null && !dupNext) {
                val d0 = p[0] - prev[0]; val d1 = p[1] - prev[1]; val l = hypot(d0, d1); t0 += d0 / l; t1 += d1 / l
            }
            if (next != null && !dupPrev) {
                val d0 = next[0] - p[0]; val d1 = next[1] - p[1]; val l = hypot(d0, d1); t0 += d0 / l; t1 += d1 / l
            }
            if (t0 == 0.0 && t1 == 0.0) { t0 = 0.0; t1 = 1.0 }
            val l = hypot(t0, t1)
            doubleArrayOf(t1 / l, -t0 / l)
        }
        for (j in 0..segments) {
            val a = (j.toDouble() / segments) * PI * 2; val ca = cos(a); val sa = sin(a)
            for (i in 0 until n) {
                val r = profile[i][0]; val y = profile[i][1]
                b.vert(
                    doubleArrayOf(r * ca, y, r * sa),
                    doubleArrayOf(n2[i][0] * ca, n2[i][1], n2[i][0] * sa),
                    doubleArrayOf(j.toDouble() / segments, i.toDouble() / (n - 1)),
                )
            }
        }
        for (j in 0 until segments) for (i in 0 until n - 1) {
            val q = j * n + i
            b.quad(q, q + 1, q + 1 + n, q + n)
        }
        return b.fixWinding().build(color)
    }

    /** Catmull-Rom samples of control points: `samples + 1` points (or `samples` when [closed]). */
    fun catmullRom(pts: List<DoubleArray>, samples: Int = 64, closed: Boolean = false): List<DoubleArray> {
        val n = pts.size
        fun get(i: Int) = if (closed) pts[((i % n) + n) % n] else pts[max(0, min(n - 1, i))]
        val segs = if (closed) n else n - 1
        val total = if (closed) samples else samples + 1
        val out = ArrayList<DoubleArray>(total)
        for (s in 0 until total) {
            val u = (s.toDouble() / samples) * segs
            val i = min(kotlin.math.floor(u).toInt(), segs - 1)
            val t = u - i
            val p0 = get(i - 1); val p1 = get(i); val p2 = get(i + 1); val p3 = get(i + 2)
            val t2 = t * t; val t3 = t2 * t
            out.add(
                DoubleArray(3) { k ->
                    0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
                        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)
                },
            )
        }
        return out
    }

    private fun rotateAround(v: DoubleArray, axis: DoubleArray, ang: Double): DoubleArray {
        val c = cos(ang); val s = sin(ang); val d = Vec3.dot(axis, v); val x = Vec3.cross(axis, v)
        return doubleArrayOf(
            v[0] * c + x[0] * s + axis[0] * d * (1 - c),
            v[1] * c + x[1] * s + axis[1] * d * (1 - c),
            v[2] * c + x[2] * s + axis[2] * d * (1 - c),
        )
    }

    /** Sweep a circle along a spline. [radius] maps u 0..1 → r. Parallel-transport frames. */
    fun loft(
        points: List<DoubleArray>,
        radius: (Double) -> Double = { 0.1 },
        radialSegments: Int = 20, segments: Int = 96, closed: Boolean = false, caps: Boolean = true,
        color: VertexColor? = null,
    ): Mesh {
        val path = catmullRom(points, segments, closed)
        val n = path.size
        val T = path.mapIndexed { i, _ ->
            val a = path[if (closed) (i + 1) % n else min(n - 1, i + 1)]
            val b = path[if (closed) (i - 1 + n) % n else max(0, i - 1)]
            Vec3.norm(Vec3.sub(a, b))
        }
        val a0 = if (abs(T[0][1]) < 0.9) doubleArrayOf(0.0, 1.0, 0.0) else doubleArrayOf(1.0, 0.0, 0.0)
        val Nn = ArrayList<DoubleArray>(n)
        Nn.add(Vec3.norm(Vec3.cross(T[0], Vec3.cross(a0, T[0]))))
        for (i in 1 until n) {
            val ax = Vec3.cross(T[i - 1], T[i]); val l = Vec3.len(ax)
            Nn.add(if (l > 1e-8) Vec3.norm(rotateAround(Nn[i - 1], Vec3.scale(ax, 1 / l), asin(min(1.0, l)))) else Nn[i - 1])
        }
        val arc = DoubleArray(n)
        for (i in 1 until n) arc[i] = arc[i - 1] + Vec3.len(Vec3.sub(path[i], path[i - 1]))
        val L = arc[n - 1].let { if (it == 0.0) 1.0 else it }
        fun uOf(i: Int) = arc[i] / L
        val b = MeshBuilder(); val R = radialSegments
        for (i in 0 until n) {
            val r = radius(uOf(i)); val Bn = Vec3.cross(T[i], Nn[i])
            val i0 = max(0, i - 1); val i1 = min(n - 1, i + 1)
            val drds = (radius(uOf(i1)) - radius(uOf(i0))) / max(1e-6, arc[i1] - arc[i0])
            for (j in 0..R) {
                val ang = (j.toDouble() / R) * PI * 2
                val dir = Vec3.add(Vec3.scale(Nn[i], cos(ang)), Vec3.scale(Bn, sin(ang)))
                b.vert(Vec3.add(path[i], Vec3.scale(dir, r)), Vec3.norm(Vec3.sub(dir, Vec3.scale(T[i], drds))), doubleArrayOf(j.toDouble() / R, uOf(i)))
            }
        }
        val rows = if (closed) n else n - 1
        for (i in 0 until rows) for (j in 0 until R) {
            val q = i * (R + 1) + j; val q2 = ((i + 1) % n) * (R + 1) + j
            b.quad(q, q + 1, q2 + 1, q2)
        }
        if (!closed && caps) for ((i, sgn) in listOf(0 to -1, (n - 1) to 1)) {
            val r = radius(uOf(i)); if (r < 1e-5) continue
            val nrm = Vec3.scale(T[i], sgn.toDouble())
            val c = b.vert(path[i], nrm, doubleArrayOf(0.5, 0.5))
            val Bn = Vec3.cross(T[i], Nn[i]); val first = b.count
            for (j in 0..R) {
                val ang = (j.toDouble() / R) * PI * 2
                b.vert(
                    Vec3.add(path[i], Vec3.scale(Vec3.add(Vec3.scale(Nn[i], cos(ang)), Vec3.scale(Bn, sin(ang))), r)),
                    nrm, doubleArrayOf(0.5 + 0.5 * cos(ang), 0.5 + 0.5 * sin(ang)),
                )
            }
            for (j in 0 until R) b.tri(c, first + j, first + j + 1)
        }
        return b.fixWinding().build(color)
    }

    /** Constant-radius loft. */
    fun tube(
        points: List<DoubleArray>, radius: Double = 0.05, radialSegments: Int = 20, segments: Int = 96,
        closed: Boolean = false, caps: Boolean = true, color: VertexColor? = null,
    ): Mesh = loft(points, { radius }, radialSegments, segments, closed, caps, color)

    /** Ear-clipping triangulation of a simple polygon `[[x, y], …]` (CCW). Returns index triples. */
    fun triangulate(pts: List<DoubleArray>): IntArray {
        val idx = ArrayList<Int>(pts.indices.toList())
        val tris = IntList()
        fun ar(a: DoubleArray, b: DoubleArray, c: DoubleArray) = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        fun inside(p: DoubleArray, a: DoubleArray, b: DoubleArray, c: DoubleArray) = ar(a, b, p) >= 0 && ar(b, c, p) >= 0 && ar(c, a, p) >= 0
        var guard = 0
        while (idx.size > 3 && guard++ < 100000) {
            var found = false
            for (i in idx.indices) {
                val i0 = idx[(i + idx.size - 1) % idx.size]; val i1 = idx[i]; val i2 = idx[(i + 1) % idx.size]
                val A = pts[i0]; val B = pts[i1]; val C = pts[i2]
                if (ar(A, B, C) <= 1e-12) continue
                var ok = true
                for (j in idx) {
                    if (j == i0 || j == i1 || j == i2) continue
                    if (inside(pts[j], A, B, C)) { ok = false; break }
                }
                if (ok) { tris.add(i0); tris.add(i1); tris.add(i2); idx.removeAt(i); found = true; break }
            }
            if (!found) { tris.add(idx[0]); tris.add(idx[1]); tris.add(idx[2]); idx.removeAt(1) }
        }
        if (idx.size == 3) idx.forEach { tris.add(it) }
        return tris.toIntArray()
    }

    private class Col(val i: Int, val nrm: DoubleArray)
    private class Layer(val inset: Double, val z: Double, val c: Double, val s: Double)

    /** Extrude a 2D shape along Z (centred) with a rounded bevel. Corners sharper than [sharpAngle]° keep hard normals. */
    fun extrude(
        shape: List<DoubleArray>, depth: Double = 0.3, bevel: Double = 0.04, bevelSegments: Int = 4,
        sharpAngle: Double = 40.0, color: VertexColor? = null,
    ): Mesh {
        val pts = shape.map { doubleArrayOf(it[0], it[1]) }.toMutableList()
        var area = 0.0
        for (i in pts.indices) { val a = pts[i]; val c = pts[(i + 1) % pts.size]; area += a[0] * c[1] - c[0] * a[1] }
        if (area < 0) pts.reverse()
        val n = pts.size; val hd = depth / 2; val bv = min(bevel, hd * 0.99); val bs = if (bv > 0) bevelSegments else 0
        val en = pts.mapIndexed { i, p ->
            val q = pts[(i + 1) % n]; val d0 = q[0] - p[0]; val d1 = q[1] - p[1]
            val l = hypot(d0, d1).let { if (it == 0.0) 1.0 else it }
            doubleArrayOf(d1 / l, -d0 / l)
        }
        val miter = pts.indices.map { i ->
            val a = en[(i - 1 + n) % n]; val c = en[i]
            val m0 = a[0] + c[0]; val m1 = a[1] + c[1]
            val l = hypot(m0, m1).let { if (it == 0.0) 1.0 else it }
            val mm0 = m0 / l; val mm1 = m1 / l
            val k = max(0.35, mm0 * c[0] + mm1 * c[1])
            doubleArrayOf(mm0 / k, mm1 / k)
        }
        val cols = ArrayList<Col>()
        for (i in 0 until n) {
            val a = en[(i - 1 + n) % n]; val c = en[i]
            val ang = acos(max(-1.0, min(1.0, a[0] * c[0] + a[1] * c[1]))) * 180 / PI
            if (ang > sharpAngle) { cols.add(Col(i, a)); cols.add(Col(i, c)) }
            else {
                val m0 = a[0] + c[0]; val m1 = a[1] + c[1]
                val l = hypot(m0, m1).let { if (it == 0.0) 1.0 else it }
                cols.add(Col(i, doubleArrayOf(m0 / l, m1 / l)))
            }
        }
        val layers = ArrayList<Layer>()
        for (k in bs downTo 0) {
            val a = if (bs != 0) (k.toDouble() / bs) * PI / 2 else 0.0
            layers.add(Layer(bv * (1 - cos(a)), hd - bv + bv * sin(a), cos(a), sin(a)))
        }
        for (k in 0..bs) {
            val a = if (bs != 0) (k.toDouble() / bs) * PI / 2 else 0.0
            layers.add(Layer(bv * (1 - cos(a)), -(hd - bv + bv * sin(a)), cos(a), -sin(a)))
        }
        val b = MeshBuilder(); val nc = cols.size
        layers.forEachIndexed { li, L ->
            for (cc in cols) {
                val p = pts[cc.i]; val m = miter[cc.i]
                b.vert(
                    doubleArrayOf(p[0] - m[0] * L.inset, p[1] - m[1] * L.inset, L.z),
                    Vec3.norm(doubleArrayOf(cc.nrm[0] * L.c, cc.nrm[1] * L.c, L.s)),
                    doubleArrayOf(cc.i.toDouble() / n, li.toDouble() / (layers.size - 1)),
                )
            }
        }
        for (l in 0 until layers.size - 1) for (j in 0 until nc) {
            val q = l * nc + j; val q1 = l * nc + ((j + 1) % nc)
            b.quad(q, q1, q1 + nc, q + nc)
        }
        val inner = pts.mapIndexed { i, p -> doubleArrayOf(p[0] - miter[i][0] * bv, p[1] - miter[i][1] * bv) }
        val tris = triangulate(inner)
        for ((z, nz) in listOf(hd to 1.0, -hd to -1.0)) {
            val base = b.count
            inner.forEach { p -> b.vert(doubleArrayOf(p[0], p[1], z), doubleArrayOf(0.0, 0.0, nz), doubleArrayOf(0.0, 0.0)) }
            var t = 0
            while (t < tris.size) { b.tri(base + tris[t], base + tris[t + 1], base + tris[t + 2]); t += 3 }
        }
        return b.fixWinding().build(color)
    }

    /** Grid in XZ, centred. [height] maps (x, z) → y. */
    fun heightfield(
        width: Double = 4.0, depth: Double = 4.0, nx: Int = 64, nz: Int = 64,
        height: (Double, Double) -> Double = { _, _ -> 0.0 }, color: VertexColor? = null,
    ): Mesh {
        val b = MeshBuilder(); val ex = width / nx; val ez = depth / nz
        for (j in 0..nz) for (i in 0..nx) {
            val x = -width / 2 + i * ex; val z = -depth / 2 + j * ez; val y = height(x, z)
            val dx = (height(x + ex, z) - height(x - ex, z)) / (2 * ex)
            val dz = (height(x, z + ez) - height(x, z - ez)) / (2 * ez)
            b.vert(doubleArrayOf(x, y, z), Vec3.norm(doubleArrayOf(-dx, 1.0, -dz)), doubleArrayOf(i.toDouble() / nx, j.toDouble() / nz))
        }
        for (j in 0 until nz) for (i in 0 until nx) {
            val q = j * (nx + 1) + i
            b.quad(q, q + 1, q + nx + 2, q + nx + 1)
        }
        return b.fixWinding().build(color)
    }

    fun plane(width: Double = 10.0, depth: Double = 10.0, color: VertexColor? = null): Mesh =
        heightfield(width = width, depth = depth, nx = 1, nz = 1, color = color)

    /** Icosphere. [displace] maps a unit vector → radial offset (in radius units). */
    fun icosphere(
        radius: Double = 1.0, detail: Int = 3, displace: ((DoubleArray) -> Double)? = null, flat: Boolean = false,
        color: VertexColor? = null,
    ): Mesh {
        val t = (1 + sqrt(5.0)) / 2
        val verts = arrayListOf(
            doubleArrayOf(-1.0, t, 0.0), doubleArrayOf(1.0, t, 0.0), doubleArrayOf(-1.0, -t, 0.0), doubleArrayOf(1.0, -t, 0.0),
            doubleArrayOf(0.0, -1.0, t), doubleArrayOf(0.0, 1.0, t), doubleArrayOf(0.0, -1.0, -t), doubleArrayOf(0.0, 1.0, -t),
            doubleArrayOf(t, 0.0, -1.0), doubleArrayOf(t, 0.0, 1.0), doubleArrayOf(-t, 0.0, -1.0), doubleArrayOf(-t, 0.0, 1.0),
        ).map { Vec3.norm(it) }.toMutableList()
        var faces: List<IntArray> = listOf(
            intArrayOf(0, 11, 5), intArrayOf(0, 5, 1), intArrayOf(0, 1, 7), intArrayOf(0, 7, 10), intArrayOf(0, 10, 11),
            intArrayOf(1, 5, 9), intArrayOf(5, 11, 4), intArrayOf(11, 10, 2), intArrayOf(10, 7, 6), intArrayOf(7, 1, 8),
            intArrayOf(3, 9, 4), intArrayOf(3, 4, 2), intArrayOf(3, 2, 6), intArrayOf(3, 6, 8), intArrayOf(3, 8, 9),
            intArrayOf(4, 9, 5), intArrayOf(2, 4, 11), intArrayOf(6, 2, 10), intArrayOf(8, 6, 7), intArrayOf(9, 8, 1),
        )
        repeat(detail) {
            val cache = HashMap<Long, Int>()
            val nf = ArrayList<IntArray>(faces.size * 4)
            fun mid(a: Int, b: Int): Int {
                val key = if (a < b) (a.toLong() shl 32) or b.toLong() else (b.toLong() shl 32) or a.toLong()
                return cache.getOrPut(key) {
                    verts.add(Vec3.norm(Vec3.scale(Vec3.add(verts[a], verts[b]), 0.5)))
                    verts.size - 1
                }
            }
            for (f in faces) {
                val a = f[0]; val b = f[1]; val c = f[2]
                val ab = mid(a, b); val bc = mid(b, c); val ca = mid(c, a)
                nf.add(intArrayOf(a, ab, ca)); nf.add(intArrayOf(b, bc, ab)); nf.add(intArrayOf(c, ca, bc)); nf.add(intArrayOf(ab, bc, ca))
            }
            faces = nf
        }
        val b = MeshBuilder()
        val pos = verts.map { v -> Vec3.scale(v, radius * (1 + (displace?.invoke(v) ?: 0.0))) }
        if (flat) {
            for (f in faces) {
                val nn = Vec3.norm(Vec3.cross(Vec3.sub(pos[f[1]], pos[f[0]]), Vec3.sub(pos[f[2]], pos[f[0]])))
                val q = b.count
                b.vert(pos[f[0]], nn); b.vert(pos[f[1]], nn); b.vert(pos[f[2]], nn); b.tri(q, q + 1, q + 2)
            }
            return b.fixWinding().build(color)
        }
        verts.forEachIndexed { i, v ->
            b.vert(pos[i], v, doubleArrayOf(0.5 + atan2(v[2], v[0]) / (2 * PI), 0.5 - asin(v[1]) / PI))
        }
        for (f in faces) b.tri(f[0], f[1], f[2])
        val m = b.build()
        if (displace != null) computeNormals(m)
        val mb = MeshBuilder()
        mb.loadFrom(m)
        return mb.fixWinding().build(color)
    }
}
