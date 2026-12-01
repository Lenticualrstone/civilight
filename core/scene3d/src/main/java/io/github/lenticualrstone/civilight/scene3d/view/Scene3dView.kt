package io.github.lenticualrstone.civilight.scene3d.view

import android.content.Context
import android.graphics.SurfaceTexture
import android.view.TextureView
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.github.lenticualrstone.civilight.scene3d.camera.CameraMode
import io.github.lenticualrstone.civilight.scene3d.camera.OrbitCamera
import io.github.lenticualrstone.civilight.scene3d.gl.Scene3dEngine
import io.github.lenticualrstone.civilight.scene3d.gl.ViewHandle
import io.github.lenticualrstone.civilight.scene3d.render.RenderBudget
import io.github.lenticualrstone.civilight.scene3d.render.SurfaceKind
import io.github.lenticualrstone.civilight.scene3d.scene.BackdropColors
import io.github.lenticualrstone.civilight.scene3d.scene.Environment
import io.github.lenticualrstone.civilight.scene3d.scene.Scene

/** A view's state. The caller draws the existing cover while not [READY], and keeps it on [FAILED] (plan 7 "실패 처리"). */
enum class Scene3dStatus { LOADING, READY, FAILED }

/** Kinds of 3D surface (plan 7 "표면"). */
enum class Scene3dSurface {
    /** Opaque, full scene with its own sky (work-detail hero, place hero). */
    HERO,
    /** Transparent library card: no sky, premultiplied alpha over [Scene3dBackdrop]. */
    CARD,
}

/**
 * A 3D view of [scene] in a `TextureView` (plan 7: blends with Compose layers and can be recorded by the glass
 * blur, unlike `SurfaceView`).
 *
 * - Renders only on change; [live] renders every frame (max 60 fps; one live view at a time is the caller's rule).
 * - [camera] input: ORBIT takes horizontal drags only (vertical drags stay with the page scroll; no pinch), TILT
 *   follows the pointer without consuming it, so lists still scroll. Taps go to [onTap].
 * - [tilt] gives device tilt (x, y in −1..1) for a live TILT card.
 * - [onTap] gets the tap in NDC (−1..1, y up); pass it to `Biome.tap` through `Scene3dEngine.runOnRenderThread`.
 * - [onStatus] reports LOADING → READY, or FAILED (no GL, shader or FBO failure): then draw the cover.
 */
@Composable
fun Scene3dView(
    scene: Scene?,
    camera: OrbitCamera,
    modifier: Modifier = Modifier,
    surface: Scene3dSurface = Scene3dSurface.HERO,
    live: Boolean = false,
    exposure: Float = 1f,
    bloom: Float = 1f,
    backdrop: BackdropColors? = null,
    tilt: (() -> FloatArray?)? = null,
    onTap: ((ndcX: Float, ndcY: Float) -> Unit)? = null,
    onStatus: (Scene3dStatus) -> Unit = {},
) {
    val transparent = surface == Scene3dSurface.CARD
    val kind = if (transparent) SurfaceKind.CARD else SurfaceKind.HERO
    Scene3dHost(scene, camera, modifier, kind, transparent, live, exposure, bloom, backdrop, tilt, onTap, onStatus, input = true)
}

/**
 * The library's one global background (plan 7 "전역 배경"): the engine backdrop gradient from [colors], drawn once
 * per size or colour change, behind transparent [Scene3dView] cards.
 */
@Composable
fun Scene3dBackdrop(colors: BackdropColors, modifier: Modifier = Modifier, onStatus: (Scene3dStatus) -> Unit = {}) {
    val scene = remember { Scene() }
    SideEffect {
        Scene3dEngine.post { scene.setEnvironment(Environment(skyTop = colors.skyTop, skyHorizon = colors.skyHorizon, ground = colors.ground)) }
    }
    // level camera looking at the horizon; only the gradient is drawn
    val camera = remember { OrbitCamera(target = doubleArrayOf(0.0, 0.0, 0.0), yaw = 0.0, pitch = 0.08, distance = 1.0, mode = CameraMode.STATIC, deviceTilt = false) }
    Scene3dHost(scene, camera, modifier, SurfaceKind.BACKDROP, false, false, 1f, 0f, null, null, null, onStatus, input = false)
}

