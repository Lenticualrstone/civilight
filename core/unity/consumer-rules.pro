# 3D page bridge (Scene3dWebView): the page calls CivBridge.post by name.
-keepclassmembers class io.github.lenticualrstone.civilight.unity.Scene3dWebView$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
