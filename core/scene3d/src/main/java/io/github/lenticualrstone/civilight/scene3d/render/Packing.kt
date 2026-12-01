package io.github.lenticualrstone.civilight.scene3d.render

import io.github.lenticualrstone.civilight.scene3d.camera.CameraMatrices
import io.github.lenticualrstone.civilight.scene3d.geometry.Bounds
import io.github.lenticualrstone.civilight.scene3d.math.Mat4
import io.github.lenticualrstone.civilight.scene3d.math.Rgb
import io.github.lenticualrstone.civilight.scene3d.math.Vec3
import io.github.lenticualrstone.civilight.scene3d.scene.BackdropColors
import io.github.lenticualrstone.civilight.scene3d.scene.Item
import io.github.lenticualrstone.civilight.scene3d.scene.Material
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import kotlin.math.max
import kotlin.math.min

/**
 * std140 layout of the `Frame` uniform block (binding [UboBindings.FRAME]). Same leading layout as the web
 * engine's `Frame` (offsets in floats), plus [MODE] at the end:
 * `mode = (transparentSurface, ldr, 0, 0)`.
 */
object FrameLayout {
    const val VIEW_PROJ = 0; const val VIEW = 16; const val PROJ = 32; const val INV_VIEW_PROJ = 48; const val LIGHT_VIEW_PROJ = 64
    const val CAM_POS = 80; const val SUN_DIR = 84; const val SUN_COLOR = 88
    const val SKY_TOP = 92; const val SKY_HORIZON = 96; const val GROUND = 100
    const val AMBIENT = 104; const val SOFTBOX = 108; const val FOG = 112
    const val VIEWPORT = 116; const val SCRATCH = 120; const val SHADOW = 124; const val MISC = 128
    const val LIGHT_INFO = 132; const val LIGHTS = 136; const val LIGHT_FLOATS = 16
    const val MODE = LIGHTS + Scene.MAX_LIGHTS * LIGHT_FLOATS // 264
    const val FLOATS = MODE + 4 // 268
    const val BYTES = FLOATS * 4 // 1072
}

/** std140 layout of the `Obj` uniform block (binding [UboBindings.OBJECT]); web `Obj` + `extra2`. */
object ObjLayout {
    const val MODEL = 0; const val NORMAL_MAT = 16; const val BASE = 32; const val PBR = 36; const val EMISSIVE = 40
    const val TRANS = 44; const val ABSORB = 48; const val BAND0 = 52; const val BAND_P = 68; const val EXTRA = 72
    const val EXTRA2 = 76 // shadowCatcher, catcherStrength, 0, 0
    const val FLOATS = 80
    const val BYTES = FLOATS * 4 // 320

    /** Per-item stride in the object buffer, rounded up to `GL_UNIFORM_BUFFER_OFFSET_ALIGNMENT`. */
    fun stride(alignment: Int): Int {
        val a = max(alignment, 4)
        return ((BYTES + a - 1) / a) * a
    }
}

/** Uniform block bindings and fixed texture units. Scene code uses units from [FIRST_SCENE_UNIT]. */
object UboBindings {
    const val FRAME = 0
    const val OBJECT = 1
    const val SCENE = 2 // a scene's own block, which must be named `SceneU` (bound by name after link)

    const val UNIT_SHADOW_A = 0
    const val UNIT_SHADOW_B = 1
    const val UNIT_OPAQUE = 2
    const val UNIT_DEPTH = 3
    const val FIRST_SCENE_UNIT = 4
}

/** Orthographic light frustum fitted to shadow casters (port of the fit in `_renderViewport`). */
class LightFrustum(val viewProj: FloatArray, val radius: Double)

