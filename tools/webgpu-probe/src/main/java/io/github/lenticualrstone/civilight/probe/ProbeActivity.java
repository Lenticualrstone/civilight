package io.github.lenticualrstone.civilight.probe;

import android.app.Activity;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/**
 * One full-screen WebView that serves the 3D prototype from assets under an https origin
 * (WebGPU needs a secure context; file:// is not one). Every page gets an fps overlay injected.
 */
public class ProbeActivity extends Activity {
    static final String ORIGIN = "https://appassets.androidplatform.net/";
    static final String LAUNCHER = ORIGIN + "launcher.html";

    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView.setWebContentsDebuggingEnabled(true); // chrome://inspect from a computer, if needed
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "Probe");
        web.setWebViewClient(new AssetClient());
        setContentView(web);
        web.loadUrl(LAUNCHER);
        // Android 16+ (target 36+) no longer routes back through onBackPressed: register a callback.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                () -> { if (web.canGoBack()) web.goBack(); else finish(); });
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onPause() { web.onPause(); super.onPause(); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    /** Read-only info for the launcher page. Only our own asset pages are ever loaded. */
    class Bridge {
        @JavascriptInterface
        public String webViewVersion() {
            PackageInfo p = WebView.getCurrentWebViewPackage();
            return p == null ? "?" : p.packageName + " " + p.versionName;
        }

        @JavascriptInterface
        public String device() {
            return Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")";
        }

        @JavascriptInterface
        public String pages() {
            JSONArray out = new JSONArray();
            try {
                String[] names = getAssets().list("proto");
                if (names != null) {
                    Arrays.sort(names);
                    for (String n : names) if (n.endsWith(".html")) out.put(n);
                }
            } catch (IOException ignored) { }
            return out.toString();
        }
    }

    class AssetClient extends WebViewClient {
        private final Map<String, String> mime = new HashMap<>();
        {
            mime.put("html", "text/html");
            mime.put("js", "text/javascript");
            mime.put("mjs", "text/javascript");
            mime.put("json", "application/json");
            mime.put("css", "text/css");
            mime.put("wgsl", "text/plain");
            mime.put("png", "image/png");
            mime.put("jpg", "image/jpeg");
            mime.put("webp", "image/webp");
            mime.put("svg", "image/svg+xml");
            mime.put("glb", "model/gltf-binary");
            mime.put("bin", "application/octet-stream");
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // stay inside our own origin; nothing external is opened
            return !request.getUrl().toString().startsWith(ORIGIN);
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (!url.startsWith(ORIGIN)) return null;
            String path = request.getUrl().getPath();
            if (path == null || path.equals("/")) path = "/launcher.html";
            path = path.substring(1);
            if (path.contains("..")) return notFound();
            int dot = path.lastIndexOf('.');
            String ext = dot < 0 ? "" : path.substring(dot + 1);
            String type = mime.containsKey(ext) ? mime.get(ext) : "application/octet-stream";
            try {
                InputStream in = getAssets().open(path);
                WebResourceResponse r = new WebResourceResponse(type, "utf-8", in);
                Map<String, String> h = new HashMap<>();
                h.put("Cache-Control", "no-cache");
                h.put("Access-Control-Allow-Origin", "*");
                r.setResponseHeaders(h);
                return r;
            } catch (IOException e) {
                return notFound();
            }
        }

        private WebResourceResponse notFound() {
            WebResourceResponse r = new WebResourceResponse("text/plain", "utf-8", null);
            r.setStatusCodeAndReasonPhrase(404, "Not Found");
            return r;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (url.startsWith(ORIGIN + "proto/")) view.evaluateJavascript(FPS_OVERLAY, null);
        }
    }

    /** Small overlay: average fps over the last second, slowest frame, canvas size. Tap it to hide. */
    static final String FPS_OVERLAY =
        "(function(){if(window.__probeFps)return;window.__probeFps=1;" +
        "var d=document.createElement('div');d.style.cssText='position:fixed;right:8px;top:8px;z-index:99999;" +
        "background:rgba(0,0,0,.72);color:#9f9;font:12px/1.35 monospace;padding:6px 8px;border-radius:8px;white-space:pre;';" +
        "d.onclick=function(){d.style.display='none'};document.body.appendChild(d);" +
        "var n=0,t0=performance.now(),last=t0,worst=0,hist=[];" +
        "function f(t){n++;var dt=t-last;last=t;if(dt>worst)worst=dt;" +
        "if(t-t0>=1000){var fps=n*1000/(t-t0);hist.push(fps);if(hist.length>10)hist.shift();" +
        "var mn=Math.min.apply(null,hist);var c=document.querySelector('canvas');" +
        "d.textContent='fps '+fps.toFixed(1)+'  (10초 최저 '+mn.toFixed(1)+')\\n가장 느린 프레임 '+worst.toFixed(0)+' ms'+" +
        "'\\nWebGPU '+(navigator.gpu?'있음':'없음')+'  dpr '+devicePixelRatio.toFixed(2)+" +
        "(c?'\\ncanvas '+c.width+'×'+c.height:'');n=0;t0=t;worst=0;}" +
        "requestAnimationFrame(f);}requestAnimationFrame(f);})();";
}
