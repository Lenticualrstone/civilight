package io.github.lenticualrstone.civilight.scene3d.scene

import io.github.lenticualrstone.civilight.scene3d.geometry.Mesh
import io.github.lenticualrstone.civilight.scene3d.math.ColorValue
import io.github.lenticualrstone.civilight.scene3d.math.Mat4
import io.github.lenticualrstone.civilight.scene3d.math.hex
import io.github.lenticualrstone.civilight.scene3d.math.lin

/** One colour band of a banded material (`bands` in `engine.js`). */
data class Band(val color: ColorValue, val at: Double? = null)

/**
 * Material, the web engine's plain object with `MATERIAL_DEFAULTS`. Mutable: change fields inside
 * `Scene.update` freely, elsewhere call [Scene.changed] afterwards.
 *
 * [shadowCatcher] is new in the native engine: on a transparent (library card) surface this item draws nothing
 * but its received sun shadow (black × [catcherStrength]); on an opaque surface it draws as a normal material.
 * Every scene's own floor plane sets it (see PORTING.md).
 */
class Material(
    var color: ColorValue = hex("#CCCCCC"),
    var roughness: Double = 0.5,
    var metal: Double = 0.0,
    var clearcoat: Double = 0.0,
    var clearcoatRoughness: Double = 0.06,
    var specular: Double = 1.0,
    var emissive: ColorValue = lin(0.0, 0.0, 0.0),
    var emissiveStrength: Double = 1.0,
    var transmission: Double = 0.0,
    var ior: Double = 1.45,
    var thickness: Double = 1.0,
    var refraction: Double = 1.0,
    var attenuationColor: ColorValue = lin(1.0, 1.0, 1.0),
    var attenuationDistance: Double = 1.0,
    var scatter: Double = 0.5,
    var dispersion: Double = 0.0,
    var bands: List<Band>? = null,
    var bandSoftness: Double = 0.05,
    var bandRange: DoubleArray? = null,
    var innerFaces: Boolean = false,
    var vertexColors: Boolean = true,
    var castShadow: Boolean = true,
    var receiveShadow: Boolean = true,
    var doubleSided: Boolean = false,
    var shadowCatcher: Boolean = false,
    var catcherStrength: Double = 0.85,
) {
    val transmissive: Boolean get() = transmission > 0
}

/** A mesh placed in a scene (`Item` in `engine.js`). */
class Item internal constructor(
    val scene: Scene,
    val mesh: Mesh,
    val material: Material,
    var position: DoubleArray = doubleArrayOf(0.0, 0.0, 0.0),
    var rotation: DoubleArray = doubleArrayOf(0.0, 0.0, 0.0),
    var scale: DoubleArray = doubleArrayOf(1.0, 1.0, 1.0),
    var matrix: FloatArray? = null,
    var visible: Boolean = true,
) {
    fun world(): FloatArray = matrix ?: Mat4.trs(position, rotation, scale)

    /** Change fields in [block] and mark the scene dirty (the web `item.set({...})`). */
    inline fun set(block: Item.() -> Unit): Item { block(); scene.changed(); return this }
}

/** Point or line light, shadow-less (max [Scene.MAX_LIGHTS] per scene). */
class Light internal constructor(
    val scene: Scene,
    var position: DoubleArray = doubleArrayOf(0.0, 1.0, 0.0),
    var end: DoubleArray? = null,
    var color: ColorValue = hex("#FFFFFF"),
    var intensity: Double = 1.0,
    var radius: Double = 3.0,
    var size: Double = 0.02,
    var haze: Double = 0.0,
    var hazeRadius: Double? = null,
    var visible: Boolean = true,
) {
    val isLine: Boolean get() = end != null
    inline fun set(block: Light.() -> Unit): Light { block(); scene.changed(); return this }
    fun remove() = scene.removeLight(this)
}