object Packing {
    fun fitLightFrustum(sun: DoubleArray, casters: List<Pair<FloatArray, Bounds>>): LightFrustum {
        val mn = doubleArrayOf(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY)
        val mx = doubleArrayOf(Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY, Double.NEGATIVE_INFINITY)
        for ((w, b) in casters) for (c in 0 until 8) {
            val p = Mat4.transformPoint(
                w,
                doubleArrayOf(
                    if (c and 1 != 0) b.max[0] else b.min[0],
                    if (c and 2 != 0) b.max[1] else b.min[1],
                    if (c and 4 != 0) b.max[2] else b.min[2],
                ),
            )
            for (k in 0 until 3) { mn[k] = min(mn[k], p[k]); mx[k] = max(mx[k], p[k]) }
        }
        if (mn[0] == Double.POSITIVE_INFINITY) { mn.fill(-1.0); mx.fill(1.0) }
        val ctr = Vec3.scale(Vec3.add(mn, mx), 0.5)
        val r = max(0.5, Vec3.len(Vec3.sub(mx, mn)) * 0.5)
        val up = if (kotlin.math.abs(sun[1]) > 0.99) doubleArrayOf(0.0, 0.0, 1.0) else doubleArrayOf(0.0, 1.0, 0.0)
        val lview = Mat4.lookAt(Vec3.add(ctr, Vec3.scale(sun, r * 2)), ctr, up)
        return LightFrustum(Mat4.multiply(Mat4.ortho(-r, r, -r, r, 0.01, r * 4), lview), r)
    }

    /** Casters of a scene: visible items with `castShadow` and the given transmissive flag. */
    fun casters(scene: Scene, worlds: Map<Item, FloatArray>): List<Pair<FloatArray, Bounds>> =
        scene.items.filter { it.visible && it.material.castShadow }.map { (worlds[it] ?: it.world()) to it.mesh.bounds }

    private fun put(f: FloatArray, o: Int, a: Double, b: Double, c: Double, d: Double) {
        f[o] = a.toFloat(); f[o + 1] = b.toFloat(); f[o + 2] = c.toFloat(); f[o + 3] = d.toFloat()
    }

    private fun put(f: FloatArray, o: Int, c: Rgb, w: Double) = put(f, o, c.r, c.g, c.b, w)

    /**
     * Fills the `Frame` block. [backdrop] (library cards) replaces sky, horizon, ground and the fog colour.
     * Returns whether any light has haze.
     */
    fun packFrame(
        f: FloatArray,
        scene: Scene,
        cam: CameraMatrices,
        light: LightFrustum,
        time: Double,
        width: Int, height: Int, scratchW: Int, scratchH: Int,
        shadowSize: Int,
        transparentSurface: Boolean,
        ldr: Boolean,
        backdrop: BackdropColors?,
    ): Boolean {
        val env = scene.env
        val sun = Vec3.norm(env.sunDir)
        f.fill(0f)
        System.arraycopy(cam.viewProj, 0, f, FrameLayout.VIEW_PROJ, 16)
        System.arraycopy(cam.view, 0, f, FrameLayout.VIEW, 16)
        System.arraycopy(cam.proj, 0, f, FrameLayout.PROJ, 16)
        System.arraycopy(cam.invViewProj, 0, f, FrameLayout.INV_VIEW_PROJ, 16)
        System.arraycopy(light.viewProj, 0, f, FrameLayout.LIGHT_VIEW_PROJ, 16)
        put(f, FrameLayout.CAM_POS, cam.eye[0], cam.eye[1], cam.eye[2], time)
        put(f, FrameLayout.SUN_DIR, sun[0], sun[1], sun[2], 0.0)
        val sc = env.sunColor.linear(); val si = env.sunIntensity
        put(f, FrameLayout.SUN_COLOR, sc * si, si)
        val top = (backdrop?.skyTop ?: env.skyTop).linear()
        val hor = (backdrop?.skyHorizon ?: env.skyHorizon).linear()
        val gnd = (backdrop?.ground ?: env.ground).linear()
        put(f, FrameLayout.SKY_TOP, top, 0.0); put(f, FrameLayout.SKY_HORIZON, hor, 0.0); put(f, FrameLayout.GROUND, gnd, 0.0)
        val ambC = env.ambientColor?.linear() ?: Rgb.BLACK
        val envI = if (env.ambientColor == null) env.ambient else (env.envIntensity ?: 1.0)
        put(f, FrameLayout.AMBIENT, ambC, envI)
        val sbd = env.softboxDir?.let { Vec3.norm(it) } ?: Vec3.norm(doubleArrayOf(sun[0] * 0.8, sun[1] + 0.5, sun[2] * 0.8))
        put(f, FrameLayout.SOFTBOX, sbd[0], sbd[1], sbd[2], env.softbox)
        val fogC = if (backdrop != null) hor else (env.fogColor ?: env.skyHorizon).linear()
        put(f, FrameLayout.FOG, fogC, env.fog)
        put(f, FrameLayout.VIEWPORT, width.toDouble(), height.toDouble(), 1.0 / width, 1.0 / height)
        put(f, FrameLayout.SCRATCH, scratchW.toDouble(), scratchH.toDouble(), 1.0 / scratchW, 1.0 / scratchH)
        val sh = scene.shadow
        put(f, FrameLayout.SHADOW, (2 * light.radius / shadowSize) * 1.5, 1.0 / shadowSize, sh.softness, if (sh.enabled) 1.0 else 0.0)
        put(f, FrameLayout.MISC, cam.near, cam.far, sh.bias, sh.transmissiveStrength)
        var nl = 0; var anyHaze = false
        for (l in scene.lights) {
            if (!l.visible || nl >= Scene.MAX_LIGHTS) continue
            val o = FrameLayout.LIGHTS + nl * FrameLayout.LIGHT_FLOATS
            val c = l.color.linear(); val i = l.intensity
            val e = l.end
            put(f, o, l.position[0], l.position[1], l.position[2], l.radius)
            if (e != null) put(f, o + 4, e[0], e[1], e[2], 1.0) else put(f, o + 4, l.position[0], l.position[1], l.position[2], 0.0)
            put(f, o + 8, c.r * i, c.g * i, c.b * i, l.size)
            put(f, o + 12, l.haze, l.hazeRadius ?: (l.radius * 0.5), 0.0, 0.0)
            if (l.haze > 0) anyHaze = true
            nl++
        }
        put(f, FrameLayout.LIGHT_INFO, nl.toDouble(), if (anyHaze) 1.0 else 0.0, 0.0, 0.0)
        put(f, FrameLayout.MODE, if (transparentSurface) 1.0 else 0.0, if (ldr) 1.0 else 0.0, 0.0, 0.0)
        return anyHaze
    }

