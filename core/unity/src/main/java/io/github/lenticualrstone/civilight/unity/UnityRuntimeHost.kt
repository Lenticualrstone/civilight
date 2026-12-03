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
    /** No 3D (no WebGPU in this WebView, or the GPU stopped): Compose renders the 2D stand-in cards. */
    FALLBACK,
    /** The 3D WebView exists; [UnityRuntimeHost.ready] says when its page can draw. */
    LIVE,
}

/**
 * Process-singleton host of the app's 3D layer.
 *
 * 0.11.0: the 3D is the web prototype's own engine (`assets/scene3d/engine.js`, WebGPU) in one WebView that sits
 * under the Compose UI (`docs/spec/webview-3d.md`). The page takes the same JSON commands the Unity player took
 * ([UnityBridgeProtocol]), so the state controller, the library slots and the tune sheet did not change. The names
 * still say "Unity" to keep this change small.
 */
object UnityRuntimeHost {
    private const val TAG = "Civilight3D"

    private val _availability = MutableStateFlow(UnityAvailability.FALLBACK)
    val availability: StateFlow<UnityAvailability> = _availability.asStateFlow()

    private val _mode = MutableStateFlow(UnityRenderMode.IDLE)
    val mode: StateFlow<UnityRenderMode> = _mode.asStateFlow()

    private val _ready = MutableStateFlow(false)

    /** The page reported `OnReady`: commands reach it and it draws what is asked. */
    val ready: StateFlow<Boolean> = _ready.asStateFlow()

    private val _diagnostic = MutableStateFlow<String?>(null)

    /** Short boot/fallback diagnostic note shown on fallback cards when 3D is not ready. */
    val diagnostic: StateFlow<String?> = _diagnostic.asStateFlow()

    private val _showing3d = MutableStateFlow(false)

    /** Something 3D (hero, grid or backdrop) is wanted right now. */
    val showing3d: StateFlow<Boolean> = _showing3d.asStateFlow()

    private var webView: Scene3dWebView? = null

    /** Activity lifecycle as last reported by MainActivity, so a view created later can catch up. */
    @Volatile private var activityResumed = false

    /** Set once the page said WebGPU is missing or the GPU stopped: the 2D cards stay for this process. */
    @Volatile private var fatal = false

    /** Desired 3D state; replayed to the page when it reports `OnReady`. */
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

    /**
     * The single 3D WebView for embedding in Compose (created on first call, main thread). Null after a fatal error
     * (no WebGPU), so the 2D cards stay.
     */
    fun obtainPlayerView(activity: Activity): View? {
        if (fatal) return null
        webView?.let { return it }
        return runCatching {
            Scene3dWebView(activity, onEvent = UnityBridgeCallback::onUnityEvent).also { view ->
                webView = view
                _availability.value = UnityAvailability.LIVE
                _diagnostic.value = "3D 준비 중"
                if (!activityResumed) view.onPause()
                view.loadHost()
                android.util.Log.i(TAG, "3D WebView created")
            }
        }.onFailure { err ->
            _availability.value = UnityAvailability.FALLBACK
            _diagnostic.value = "FALLBACK (${err.javaClass.simpleName}: ${err.message ?: "WebView"})"
            android.util.Log.e(TAG, "3D WebView init failed", err)
        }.getOrNull()
    }

    fun onResume() {
        activityResumed = true
        webView?.onResume()
        state.setPaused(false)
    }

    fun onPause() {
        activityResumed = false
        state.setPaused(true)
        webView?.onPause()
    }

    @Suppress("UNUSED_PARAMETER")
    fun onWindowFocusChanged(hasFocus: Boolean) = Unit

    /** The page follows its own size (fold / unfold); nothing to forward. */
    @Suppress("UNUSED_PARAMETER")
    fun onConfigurationChanged(newConfig: Configuration) = Unit

    fun onDestroy() {
        webView?.let { (it.parent as? android.view.ViewGroup)?.removeView(it); it.destroy() }
        webView = null
        state.onPlayerGone()
        state.clearAll()
        _ready.value = false
        _showing3d.value = false
        _availability.value = UnityAvailability.FALLBACK
        _mode.value = UnityRenderMode.IDLE
    }

    fun onViewAttached() {
        if (activityResumed) webView?.onResume()
    }

    /** Called by [UnityBridgeCallback] when the page reports `OnReady`: replays the desired state. */
    internal fun onUnityReady() {
        if (fatal) return
        _diagnostic.value = null
        android.util.Log.i(TAG, "3D page ready")
        state.onReady()
        _ready.value = true
    }

    /** [fatal]: no WebGPU or the GPU stopped, so the 2D cards come back for good; else only logged. */
    internal fun onUnityError(message: String, fatal: Boolean = false) {
        android.util.Log.e(TAG, "3D error: $message")
        if (!fatal) return
        this.fatal = true
        mainHandler.post {
            state.onPlayerGone()
            _ready.value = false
            _availability.value = UnityAvailability.FALLBACK
            _diagnostic.value = message
            webView?.let { (it.parent as? android.view.ViewGroup)?.removeView(it); it.destroy() }
            webView = null
        }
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

    /** Any thread (the page's ready callback arrives on the WebView's bridge thread); delivered in order on main. */
    private fun sendNow(payloadJson: String) {
        mainHandler.post { webView?.dispatch(payloadJson) }
    }
}
