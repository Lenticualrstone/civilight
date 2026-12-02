package io.github.lenticualrstone.civilight.unity

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/**
 * Normalized viewport rectangle (0..1) in Unity viewport coordinates (origin = bottom-left).
 */
@Serializable
data class GridSlotDto(
    val slotId: String,
    val biomeId: String,
    val x: Float,
    val y: Float,
    val w: Float,
    val h: Float,
    val scale: Float = 1f,
    val alpha: Float = 1f,
)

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
     * Converts Android top-left screen pixels into Unity bottom-left normalized viewport rect (0..1).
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
        scale: Float = 1f,
        alpha: Float = 1f,
    ): GridSlotDto? {
        if (rootWidthPx <= 1f || rootHeightPx <= 1f || widthPx <= 1f || heightPx <= 1f) return null
        val x = (leftPx / rootWidthPx).coerceIn(0f, 1f)
        val w = (widthPx / rootWidthPx).coerceIn(0f, 1f - x)
        val bottomFromTop = topPx + heightPx
        val y = (1f - (bottomFromTop / rootHeightPx)).coerceIn(0f, 1f)
        val h = (heightPx / rootHeightPx).coerceIn(0f, 1f - y)
        if (w <= 0.005f || h <= 0.005f) return null
        return GridSlotDto(
            slotId = slotId,
            biomeId = biomeId,
            x = x,
            y = y,
            w = w,
            h = h,
            scale = scale.coerceIn(0.2f, 1.2f),
            alpha = alpha.coerceIn(0f, 1f),
        )
    }
}