    /** Fills one `Obj` block at float offset [o]. Port of `packMaterial`. */
    fun packMaterial(f: FloatArray, o: Int, model: FloatArray, m: Material, bounds: Bounds) {
        System.arraycopy(model, 0, f, o + ObjLayout.MODEL, 16)
        System.arraycopy(Mat4.transpose(Mat4.invert(model)), 0, f, o + ObjLayout.NORMAL_MAT, 16)
        put(f, o + ObjLayout.BASE, m.color.linear(), 1.0)
        put(f, o + ObjLayout.PBR, max(0.02, m.roughness), m.metal, m.clearcoat, max(0.02, m.clearcoatRoughness))
        val e = m.emissive.linear(); val es = m.emissiveStrength
        put(f, o + ObjLayout.EMISSIVE, e.r * es, e.g * es, e.b * es, m.scatter)
        put(f, o + ObjLayout.TRANS, m.transmission, max(1.0001, m.ior), m.thickness, m.refraction)
        put(f, o + ObjLayout.ABSORB, m.attenuationColor.linear(), m.attenuationDistance)
        for (k in 0 until 4) put(f, o + ObjLayout.BAND0 + k * 4, 0.0, 0.0, 0.0, 0.0)
        val bands = m.bands
        if (!bands.isNullOrEmpty()) {
            val n = min(4, bands.size)
            for (k in 0 until n) put(f, o + ObjLayout.BAND0 + k * 4, bands[k].color.linear(), bands[k].at ?: (k.toDouble() / n))
            val br = m.bandRange ?: doubleArrayOf(bounds.min[1], bounds.max[1])
            put(f, o + ObjLayout.BAND_P, n.toDouble(), m.bandSoftness, br[0], br[1])
        } else {
            put(f, o + ObjLayout.BAND_P, 0.0, 0.0, 0.0, 1.0)
        }
        put(f, o + ObjLayout.EXTRA, if (m.vertexColors) 1.0 else 0.0, m.dispersion, if (m.receiveShadow) 1.0 else 0.0, m.specular)
        put(f, o + ObjLayout.EXTRA2, if (m.shadowCatcher) 1.0 else 0.0, m.catcherStrength, 0.0, 0.0)
    }
}
