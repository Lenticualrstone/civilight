package io.github.lenticualrstone.civilight.unity

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.view.MotionEvent
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.IOException

/**
 * The WebView that draws all 3D (`assets/scene3d/host.html` + the prototype engine).
 *
 * Pages are served from the app's assets under an https origin, because WebGPU needs a secure context (file:// is
 * not one). Nothing outside that origin is loaded or navigated to. The view never takes touches itself: it lies under
 * the Compose UI, and the hero's pointers are forwarded as `pointer` commands ([UnityRuntimeHost.sendPointer]).
 */
@SuppressLint("SetJavaScriptEnabled", "ViewConstructor")
internal class Scene3dWebView(
    context: Context,
    private val onEvent: (eventName: String, payloadJson: String) -> Unit,
) : WebView(context) {

    init {
        setBackgroundColor(Color.TRANSPARENT)
        isFocusable = false
        isFocusableInTouchMode = false
        isClickable = false
        isLongClickable = false
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        overScrollMode = OVER_SCROLL_NEVER
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        with(settings) {
            javaScriptEnabled = true
            domStorageEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            mediaPlaybackRequiresUserGesture = true
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            setGeolocationEnabled(false)
        }
        addJavascriptInterface(Bridge(), BRIDGE_NAME)
        webViewClient = AssetClient(context) { onEvent("OnError", """{"message":"3D 렌더러 종료","fatal":true}""") }
    }

    fun loadHost() = loadUrl(ORIGIN + HOST_PATH)

    /** One command from [UnityBridgeProtocol]; main thread. */
    fun dispatch(payloadJson: String) {
        evaluateJavascript("window.civ&&window.civ.dispatch(${JSONObject.quote(payloadJson)})", null)
    }

    // Input reaches the 3D only as forwarded commands; a touch that falls through the Compose UI is not ours.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent?): Boolean = false
    override fun dispatchTouchEvent(event: MotionEvent?): Boolean = false
    override fun onGenericMotionEvent(event: MotionEvent?): Boolean = false

    /** Called by the page (a WebView binder thread). Only our own asset pages are ever loaded. */
    private inner class Bridge {
        @JavascriptInterface
        fun post(eventName: String?, payloadJson: String?) {
            if (eventName.isNullOrEmpty()) return
            onEvent(eventName, payloadJson ?: "{}")
        }
    }

    private class AssetClient(private val context: Context, private val onGone: () -> Unit) : WebViewClient() {
        /** The page's renderer died (out of memory, GPU crash): never take the app down with it; 2D cards return. */
        override fun onRenderProcessGone(view: WebView?, detail: android.webkit.RenderProcessGoneDetail?): Boolean {
            onGone()
            return true
        }

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean =
            request?.url?.toString()?.startsWith(ORIGIN) != true

        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
            val url = request?.url ?: return null
            if (!url.toString().startsWith(ORIGIN)) return blocked()
            val path = assetPath(url.path) ?: return notFound()
            return try {
                WebResourceResponse(mimeOf(path), "utf-8", context.assets.open(path)).apply {
                    responseHeaders = mapOf("Cache-Control" to "no-cache")
                }
            } catch (_: IOException) {
                notFound()
            }
        }

        private fun notFound() = WebResourceResponse("text/plain", "utf-8", null).apply { setStatusCodeAndReasonPhrase(404, "Not Found") }
        private fun blocked() = WebResourceResponse("text/plain", "utf-8", null).apply { setStatusCodeAndReasonPhrase(403, "Forbidden") }
    }

    companion object {
        const val ORIGIN = "https://appassets.androidplatform.net/"
        const val HOST_PATH = "scene3d/host.html"
        private const val BRIDGE_NAME = "CivBridge"

        /** `/scene3d/scenes/coast.js` → `scene3d/scenes/coast.js`; only the 3D folder and the tune manifest are served. */
        internal fun assetPath(urlPath: String?): String? {
            val p = urlPath?.removePrefix("/") ?: return null
            if (p.isEmpty() || p.contains("..") || p.contains('\\')) return null
            return if (p.startsWith("scene3d/") || p == BiomeTuneManifest.ASSET) p else null
        }

        internal fun mimeOf(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "json" -> "application/json"
            "css" -> "text/css"
            "png" -> "image/png"
            "webp" -> "image/webp"
            else -> "application/octet-stream"
        }
    }
}
