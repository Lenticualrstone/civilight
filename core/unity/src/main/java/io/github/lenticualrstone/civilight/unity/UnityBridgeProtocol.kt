package io.github.lenticualrstone.civilight.unity

import io.github.lenticualrstone.civilight.model.project.BiomeTune
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.math.abs

/**
 * A card's on-screen rectangle in Unity viewport coordinates (fractions of the root view, origin bottom-left).
 *
 * The rect already includes the card's Compose scale (it is measured after the card's graphicsLayer), so Unity
 * does not scale the block again. It is not clipped: a card peeking at the screen edge may extend past 0..1,
 * and Unity crops it with an off-centre projection. [alpha] below 0.02 hides the slot (no per-slot fading).
 */
@Serializable
data class GridSlotDto(
    val slotId: String,
    val biomeId: String,
    val x: Float,
    val y: Float,
    val w: Float,
    val h: Float,
    val alpha: Float = 1f,
    /** The picked image's `고급` options (`docs/spec/biome-tune.md`); left out when nothing is changed. */
    val tune: BiomeTune? = null,
) {
    /** Same slot, same biome, same tune and every edge within [tolerance] (viewport fraction) and alpha within 0.01. */
    fun sameAs(other: GridSlotDto?, tolerance: Float): Boolean {
        if (other == null || other.slotId != slotId || other.biomeId != biomeId || other.tune != tune) return false
        return abs(other.x - x) <= tolerance && abs(other.y - y) <= tolerance &&
            abs(other.w - w) <= tolerance && abs(other.h - h) <= tolerance &&
            abs(other.alpha - alpha) <= 0.01f
    }
}

/**
 * The backdrop Unity draws behind every 3D camera: the focused card's sky crossfading to the next card's by [t].
 * Colours are `#RRGGBB` (sRGB), as in the prototype's scene.json.
 */
@Serializable
data class BackgroundDto(
    val topHex: String,
    val horizonHex: String,
    val groundHex: String,
    val toTopHex: String,
    val toHorizonHex: String,
    val toGroundHex: String,
    val t: Float,
) {
    fun sameAs(other: BackgroundDto?): Boolean =
        other != null && other.copy(t = t) == this && abs(other.t - t) <= 0.004f
}

/**
 * Wire payload matching `Civilight.Unity.Core.BridgeCommand` in C#.
 */
@Serializable
data class BridgeCommandDto(
    val type: String,
    val biomeId: String? = null,
    val outputPath: String? = null,
    val size: Int = 256,
    val paused: Boolean = false,
    val slots: List<GridSlotDto>? = null,
    val topHex: String? = null,
    val horizonHex: String? = null,
    val groundHex: String? = null,
    val toTopHex: String? = null,
    val toHorizonHex: String? = null,
    val toGroundHex: String? = null,
    val t: Float? = null,
    /** `setTune`: `"hero"` or a grid slot id. */
    val target: String? = null,
    /** `setHero`, `setTune`, `requestSnapshot`: the tune value of `docs/spec/biome-tune.md`. */
    val tune: BiomeTune? = null,
)

/** Phase of one raw pointer event streamed to Unity ([PointerCommandDto.pointerKind] wire value). */
enum class PointerPhase(val wire: String) {
    DOWN("down"),
    MOVE("move"),
    UP("up"),
    CANCEL("cancel"),
}

/**
 * One raw pointer event for the hero (`type = "pointer"`), read in C# by `Civilight.Unity.Core.BridgeCommand`.
 * [x]/[y] are pixels relative to the hero box (top-left origin, y down), [boxW]/[boxH] the box size in px,
 * [density] px per dp (the web's CSS px), [tMs] the Android event uptime, [pointerId] the Android pointer id.
 */
@Serializable
data class PointerCommandDto(
    val type: String = "pointer",
    val pointerKind: String,
    val pointerId: Int,
    val x: Float,
    val y: Float,
    val boxW: Float,
    val boxH: Float,
    val density: Float,
    val tMs: Long,
)

/** Device orientation (`type = "deviceTilt"`): [x] = gamma, [y] = beta in degrees, DeviceOrientationEvent semantics. */
@Serializable
data class DeviceTiltCommandDto(
    val type: String = "deviceTilt",
    val x: Float,
    val y: Float,
)

enum class UnityRenderMode {
    IDLE,
    HERO,
    GRID,
}

sealed interface UnityEvent {
    data class Ready(val version: String) : UnityEvent
    data class HeroLoaded(val biomeId: String) : UnityEvent
    data class SnapshotSaved(val biomeId: String, val path: String) : UnityEvent
    /** Unity's answer to a pointer `down`: true = the biome took the pointer (the camera does not orbit with it). */
    data class PointerResult(val pointerId: Int, val consumed: Boolean) : UnityEvent
    /** [fatal]: no WebGPU or the GPU stopped; the app goes back to the 2D cards. */
    data class Error(val message: String, val fatal: Boolean = false) : UnityEvent
}

object UnityBridgeProtocol {
    const val HOST_OBJECT = "CivilightHost"
    const val DISPATCH_METHOD = "DispatchCommand"

    private val json = Json {
        encodeDefaults = true
        ignoreUnknownKeys = true
        explicitNulls = false
    }

    /** [tune] is left out when it changes nothing. */
    fun setHero(biomeId: String, tune: BiomeTune? = null): String =
        json.encodeToString(BridgeCommandDto(type = "setHero", biomeId = biomeId, tune = tune?.orNull()))

