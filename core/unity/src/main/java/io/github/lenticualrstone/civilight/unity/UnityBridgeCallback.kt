package io.github.lenticualrstone.civilight.unity

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Events from the 3D page (`CivBridge.post` in `assets/scene3d/host.js`), on the WebView's bridge thread.
 */
object UnityBridgeCallback {
    private val _events = MutableSharedFlow<UnityEvent>(extraBufferCapacity = 32)
    val events: SharedFlow<UnityEvent> = _events.asSharedFlow()

    @JvmStatic
    fun onUnityEvent(eventName: String, payloadJson: String) {
        val parsed = parseEvent(eventName, payloadJson) ?: return
        // Replay the desired 3D state straight away (Unity's thread); commands sent before this were only kept.
        if (parsed is UnityEvent.Ready) UnityRuntimeHost.onUnityReady()
        else if (parsed is UnityEvent.Error) UnityRuntimeHost.onUnityError(parsed.message, parsed.fatal)
        _events.tryEmit(parsed)
    }

    internal fun parseEvent(eventName: String, payloadJson: String): UnityEvent? {
        val obj = runCatching { Json.parseToJsonElement(payloadJson).jsonObject }.getOrNull()
        return when (eventName) {
            "OnReady" -> UnityEvent.Ready(obj?.get("version")?.jsonPrimitive?.content ?: "0.10.0")
            "OnHeroLoaded" -> UnityEvent.HeroLoaded(obj?.get("biomeId")?.jsonPrimitive?.content ?: "")
            "OnSnapshotSaved" -> UnityEvent.SnapshotSaved(
                biomeId = obj?.get("biomeId")?.jsonPrimitive?.content ?: "",
                path = obj?.get("path")?.jsonPrimitive?.content ?: "",
            )
            "OnPointerResult" -> UnityEvent.PointerResult(
                pointerId = obj?.get("pointerId")?.jsonPrimitive?.intOrNull ?: 0,
                consumed = obj?.get("consumed")?.jsonPrimitive?.booleanOrNull ?: false,
            )
            "OnError" -> UnityEvent.Error(
                message = obj?.get("message")?.jsonPrimitive?.content ?: payloadJson,
                fatal = obj?.get("fatal")?.jsonPrimitive?.booleanOrNull ?: false,
            )
            else -> null
        }
    }
}