/**
 * Scene environment (`setEnvironment`). Ambient follows the web rule: with [ambientColor] null the environment is
 * scaled by [ambient]; with a colour, that colour is added and the environment is scaled by [envIntensity] (or 1).
 */
data class Environment(
    val skyTop: ColorValue = hex("#0A2038"),
    val skyHorizon: ColorValue = hex("#3B5671"),
    val ground: ColorValue = hex("#071322"),
    val sunDir: DoubleArray = doubleArrayOf(0.55, 0.85, 0.45),
    val sunColor: ColorValue = hex("#FFF4E6"),
    val sunIntensity: Double = 3.2,
    val ambient: Double = 1.0,
    val ambientColor: ColorValue? = null,
    val envIntensity: Double? = null,
    val softbox: Double = 1.1,
    val softboxDir: DoubleArray? = null,
    val fog: Double = 0.0,
    val fogColor: ColorValue? = null,
)

/** Sky colours that replace a scene's own sky on library cards (one fixed library environment, plan 7). */
data class BackdropColors(val skyTop: ColorValue, val skyHorizon: ColorValue, val ground: ColorValue)

class ShadowSettings(
    var enabled: Boolean = true,
    var softness: Double = 2.2,
    var bias: Double = 0.0006,
    var transmissiveStrength: Double = 0.35,
)

/**
 * A scene: items, lights, environment and per-frame hooks. Port of `Scene` in `engine.js`.
 *
 * Threading: a scene is built off the GL thread (meshes are CPU data), then handed to a view. From then on it
 * is touched only on the scene3d render thread: [update], [onOpaque] and [onTransparent] run there.
 */
class Scene {
    val items = ArrayList<Item>()
    val lights = ArrayList<Light>()
    var env = Environment()
        private set
    val shadow = ShadowSettings()

    /** Runs once per rendered frame (only while a view of this scene renders). Mutate items directly here. */
    var update: ((t: Double, dt: Double) -> Unit)? = null

    /** Custom draws inside the opaque pass, after the engine items. */
    var onOpaque: ((PassContext) -> Unit)? = null

    /** Custom draws inside the transparent pass, after the engine's transmissive items. */
    var onTransparent: ((PassContext) -> Unit)? = null

    /** Called once on the render thread when this scene leaves its last view (release GL objects you own). */
    var onRelease: (() -> Unit)? = null

    /** Bumped by [changed]; views compare it to decide whether to re-render. */
    @Volatile var version: Long = 0
        private set

    /** Set by [update] code that needs one more frame (for example ripples still settling on a resting card). */
    @Volatile var wantsFrame: Boolean = false

    fun add(
        mesh: Mesh,
        material: Material = Material(),
        position: DoubleArray = doubleArrayOf(0.0, 0.0, 0.0),
        rotation: DoubleArray = doubleArrayOf(0.0, 0.0, 0.0),
        scale: DoubleArray = doubleArrayOf(1.0, 1.0, 1.0),
        matrix: FloatArray? = null,
    ): Item {
        val it = Item(this, mesh, material, position, rotation, scale, matrix)
        items.add(it); changed(); return it
    }

    fun remove(item: Item) { items.remove(item); changed() }

    fun setEnvironment(e: Environment) { env = e; changed() }

    fun addLight(
        position: DoubleArray = doubleArrayOf(0.0, 1.0, 0.0),
        end: DoubleArray? = null,
        color: ColorValue = hex("#FFFFFF"),
        intensity: Double = 1.0,
        radius: Double = 3.0,
        size: Double = 0.02,
        haze: Double = 0.0,
        hazeRadius: Double? = null,
    ): Light {
        check(lights.size < MAX_LIGHTS) { "light limit $MAX_LIGHTS" }
        val l = Light(this, position, end, color, intensity, radius, size, haze, hazeRadius)
        lights.add(l); changed(); return l
    }

    fun removeLight(l: Light) { lights.remove(l); changed() }

    fun changed() { version++ }

    companion object {
        const val MAX_LIGHTS = 8
    }
}
