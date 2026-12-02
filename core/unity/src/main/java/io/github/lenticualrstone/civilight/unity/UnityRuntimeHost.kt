package io.github.lenticualrstone.civilight.unity

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.view.View
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

enum class UnityAvailability {
    /** `unityLibrary-release.aar` is not linked (or not yet initialized); Compose renders clean 2D fallback. */
    FALLBACK,
    /** UaaL `UnityPlayer` is live and ready to render URP scenes. */
    LIVE,
}

/**
 * Process-singleton host wrapping Unity as a Library (`com.unity3d.player.UnityPlayer`).
 *
 * Uses reflection against `UnityPlayer` so `:core:unity` compiles and runs unit tests cleanly
 * even before `unityLibrary-release.aar` is dropped into `core/unity/libs/`. Once the AAR
 * from GitHub Actions (`unity-export-aar.yml`) is linked, it seamlessly boots the live URP
 * runtime and forwards Activity lifecycle + foldable configuration changes.
 */
object UnityRuntimeHost {
    private const val UNITY_PLAYER_CLASS = "com.unity3d.player.UnityPlayer"

    private val _availability = MutableStateFlow(UnityAvailability.FALLBACK)
    val availability: StateFlow<UnityAvailability> = _availability.asStateFlow()

    private val _mode = MutableStateFlow(UnityRenderMode.IDLE)
    val mode: StateFlow<UnityRenderMode> = _mode.asStateFlow()

    private var unityPlayerInstance: Any? = null
    private var unityPlayerClass: Class<*>? = null
    private val gridSlots = LinkedHashMap<String, GridSlotDto>()

    fun isUnityAarLinked(): Boolean = runCatching {
        Class.forName(UNITY_PLAYER_CLASS)
        true
    }.getOrDefault(false)

    /**
     * Attaches or returns the single `UnityPlayer` View for embedding in Compose.
     * Returns null when running in fallback mode (no AAR linked or GPU init failure).
     */
    fun obtainPlayerView(activity: Activity): View? {
        if (unityPlayerInstance == null) {
            runCatching {
                val cls = Class.forName(UNITY_PLAYER_CLASS)
                val ctor = cls.getConstructor(Context::class.java)
                unityPlayerInstance = ctor.newInstance(activity)
                unityPlayerClass = cls
                _availability.value = UnityAvailability.LIVE
            }.onFailure {
                _availability.value = UnityAvailability.FALLBACK
            }
        }
        return unityPlayerInstance as? View
    }

    fun onResume() {
        invokeNoArg("resume")
        sendCommand(UnityBridgeProtocol.setPaused(false))
    }

    fun onPause() {
        sendCommand(UnityBridgeProtocol.setPaused(true))
        invokeNoArg("pause")
    }

    fun onWindowFocusChanged(hasFocus: Boolean) {
        val inst = unityPlayerInstance ?: return
        runCatching {
            inst.javaClass.getMethod("windowFocusChanged", Boolean::class.javaPrimitiveType)
                .invoke(inst, hasFocus)
        }
    }

    fun onConfigurationChanged(newConfig: Configuration) {
        val inst = unityPlayerInstance ?: return
        runCatching {
            inst.javaClass.getMethod("configurationChanged", Configuration::class.java)
                .invoke(inst, newConfig)
        }
    }

    fun onDestroy() {
        invokeNoArg("destroy")
        unityPlayerInstance = null
        unityPlayerClass = null
        _availability.value = UnityAvailability.FALLBACK
        _mode.value = UnityRenderMode.IDLE
        gridSlots.clear()
    }

    fun showHero(biomeId: String) {
        gridSlots.clear()
        _mode.value = UnityRenderMode.HERO
        sendCommand(UnityBridgeProtocol.setHero(biomeId))
    }

    fun upsertGridSlot(slot: GridSlotDto) {
        gridSlots[slot.slotId] = slot
        _mode.value = UnityRenderMode.GRID
        sendCommand(UnityBridgeProtocol.setGridSlots(gridSlots.values.toList()))
    }

    fun removeGridSlot(slotId: String) {
        if (gridSlots.remove(slotId) != null) {
            if (gridSlots.isEmpty()) {
                _mode.value = UnityRenderMode.IDLE
                sendCommand(UnityBridgeProtocol.clear())
            } else {
                sendCommand(UnityBridgeProtocol.setGridSlots(gridSlots.values.toList()))
            }
        }
    }

    fun sendPointerDrag(dxNorm: Float, dyNorm: Float) {
        sendCommand(UnityBridgeProtocol.pointerDrag(dxNorm, dyNorm))
    }

    fun sendPointerPinch(scaleFactor: Float) {
        sendCommand(UnityBridgeProtocol.pointerPinch(scaleFactor))
    }

    fun sendPointerTap(normX: Float, normY: Float) {
        sendCommand(UnityBridgeProtocol.pointerTap(normX, normY))
    }

    fun clear() {
        gridSlots.clear()
        _mode.value = UnityRenderMode.IDLE
        sendCommand(UnityBridgeProtocol.clear())
    }

    fun snapshotFile(context: Context, biomeId: String): File {
        val dir = File(context.cacheDir, "unity-biome-snapshots")
        if (!dir.exists()) dir.mkdirs()
        return File(dir, "$biomeId.png")
    }

    fun requestSnapshotIfMissing(context: Context, biomeId: String, size: Int = 256): File {
        val file = snapshotFile(context, biomeId)
        if (!file.exists() && _availability.value == UnityAvailability.LIVE) {
            sendCommand(UnityBridgeProtocol.requestSnapshot(biomeId, file.absolutePath, size))
        }
        return file
    }

    fun sendCommand(payloadJson: String) {
        val cls = unityPlayerClass ?: return
        runCatching {
            val m = cls.getMethod("UnitySendMessage", String::class.java, String::class.java, String::class.java)
            m.invoke(null, UnityBridgeProtocol.HOST_OBJECT, UnityBridgeProtocol.DISPATCH_METHOD, payloadJson)
        }
    }

    private fun invokeNoArg(methodName: String) {
        val inst = unityPlayerInstance ?: return
        runCatching { inst.javaClass.getMethod(methodName).invoke(inst) }
    }
}
