package io.github.lenticualrstone.civilight.unity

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
) {
    /** Same slot, same biome and every edge within [tolerance] (viewport fraction) and alpha within 0.01. */
    fun sameAs(other: GridSlotDto?, tolerance: Float): Boolean {
        if (other == null || other.slotId != slotId || other.biomeId != biomeId) return false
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
    val pointerKind: String? = null,
    val x: Float = 0f,
    val y: Float = 0f,
    val value: Float = 0f,
    val slots: List<GridSlotDto>? = null,
    val topHex: String? = null,
    val horizonHex: String? = null,
    val groundHex: String? = null,
    val toTopHex: String? = null,
    val toHorizonHex: String? = null,
    val toGroundHex: String? = null,
    val t: Float? = null,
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
    data class Error(val message: String) : UnityEvent
}

object UnityBridgeProtocol {
    const val HOST_OBJECT = "CivilightHost"
    const val DISPATCH_METHOD = "DispatchCommand"

    private val json = Json {
        encodeDefaults = true
        ignoreUnknownKeys = true
        explicitNulls = false
    }

    fun setHero(biomeId: String): String =
        json.encodeToString(BridgeCommandDto(type = "setHero", biomeId = biomeId))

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

    /** Backdrop between two biomes' prototype skies; an unknown biome uses [fallbackArgb] for all three. */
    fun backgroundBetween(from: BiomeSpec?, to: BiomeSpec?, t: Float, fallbackArgb: Long): BackgroundDto {
        val a = from ?: to
        val b = to ?: from
        return BackgroundDto(
            topHex = hexOf(a?.skyTopHex ?: fallbackArgb),
            horizonHex = hexOf(a?.skyHorizonHex ?: fallbackArgb),
            groundHex = hexOf(a?.groundHex ?: fallbackArgb),
            toTopHex = hexOf(b?.skyTopHex ?: fallbackArgb),
            toHorizonHex = hexOf(b?.skyHorizonHex ?: fallbackArgb),
            toGroundHex = hexOf(b?.groundHex ?: fallbackArgb),
            t = t.coerceIn(0f, 1f),
        )
    }

    fun setGridSlots(slots: List<GridSlotDto>): String =
        json.encodeToString(BridgeCommandDto(type = "setGridSlots", slots = slots))

    fun requestSnapshot(biomeId: String, outputPath: String, size: Int = 256): String =
        json.encodeToString(
            BridgeCommandDto(type = "requestSnapshot", biomeId = biomeId, outputPath = outputPath, size = size),
        )

    fun pointerDrag(dxNorm: Float, dyNorm: Float): String =
        json.encodeToString(BridgeCommandDto(type = "pointer", pointerKind = "drag", x = dxNorm, y = dyNorm))

    fun pointerPinch(scaleFactor: Float): String =
        json.encodeToString(BridgeCommandDto(type = "pointer", pointerKind = "pinch", value = scaleFactor))

    fun pointerTap(normX: Float, normY: Float): String =
        json.encodeToString(BridgeCommandDto(type = "pointer", pointerKind = "tap", x = normX, y = normY))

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
        )
    }
}
