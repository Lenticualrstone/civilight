package io.github.lenticualrstone.civilight.unity

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import android.os.Handler
import android.os.Looper
import android.view.View
import io.github.lenticualrstone.civilight.model.project.BiomeTune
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

    private val _diagnostic = MutableStateFlow<String?>(null)

    /** Short boot/fallback diagnostic note shown on fallback cards when Unity is not ready. */
    val diagnostic: StateFlow<String?> = _diagnostic.asStateFlow()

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

    /** About 30 sends a second while a slider is dragged. */
    private const val TUNE_INTERVAL_MS = 33L

    private val mainHandler by lazy { Handler(Looper.getMainLooper()) }
    private val tuneThrottle = TuneThrottle(
        intervalMs = TUNE_INTERVAL_MS,
        now = { android.os.SystemClock.uptimeMillis() },
        schedule = { delayMs, run -> mainHandler.postDelayed(run, delayMs) },
        sink = { target, tune -> state.previewTune(target, tune) },
    )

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
                val view = (runCatching { implCls.getMethod("getFrameLayout").invoke(inst) }.getOrNull() as? View)
                    ?: (inst as? View)
                    ?: (runCatching { implCls.getMethod("getView").invoke(inst) }.getOrNull() as? View)
                if (view != null) {
                    (view.parent as? android.view.ViewGroup)?.removeView(view)
                    unityPlayerInstance = inst
                    unityPlayerClass = baseCls
                    unityPlayerView = view
                    _availability.value = UnityAvailability.LIVE
                    _diagnostic.value = "LIVE (waiting OnReady)"
                    android.util.Log.i("CivilightUnity", "Unity player created: ${implCls.simpleName}, view=${view.javaClass.name}")
                    if (activityResumed) resumePlayer()
                    if (windowFocused) focusPlayer(true)
                } else {
                    _availability.value = UnityAvailability.FALLBACK
                    _diagnostic.value = "FALLBACK (no player view)"
                    android.util.Log.e("CivilightUnity", "Unity player created but no View found on ${implCls.name}")
                }
            }.onFailure { err ->
                _availability.value = UnityAvailability.FALLBACK
                _diagnostic.value = "FALLBACK (${err.javaClass.simpleName}: ${err.message ?: "init failed"})"
                android.util.Log.e("CivilightUnity", "Unity player init failed", err)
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

    fun onViewAttached() {
        if (unityPlayerInstance == null) return
        if (activityResumed) resumePlayer()
        if (windowFocused) focusPlayer(true)
    }

    /** Called by [UnityBridgeCallback] when Unity's `CivilightHost` reports `OnReady`: replays the desired state. */
    internal fun onUnityReady() {
        _diagnostic.value = null
        android.util.Log.i("CivilightUnity", "Unity OnReady received")
        state.onReady()
        _ready.value = true
    }

    internal fun onUnityError(message: String) {
        _diagnostic.value = "ERROR ($message)"
        android.util.Log.e("CivilightUnity", "Unity error: $message")
    }

    /** [tune] = the stored `고급` options of the image shown; a later call with another tune applies it live. */
    fun showHero(biomeId: String, tune: BiomeTune? = null) {
        state.showHero(biomeId, tune)
        publish()
    }

    /**
     * Live tune while the `고급` sliders move (`{"type":"setTune",…}`): [target] is [UnityTargets.HERO] or a grid slot
     * id. At most one send per [TUNE_INTERVAL_MS] and target, the last value always goes out. The live tune stays over
     * the target's stored one until [endTune].
     */
    fun setTune(target: String, tune: BiomeTune?) {
        tuneThrottle.offer(target, tune ?: BiomeTune())
    }

    /** The sliders are done (sheet closed): [target] shows its stored tune again. */
    fun endTune(target: String) {
        tuneThrottle.drop(target)
        state.endPreview(target)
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

    /** One already-encoded pointer event ([UnityBridgeProtocol.pointer]); never queued. */
    fun sendPointer(payload: String) {
        state.sendTransient(payload)
    }

    fun sendDeviceTilt(gammaDeg: Float, betaDeg: Float) {
        state.sendTransient(UnityBridgeProtocol.deviceTilt(gammaDeg, betaDeg))
    }

    /** Everything off (hero, grid, backdrop): Unity stops rendering. */
    fun clear() {
        state.clearAll()
        publish()
    }

    /** `<biomeId>.png`, or `<biomeId>-<tune hash>.png` so a tuned image never shows the untuned thumbnail. */
    fun snapshotFile(context: Context, biomeId: String, tune: BiomeTune? = null): File {
        val dir = File(context.cacheDir, "unity-biome-snapshots")
        if (!dir.exists()) dir.mkdirs()
        return File(dir, BiomeTunes.snapshotName(biomeId, tune))
    }

    fun requestSnapshotIfMissing(context: Context, biomeId: String, size: Int = 256, tune: BiomeTune? = null): File {
        val file = snapshotFile(context, biomeId, tune)
        if (!file.exists() && _availability.value == UnityAvailability.LIVE) {
            state.requestSnapshot(biomeId, file.absolutePath, size, tune)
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