@Composable
private fun Scene3dHost(
    scene: Scene?,
    camera: OrbitCamera,
    modifier: Modifier,
    kind: SurfaceKind,
    transparent: Boolean,
    live: Boolean,
    exposure: Float,
    bloom: Float,
    backdrop: BackdropColors?,
    tilt: (() -> FloatArray?)?,
    onTap: ((ndcX: Float, ndcY: Float) -> Unit)?,
    onStatus: (Scene3dStatus) -> Unit,
    input: Boolean,
) {
    val context = LocalContext.current
    val handle = remember(kind, transparent) { ViewHandle(kind, transparent) }
    val status by rememberUpdatedState(onStatus)
    val tap by rememberUpdatedState(onTap)

    DisposableEffect(handle) {
        Scene3dEngine.init(context)
        Scene3dEngine.addView(handle)
        onDispose { Scene3dEngine.removeView(handle) }
    }
    LaunchedEffect(handle) { handle.status.collect { status(it) } }
    LaunchedEffect(handle, scene) { Scene3dEngine.setScene(handle, scene) }
    SideEffect {
        Scene3dEngine.post {
            handle.camera = camera; handle.live = live; handle.exposure = exposure; handle.bloom = bloom
            handle.backdrop = backdrop; handle.tilt = tilt
            Scene3dEngine.requestFrame()
        }
    }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, handle) {
        val obs = LifecycleEventObserver { _, e ->
            when (e) {
                Lifecycle.Event.ON_PAUSE -> Scene3dEngine.post { handle.paused = true }
                Lifecycle.Event.ON_RESUME -> Scene3dEngine.post { handle.paused = false; Scene3dEngine.requestFrame() }
                else -> Unit
            }
        }
        lifecycle.addObserver(obs)
        onDispose { lifecycle.removeObserver(obs) }
    }

    var inputModifier: Modifier = Modifier
    if (input) {
        inputModifier = when (camera.mode) {
            CameraMode.ORBIT -> Modifier.pointerInput(camera) {
                detectHorizontalDragGestures(
                    onDragStart = { o -> val w = size.width.toDouble(); val h = size.height.toDouble(); Scene3dEngine.post { camera.pointerDown(0, o.x.toDouble(), o.y.toDouble(), w, h, System.currentTimeMillis()); Scene3dEngine.requestFrame() } },
                    onDragEnd = { Scene3dEngine.post { camera.pointerUp(0, 1e6, 1e6, System.currentTimeMillis(), cancel = true); Scene3dEngine.requestFrame() } },
                    onDragCancel = { Scene3dEngine.post { camera.pointerUp(0, 1e6, 1e6, System.currentTimeMillis(), cancel = true); Scene3dEngine.requestFrame() } },
                ) { change, _ ->
                    change.consume()
                    val p = change.position; val w = size.width.toDouble(); val h = size.height.toDouble()
                    Scene3dEngine.post { camera.pointerMove(0, p.x.toDouble(), p.y.toDouble(), w, h); Scene3dEngine.requestFrame() }
                }
            }
            CameraMode.TILT -> Modifier.pointerInput(camera) {
                awaitPointerEventScope {
                    while (true) {
                        val e = awaitPointerEvent(PointerEventPass.Initial)
                        val c = e.changes.firstOrNull() ?: continue
                        val w = size.width.toDouble(); val h = size.height.toDouble()
                        val x = c.position.x.toDouble(); val y = c.position.y.toDouble(); val id = c.id.value.toInt()
                        val t = System.currentTimeMillis()
                        when (e.type) {
                            PointerEventType.Press -> Scene3dEngine.post { camera.pointerDown(id, x, y, w, h, t) }
                            PointerEventType.Move -> Scene3dEngine.post { camera.pointerMove(id, x, y, w, h) }
                            PointerEventType.Release, PointerEventType.Exit -> Scene3dEngine.post { camera.pointerUp(id, x, y, t, cancel = true) }
                            else -> Unit
                        }
                        Scene3dEngine.post { Scene3dEngine.requestFrame() }
                    }
                }
            }
            CameraMode.STATIC -> Modifier
        }
        if (onTap != null) inputModifier = inputModifier.pointerInput(Unit) { detectTapGestures { o -> tap?.invoke(o.x / size.width * 2f - 1f, 1f - o.y / size.height * 2f) } }
    }

    Box(modifier.then(inputModifier)) {
        AndroidView(
            factory = { ctx -> makeTexture(ctx, handle) },
            modifier = Modifier.matchParentSize(),
        )
    }
}

private fun makeTexture(ctx: Context, handle: ViewHandle): TextureView {
    val density = ctx.resources.displayMetrics.density
    return TextureView(ctx).apply {
        isOpaque = !handle.transparent
        surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            private fun internal(st: SurfaceTexture, w: Int, h: Int): Pair<Int, Int> {
                val (iw, ih) = RenderBudget.internalSize(w, h, density)
                st.setDefaultBufferSize(iw, ih) // TextureView scales the buffer to the view
                return iw to ih
            }
            override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) {
                val (iw, ih) = internal(st, w, h)
                Scene3dEngine.surfaceAvailable(handle, st, iw, ih)
            }
            override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) {
                val (iw, ih) = internal(st, w, h)
                Scene3dEngine.surfaceResized(handle, iw, ih)
            }
            override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
                Scene3dEngine.surfaceDestroyed(handle)
                return true
            }
            override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}
        }
    }
}

