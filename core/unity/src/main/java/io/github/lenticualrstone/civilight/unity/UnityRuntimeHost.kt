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
    private const val UNITY6_PLAYER_CLASS = "com.unity3d.player.UnityPlayerForActivityOrService"

    private val _availability = MutableStateFlow(UnityAvailability.FALLBACK)
    val availability: StateFlow<UnityAvailability> = _availability.asStateFlow()

    private val _mode = MutableStateFlow(UnityRenderMode.IDLE)
    val mode: StateFlow<UnityRenderMode> = _mode.asStateFlow()

    private val _ready = MutableStateFlow(false)

    /** Unity's `CivilightHost` reported `OnReady`: commands reach it and it draws what is asked. */
    val ready: StateFlow<Boolean> = _ready.asStateFlow()

    private val _showing3d = MutableStateFlow(false)

    /** Something 3D (hero, grid or backdrop) is wanted right now. */
    val showing3d: StateFlow<Boolean> = _showing3d.asStateFlow()

    private var unityPlayerInstance: Any? = null
    private var unityPlayerClass: Class<*>? = null
    private var unityPlayerView: View? = null

    /** Activity lifecycle as last reported by MainActivity, so a player created later can catch up. */
    @Volatile private var activityResumed = false
    @Volatile private var windowFocused = false

    /** Desired 3D state; replayed to Unity when it reports `OnReady`. */
    private val state = UnityStateController(::sendNow)

    fun isUnityAarLinked(): Boolean = runCatching {
        Class.forName(UNITY_PLAYER_CLASS)
        true
    }.getOrDefault(false)

    /**
     * Attaches or returns the single Unity 6 `UnityPlayerForActivityOrService` View for embedding in Compose.
     * Falls back cleanly to legacy `UnityPlayer(Context)` or `FALLBACK` when AAR is absent.
     *
     * The player is created during composition, after `MainActivity.onResume` already ran, so it is resumed (and
     * given window focus) here when the activity is in that state.
     */
    fun obtainPlayerView(activity: Activity): View? {
        if (unityPlayerInstance == null) {
            runCatching {
                val baseCls = Class.forName(UNITY_PLAYER_CLASS)
                val implCls = runCatching { Class.forName(UNITY6_PLAYER_CLASS) }.getOrDefault(baseCls)
                val ctor = implCls.getConstructor(Context::class.java)
                val inst = ctor.newInstance(activity)
                val view = (inst as? View)
                    ?: (runCatching { implCls.getMethod("getView").invoke(inst) }.getOrNull() as? View)
                    ?: (runCatching { implCls.getMethod("getFrameLayout").invoke(inst) }.getOrNull() as? View)
                if (view != null) {
                    unityPlayerInstance = inst
                    unityPlayerClass = baseCls
                    unityPlayerView = view
                    _availability.value = UnityAvailability.LIVE
                    if (activityResumed) resumePlayer()
                    if (windowFocused) focusPlayer(true)
                } else {
                    _availability.value = UnityAvailability.FALLBACK
                }
            }.onFailure {
                _availability.value = UnityAvailability.FALLBACK
            }
        }
        return unityPlayerView
    }

    fun onResume() {
        activityResumed = true
        resumePlayer()
        state.setPaused(false)
    }

    fun onPause() {
        activityResumed = false
        state.setPaused(true)
        if (!invokeNoArg("pause")) invokeNoArg("onPause")
    }

    fun onWindowFocusChanged(hasFocus: Boolean) {
        windowFocused = hasFocus
        focusPlayer(hasFocus)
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
        unityPlayerView = null
        state.onPlayerGone()
        state.clearAll()
        _ready.value = false
        _showing3d.value = false
        _availability.value = UnityAvailability.FALLBACK
        _mode.value = UnityRenderMode.IDLE
    }

    /** Called by [UnityBridgeCallback] when Unity's `CivilightHost` reports `OnReady`: replays the desired state. */
    internal fun onUnityReady() {
        state.onReady()
        _ready.value = true
    }

    fun showHero(biomeId: String) {
        state.showHero(biomeId)
        publish()
    }

    /** Removes the hero only; library grid slots and the backdrop are left alone. */
    fun clearHero(biomeId: String? = null) {
        state.clearHero(biomeId)
        publish()
    }

    /**
     * Adds or moves a grid slot; nothing is sent when it is already there within [tolerance]
     * (a viewport fraction, e.g. `0.5f / rootSizePx` for half a pixel).
     */
    fun upsertGridSlot(slot: GridSlotDto, tolerance: Float = 0f) {
        state.upsertGridSlot(slot, tolerance)
        publish()
    }

    fun removeGridSlot(slotId: String) {
        state.removeGridSlot(slotId)
        publish()
    }

    /** The sky Unity draws behind the 3D cards (focused card → next card by `t`). */
    fun setBackground(background: BackgroundDto) {
        state.setBackground(background)
        publish()
    }

    fun clearBackground() {
        state.clearBackground()
        publish()
    }

    fun sendPointerDrag(dxNorm: Float, dyNorm: Float) {
        state.sendTransient(UnityBridgeProtocol.pointerDrag(dxNorm, dyNorm))
    }

    fun sendPointerPinch(scaleFactor: Float) {
        state.sendTransient(UnityBridgeProtocol.pointerPinch(scaleFactor))
    }

    fun sendPointerTap(normX: Float, normY: Float) {
        state.sendTransient(UnityBridgeProtocol.pointerTap(normX, normY))
    }

    /** Everything off (hero, grid, backdrop): Unity stops rendering. */
    fun clear() {
        state.clearAll()
        publish()
    }

    fun snapshotFile(context: Context, biomeId: String): File {
        val dir = File(context.cacheDir, "unity-biome-snapshots")
        if (!dir.exists()) dir.mkdirs()
        return File(dir, "$biomeId.png")
    }

    fun requestSnapshotIfMissing(context: Context, biomeId: String, size: Int = 256): File {
        val file = snapshotFile(context, biomeId)
        if (!file.exists() && _availability.value == UnityAvailability.LIVE) {
            state.requestSnapshot(biomeId, file.absolutePath, size)
        }
        return file
    }

    /** Raw send for callers that manage their own state; prefer the typed functions above. */
    fun sendCommand(payloadJson: String) {
        state.sendTransient(payloadJson)
    }

    private fun publish() {
        _mode.value = state.mode
        _showing3d.value = state.hasContent
    }

    private fun sendNow(payloadJson: String) {
        val cls = unityPlayerClass ?: return
        runCatching {
            val m = cls.getMethod("UnitySendMessage", String::class.java, String::class.java, String::class.java)
            m.invoke(null, UnityBridgeProtocol.HOST_OBJECT, UnityBridgeProtocol.DISPATCH_METHOD, payloadJson)
        }
    }

    private fun resumePlayer() {
        // Unity 6 UnityPlayerForActivityOrService exposes resume(); older players had onResume().
        if (!invokeNoArg("resume")) invokeNoArg("onResume")
    }

    private fun focusPlayer(hasFocus: Boolean) {
        val inst = unityPlayerInstance ?: return
        runCatching {
            inst.javaClass.getMethod("windowFocusChanged", Boolean::class.javaPrimitiveType)
                .invoke(inst, hasFocus)
        }
    }

    private fun invokeNoArg(methodName: String): Boolean {
        val inst = unityPlayerInstance ?: return false
        return runCatching { inst.javaClass.getMethod(methodName).invoke(inst) }.isSuccess
    }
}
