package io.github.lenticualrstone.civilight.scene3d.gl

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLSurface
import android.os.Handler
import android.os.HandlerThread
import android.os.PowerManager
import android.util.Log
import android.view.Choreographer
import io.github.lenticualrstone.civilight.scene3d.camera.CameraMode
import io.github.lenticualrstone.civilight.scene3d.camera.OrbitCamera
import io.github.lenticualrstone.civilight.scene3d.render.FrameNeeds
import io.github.lenticualrstone.civilight.scene3d.render.GlFeatures
import io.github.lenticualrstone.civilight.scene3d.render.RenderBudget
import io.github.lenticualrstone.civilight.scene3d.render.RenderTier
import io.github.lenticualrstone.civilight.scene3d.render.SurfaceKind
import io.github.lenticualrstone.civilight.scene3d.render.Thermal
import io.github.lenticualrstone.civilight.scene3d.scene.BackdropColors
import io.github.lenticualrstone.civilight.scene3d.scene.Scene
import io.github.lenticualrstone.civilight.scene3d.scene.ShaderFailure
import io.github.lenticualrstone.civilight.scene3d.view.Scene3dStatus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Whether this device can draw 3D at all (start probe). UNKNOWN until the probe has run. */
enum class GlAvailability { UNKNOWN, AVAILABLE, UNAVAILABLE }

/**
 * One view's state. Fields marked (R) belong to the render thread; the UI thread changes the rest through
 * [Scene3dEngine.post].
 */
internal class ViewHandle(val kind: SurfaceKind, val transparent: Boolean) {
    val status = MutableStateFlow(Scene3dStatus.LOADING)
    // (R) configuration, set by posts from the UI thread
    var scene: Scene? = null
    var camera: OrbitCamera = OrbitCamera()
    var live = false
    var paused = false
    var exposure = 1f
    var bloom = 1f
    var backdrop: BackdropColors? = null
    var tilt: (() -> FloatArray?)? = null
    // (R) surface
    var texture: SurfaceTexture? = null
    var egl: EGLSurface? = null
    var width = 0; var height = 0
    var first = true; var sizeChanged = false
    var seenVersion = -1L
    var lastLiveNs = 0L

    /** (R) Applies a config change; redraws only when something differs. */
    fun configure(camera: OrbitCamera, live: Boolean, exposure: Float, bloom: Float, backdrop: BackdropColors?, tilt: (() -> FloatArray?)?) {
        val changed = camera !== this.camera || exposure != this.exposure || bloom != this.bloom || backdrop != this.backdrop
        this.camera = camera; this.live = live; this.exposure = exposure; this.bloom = bloom
        this.backdrop = backdrop; this.tilt = tilt
        if (changed) seenVersion = -1
    }
}

/**
 * The app-wide 3D engine (plan 7 "GL 컨텍스트"): one EGL context, one render thread `scene3d`, a Choreographer
 * loop that renders only views that need a frame (render on change), thermal and memory reactions, and context-loss
 * recovery. Not wired to any screen yet (7a).
 */
object Scene3dEngine {
    private val thread = HandlerThread("scene3d").also { it.start() }
    internal val handler = Handler(thread.looper)

    private val _availability = MutableStateFlow(GlAvailability.UNKNOWN)
    /** Use it to hide 3D choices on devices without GL (no user-facing text, plan 7 "실패 처리"). */
    val availability: StateFlow<GlAvailability> = _availability.asStateFlow()

    // render-thread state
    private var egl: EglCore? = null
    private var renderer: Renderer? = null
    private var features: GlFeatures = GlFeatures.NONE
    private var started = false
    private val views = ArrayList<ViewHandle>()
    private var time = 0.0
    private var lastNs = 0L
    private var scheduled = false
    @Volatile private var thermal = Thermal.NORMAL
    @Volatile private var lowMemory = false
    /** Set while a card row scrolls: resting cards are not redrawn (plan 7 위험). */
    @Volatile var scrolling: Boolean = false
        set(v) { field = v; if (!v) post { requestFrame() } }

    internal fun post(block: () -> Unit) { handler.post(block) }

