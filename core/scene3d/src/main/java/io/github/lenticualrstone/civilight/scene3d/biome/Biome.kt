package io.github.lenticualrstone.civilight.scene3d.biome

import io.github.lenticualrstone.civilight.scene3d.camera.CameraMatrices
import io.github.lenticualrstone.civilight.scene3d.camera.OrbitCamera
import io.github.lenticualrstone.civilight.scene3d.math.ColorValue
import io.github.lenticualrstone.civilight.scene3d.scene.PointerSample
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.shader.ProgramSpec
import io.github.lenticualrstone.civilight.scene3d.view.Scene3dSurface

/**
 * The 13 landscapes. [key] is the stored lowerCamel value (same spelling as the `Landscape` OpenEnum of 7a), [label]
 * the picker chip (Korean, terse), [web] the prototype source under `design/3d-prototype/scenes/` (null = none yet).
 */
enum class BiomeKey(val key: String, val label: String, val web: String?, val stage: String) {
    COAST("coast", "해안", "coast.js", "7c"),
    ISLAND("island", "섬", "island.js", "7c"),
    GLACIER("glacier", "빙하", "glacier.js", "7c"),
    MOUNTAINS("mountains", "산맥", "mountains.js", "7d"),
    RIVER("river", "강", "river.js", "7d"),
    RESORT("resort", "휴양지", "resort.js", "7d"),
    CRYSTAL_CAVE("crystalCave", "크리스탈 동굴", "crystal-cave.js", "7e"),
    DEEP_SEA("deepSea", "심해", "deep-sea.js", "7e"),
    AQUARIUM("aquarium", "아쿠아리움", "aquarium.js", "7e"),
    DESERT_GOLD("desertGold", "황금사막", "desert-gold.js", "7f"),
    DESERT_BLACK("desertBlack", "검은사막", "desert-black.js", "7f"),
    SNOWFIELD("snowfield", "빙원", "snowfield.js", "7f"),
    BASALT_CLIFF("basaltCliff", "주상절리", null, "7g"),
    ;

    companion object {
        fun of(key: String): BiomeKey? = entries.firstOrNull { it.key == key }
    }
}

/**
 * Which model to build (user, 2026-12-01): library and home cards show the [BLOCK] diorama; the work-detail and
 * place-detail heroes show a dedicated wide [ENVIRONMENT] (sea to the horizon, a cave interior, …) built per
 * landscape.
 */
enum class BiomeVariant { BLOCK, ENVIRONMENT }

/**
 * Options for [BiomeFactory.create] (the web `opts`). [seed] comes from the project / place key
 * ([BiomeSeeds.of]); it is never stored. [palette] overrides named palette entries (`*_PALETTE` keys of the web scene).
 */
data class BiomeOptions(
    val seed: Int = 7,
    val variant: BiomeVariant = BiomeVariant.BLOCK,
    val surface: Scene3dSurface = Scene3dSurface.HERO,
    val palette: Map<String, ColorValue> = emptyMap(),
    /** false = keep the scene's environment (library cards set the one library environment instead). */
    val environment: Boolean = true,
    /** Resting cards run this many fixed steps of their simulation before the one frame they draw. */
    val warmupSteps: Int = 0,
)

/**
 * A built landscape — the web `createX(engine, scene, opts)` return value `{update, dispose, …setters}`.
 *
 * Threading: [BiomeFactory.create] runs off the GL thread (CPU meshes only). Everything else here runs on the
 * scene3d render thread (`Scene.update`, hooks, [tap], [dispose] from `Scene.onRelease`).
 */
interface Biome {
    val key: BiomeKey
    val scene: Scene

    /**
     * The default camera. ENVIRONMENT (hero): ORBIT, horizontal drag rotates, `pinchZoom = true` (user: every
     * interaction ports — rotate, zoom, tilt, ripples, wakes). BLOCK on a card: TILT.
     */
    fun camera(): OrbitCamera

    /** Per-frame work (sim step, lights, particles). The factory installs it as `scene.update`. */
    fun update(t: Double, dt: Double)

    /**
     * Pointer input, the web `onPointer(event, viewport)`: return true on DOWN to own that pointer (it hit the water:
     * ripple, then drag = wake); its MOVE/UP then come here and the camera ignores it. Return false to let the camera
     * have it. Render thread; [camera] is this frame's matrices for the view (see [PointerSample.ray]).
     */
    fun onPointer(p: PointerSample, camera: CameraMatrices): Boolean = false

    /** Palette change at runtime (colour chips); marks the scene changed. */
    fun setPalette(overrides: Map<String, ColorValue>) {}

    /** Releases CPU state; GL objects made through `SceneGl` are freed by the engine. */
    fun dispose() {}
}

/** One landscape port. Each lives in its own file under `biome/<name>/` so parallel porters never touch shared files. */
interface BiomeFactory {
    val key: BiomeKey
    /** True once the port is finished and reviewed: only these appear in the picker. */
    val ported: Boolean
    /** Every program this landscape uses; `GlslCompileTest` compiles them all. */
    val shaders: List<ProgramSpec>
    fun create(scene: Scene, opts: BiomeOptions): Biome
}

class NotPortedException(key: BiomeKey) : UnsupportedOperationException("${key.key} is not ported yet")

/** All landscape factories, in [BiomeKey] order. Do not reorder; porters edit only their own file. */
object Biomes {
    val all: List<BiomeFactory> = listOf(
        io.github.lenticualrstone.civilight.scene3d.biome.coast.CoastBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.island.IslandBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.glacier.GlacierBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.mountains.MountainsBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.river.RiverBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.resort.ResortBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.crystalcave.CrystalCaveBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.deepsea.DeepSeaBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.aquarium.AquariumBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.desertgold.DesertGoldBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.desertblack.DesertBlackBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.snowfield.SnowfieldBiome,
        io.github.lenticualrstone.civilight.scene3d.biome.basaltcliff.BasaltCliffBiome,
    )

    /** Finished ports only (the picker list; empty until 7c). */
    val ported: List<BiomeFactory> get() = all.filter { it.ported }

    fun of(key: BiomeKey): BiomeFactory = all.first { it.key == key }
}

/** Seed from a project / place key (FNV-1a 32-bit, stable across runs and devices). */
object BiomeSeeds {
    fun of(key: String): Int {
        var h = 0x811C9DC5.toInt()
        for (c in key) { h = h xor c.code; h *= 0x01000193 }
        return h and 0x7FFFFFFF
    }
}
