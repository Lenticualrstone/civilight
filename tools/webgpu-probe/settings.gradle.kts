// Standalone probe app: is the 3D prototype (WebGPU) usable inside Android System WebView?
// Not part of the main build. Build: ./gradlew -p tools/webgpu-probe assembleDebug (from the repo root).
pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositories { google(); mavenCentral() }
}
rootProject.name = "webgpu-probe"