    /** Runs [block] on the scene3d render thread (for example `biome.tap(…)` with the camera's matrices). */
    fun runOnRenderThread(block: () -> Unit) { post { block(); requestFrame() } }

    /** Starts the engine and its probe once (idempotent). */
    fun init(context: Context) {
        val app = context.applicationContext
        post {
            if (started) return@post
            started = true
            startGl()
        }
        if (registered) return
        registered = true
        runCatching {
            val pm = app.getSystemService(Context.POWER_SERVICE) as? PowerManager
            pm?.addThermalStatusListener({ handler.post(it) }) { s -> thermal = Thermal.of(s); post { requestFrame() } }
            pm?.let { thermal = Thermal.of(it.currentThermalStatus) }
        }
        app.registerComponentCallbacks(object : ComponentCallbacks2 {
            override fun onTrimMemory(level: Int) {
                @Suppress("DEPRECATION")
                if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) lowMemory = true
                if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) post { trim() }
            }
            override fun onConfigurationChanged(newConfig: Configuration) {}
            @Deprecated("Deprecated in Java") override fun onLowMemory() { lowMemory = true; post { trim() } }
        })
    }
    @Volatile private var registered = false

    private fun startGl() {
        val core = EglCore.create()
        if (core == null) { fail("no ES 3.0 context"); return }
        val f = core.probe()
        val tier = RenderTier.choose(f)
        if (!tier.ok) { core.release(); fail(tier.reason); return }
        val r = Renderer(f, tier)
        if (!r.init()) { r.clear(true); core.release(); fail("engine shaders"); return }
        egl = core; renderer = r; features = f
        Log.i(TAG, "GL ok: ${f.renderer} hdr=${tier.hdr} msaa=${tier.maxMsaa}")
        _availability.value = GlAvailability.AVAILABLE
        for (v in views) attachSurface(v)
        requestFrame()
    }

    private fun fail(reason: String) {
        Log.w(TAG, "3D off: $reason")
        _availability.value = GlAvailability.UNAVAILABLE
        for (v in views) v.status.value = Scene3dStatus.FAILED
    }

    // ── views (render thread) ──
    internal fun addView(v: ViewHandle) = post {
        views.add(v)
        if (_availability.value == GlAvailability.UNAVAILABLE) v.status.value = Scene3dStatus.FAILED
    }

    internal fun removeView(v: ViewHandle) = post {
        views.remove(v)
        detachSurface(v)
        v.scene?.let { releaseIfUnused(it) }
    }

    private fun releaseIfUnused(scene: Scene) {
        if (views.none { it.scene === scene }) {
            renderer?.releaseScene(scene)
            scene.onRelease?.invoke()
        }
    }

    internal fun setScene(v: ViewHandle, scene: Scene?) = post {
        val old = v.scene
        v.scene = scene; v.first = true; v.seenVersion = -1
        if (v.status.value != Scene3dStatus.FAILED || old !== scene) v.status.value = Scene3dStatus.LOADING
        if (_availability.value == GlAvailability.UNAVAILABLE) v.status.value = Scene3dStatus.FAILED
        if (old != null && old !== scene) releaseIfUnused(old)
        requestFrame()
    }

    /** UI thread: the TextureView's buffer is set to the internal size before the EGL surface is made. */
    internal fun surfaceAvailable(v: ViewHandle, st: SurfaceTexture, w: Int, h: Int) = post {
        v.texture = st; v.width = w; v.height = h; v.first = true
        attachSurface(v); requestFrame()
    }

    internal fun surfaceResized(v: ViewHandle, w: Int, h: Int) = post {
        if (w == v.width && h == v.height) return@post
        v.width = w; v.height = h; v.sizeChanged = true
        detachSurface(v); attachSurface(v); requestFrame()
    }

    /** UI thread, from `onSurfaceTextureDestroyed`: destroys the EGL surface synchronously before the texture goes. */
    internal fun surfaceDestroyed(v: ViewHandle) {
        val done = CountDownLatch(1)
        post { detachSurface(v); v.texture = null; done.countDown() }
        done.await(500, TimeUnit.MILLISECONDS)
    }

    private fun attachSurface(v: ViewHandle) {
        val core = egl ?: return
        val st = v.texture ?: return
        if (v.egl != null) return
        v.egl = core.createWindow(st)
        if (v.egl == null) { Log.w(TAG, "window surface failed"); v.status.value = Scene3dStatus.FAILED }
    }

    private fun detachSurface(v: ViewHandle) {
        val s = v.egl ?: return
        egl?.destroySurface(s)
        v.egl = null
    }

    private fun trim() {
        renderer?.let { r ->
            egl?.makeCurrent(null)
            r.dropTargets()
            for (v in views) v.first = true
        }
    }

    // ── loop ──
    internal fun requestFrame() {
        if (scheduled || renderer == null) return
        scheduled = true
        Choreographer.getInstance().postFrameCallback(frame)
    }

    private val frame = Choreographer.FrameCallback { now ->
        scheduled = false
        tick(now)
    }

    private fun tick(now: Long) {
        val r = renderer ?: return
        val core = egl ?: return
        val dt = if (lastNs == 0L) 1.0 / 60 else ((now - lastNs) / 1e9).coerceIn(0.0, 0.1)
        lastNs = now; time += dt
        r.beginFrame()
        val fps = RenderBudget.liveFps(thermal)
        var again = false
        for (v in views.toList()) {
            val scene = v.scene ?: continue
            val surf = v.egl ?: continue
            if (v.status.value == Scene3dStatus.FAILED || v.width <= 0 || v.height <= 0) continue
            val cam = v.camera
            val live = v.live && !v.paused
            val dev = if (live && cam.deviceTilt && cam.mode == CameraMode.TILT) v.tilt?.invoke()?.let { doubleArrayOf(it[0].toDouble(), it[1].toDouble()) } else null
            val moving = cam.update(dt, dev)
            val liveAllowed = fps > 0 && now - v.lastLiveNs >= (1e9 / fps).toLong() - 2_000_000L
            val needs = FrameNeeds(v.first, v.sizeChanged, scene.version != v.seenVersion, moving, live, scene.wantsFrame)
            if (moving || (live && fps > 0) || scene.wantsFrame) again = true
            if (!needs.shouldRender(scrolling, liveAllowed)) continue
            if (live) v.lastLiveNs = now
            if (!core.makeCurrent(surf)) { if (lost()) return; continue }
            val samples = RenderBudget.msaa(v.kind, RenderTier(true, r.hdr, maxMsaa(r)), thermal, lowMemory)
            val job = FrameJob(scene, cam::matrices, v.kind, v.transparent, v.width, v.height, samples, v.exposure, v.bloom, v.backdrop)
            scene.wantsFrame = false
            val ok = try {
                r.render(job, time, dt)
            } catch (e: ShaderFailure) {
                false
            } catch (e: RuntimeException) {
                Log.w(TAG, "scene failed: ${e.message}"); false
            }
            if (!ok) { v.status.value = Scene3dStatus.FAILED; continue }
            when (core.swap(surf)) {
                EGL14.EGL_SUCCESS -> Unit
                EGL14.EGL_CONTEXT_LOST -> { lost(); return }
                else -> { detachSurface(v); attachSurface(v); again = true; continue }
            }
            v.first = false; v.sizeChanged = false; v.seenVersion = scene.version
            if (scene.wantsFrame) again = true // update() asked for one more frame (ripples settling)
            if (v.status.value != Scene3dStatus.READY) v.status.value = Scene3dStatus.READY
        }
        core.makeCurrent(null)
        if (again) requestFrame()
    }

    private fun maxMsaa(r: Renderer): Int = r.maxMsaa

    /** A view came back to the foreground: memory pressure is re-evaluated from scratch. */
    internal fun resumed() { lowMemory = false }

    /** EGL_CONTEXT_LOST: forget every GL name, make a new context, re-attach surfaces, redraw. */
    private fun lost(): Boolean {
        Log.w(TAG, "EGL context lost, rebuilding")
        for (v in views) { v.egl?.let { runCatching { egl?.destroySurface(it) } }; v.egl = null; v.first = true }
        renderer?.clear(false)
        runCatching { egl?.release() }
        egl = null; renderer = null
        startGl()
        return true
    }
}