    /**
     * Applies [tune] to what [target] (`"hero"` or a grid slot id) shows, live and without reloading the scene.
     * The tune is always written, so an empty one (`{"params":{}}`) puts the prototype look back.
     */
    fun setTune(target: String, tune: BiomeTune?): String =
        json.encodeToString(BridgeCommandDto(type = "setTune", target = target, tune = tune ?: BiomeTune()))

    fun clearHero(): String =
        json.encodeToString(BridgeCommandDto(type = "clearHero"))

    fun setBackground(bg: BackgroundDto): String =
        json.encodeToString(
            BridgeCommandDto(
                type = "setBackground",
                topHex = bg.topHex,
                horizonHex = bg.horizonHex,
                groundHex = bg.groundHex,
                toTopHex = bg.toTopHex,
                toHorizonHex = bg.toHorizonHex,
                toGroundHex = bg.toGroundHex,
                t = bg.t.coerceIn(0f, 1f),
            ),
        )

    fun clearBackground(): String =
        json.encodeToString(BridgeCommandDto(type = "clearBackground"))

    /** `0xAARRGGBB` → `#RRGGBB`. */
    fun hexOf(argb: Long): String = "#%06X".format(argb and 0xFFFFFF)

    /**
     * Backdrop between two biomes' prototype skies; an unknown biome uses [fallbackArgb] for all three. A picked
     * image's tuned sky ([fromSky] / [toSky], `#RRGGBB`) replaces its top colour: Unity leaves the backdrop to the app
     * (`docs/spec/biome-tune.md`).
     */
    fun backgroundBetween(
        from: BiomeSpec?,
        to: BiomeSpec?,
        t: Float,
        fallbackArgb: Long,
        fromSky: String? = null,
        toSky: String? = null,
    ): BackgroundDto {
        val a = from ?: to
        val b = to ?: from
        val aSky = (if (from != null) fromSky else toSky)?.uppercase()
        val bSky = (if (to != null) toSky else fromSky)?.uppercase()
        return BackgroundDto(
            topHex = aSky ?: hexOf(a?.skyTopHex ?: fallbackArgb),
            horizonHex = hexOf(a?.skyHorizonHex ?: fallbackArgb),
            groundHex = hexOf(a?.groundHex ?: fallbackArgb),
            toTopHex = bSky ?: hexOf(b?.skyTopHex ?: fallbackArgb),
            toHorizonHex = hexOf(b?.skyHorizonHex ?: fallbackArgb),
            toGroundHex = hexOf(b?.groundHex ?: fallbackArgb),
            t = t.coerceIn(0f, 1f),
        )
    }

    fun setGridSlots(slots: List<GridSlotDto>): String =
        json.encodeToString(BridgeCommandDto(type = "setGridSlots", slots = slots))

    fun requestSnapshot(biomeId: String, outputPath: String, size: Int = 256, tune: BiomeTune? = null): String =
        json.encodeToString(
            BridgeCommandDto(type = "requestSnapshot", biomeId = biomeId, outputPath = outputPath, size = size, tune = tune?.orNull()),
        )

    fun pointer(
        phase: PointerPhase,
        pointerId: Int,
        x: Float,
        y: Float,
        boxW: Float,
        boxH: Float,
        density: Float,
        uptimeMs: Long,
    ): String = json.encodeToString(
        PointerCommandDto(
            pointerKind = phase.wire,
            pointerId = pointerId,
            x = x,
            y = y,
            boxW = boxW,
            boxH = boxH,
            density = density,
            tMs = uptimeMs,
        ),
    )

    fun deviceTilt(gammaDeg: Float, betaDeg: Float): String =
        json.encodeToString(DeviceTiltCommandDto(x = gammaDeg, y = betaDeg))

    fun setPaused(paused: Boolean): String =
        json.encodeToString(BridgeCommandDto(type = "setPaused", paused = paused))

    fun clear(): String =
        json.encodeToString(BridgeCommandDto(type = "clear"))

    /**
     * Converts an Android top-left pixel rect (relative to the root view) into a Unity bottom-left viewport rect.
     * Not clipped to 0..1 (Unity crops); null when it is degenerate or entirely off screen.
     */
    fun toUnityViewportRect(
        leftPx: Float,
        topPx: Float,
        widthPx: Float,
        heightPx: Float,
        rootWidthPx: Float,
        rootHeightPx: Float,
        slotId: String,
        biomeId: String,
        alpha: Float = 1f,
        tune: BiomeTune? = null,
    ): GridSlotDto? {
        if (rootWidthPx <= 1f || rootHeightPx <= 1f || widthPx <= 1f || heightPx <= 1f) return null
        val x = leftPx / rootWidthPx
        val w = widthPx / rootWidthPx
        val y = 1f - (topPx + heightPx) / rootHeightPx
        val h = heightPx / rootHeightPx
        if (w <= 0.005f || h <= 0.005f) return null
        if (x + w <= 0f || x >= 1f || y + h <= 0f || y >= 1f) return null
        return GridSlotDto(
            slotId = slotId,
            biomeId = biomeId,
            x = x,
            y = y,
            w = w,
            h = h,
            alpha = alpha.coerceIn(0f, 1f),
            tune = tune?.orNull(),
        )
    }
}
