# Feature entry points are looked up by name (shell/FeatureRegistry, ui/feature/FeatureContract).
-keep class io.github.lenticualrstone.civilight.feature.**.*Entries {
    public static *** *Entries(...);
}

# Routes and sheet keys are saved and restored by class name (Navigation3 NavKeySerializer,
# RouteCodec), so their classes, companions and serializers must survive R8 shrinking.
-keep class * implements androidx.navigation3.runtime.NavKey {
    public static ** INSTANCE;
    public static ** Companion;
    public final kotlinx.serialization.KSerializer serializer(...);
}
-keep class * implements io.github.lenticualrstone.civilight.navigation.SheetKey {
    *;
}
-keep class * implements androidx.navigation3.runtime.NavKey$Companion {
    public final kotlinx.serialization.KSerializer serializer(...);
}
-keep class io.github.lenticualrstone.civilight.**$Companion {
    public final kotlinx.serialization.KSerializer serializer(...);
}
-keep class **$$serializer { *; }

# (0.8.1) Preserve Sherpa-ONNX JNI callbacks & ONNX Runtime native classes under R8
-keep class com.k2fsa.sherpa.onnx.** { *; }
-dontwarn com.k2fsa.sherpa.onnx.**

# (0.9.0) Preserve ONNX Runtime Java/JNI bridge & optional Commons Compress codecs under R8 Full Mode
-keep class ai.onnxruntime.** { *; }
-dontwarn ai.onnxruntime.**
-dontwarn org.apache.commons.compress.**
-dontwarn org.tukaani.xz.**
-dontwarn com.github.luben.zstd.**
-dontwarn org.brotli.**

# (0.8.1) Preserve Google ML Kit GenAI, Subject Segmentation, MlKitInitProvider & ComponentRegistrars under AGP 9 R8 Full Mode
-keep class * implements com.google.firebase.components.ComponentRegistrar {
    public <init>();
    public java.util.List getComponents();
}
-keep class com.google.mlkit.** { *; }
-keep class com.google.firebase.components.** { *; }
-keep class com.google.android.datatransport.** { *; }
-dontwarn com.google.mlkit.**
-dontwarn com.google.android.gms.mlkit.**
-dontwarn com.google.firebase.**
