plugins {
    id("com.android.application") version "9.4.1"
}

android {
    namespace = "io.github.lenticualrstone.civilight.probe"
    compileSdk = 37
    defaultConfig {
        applicationId = "io.github.lenticualrstone.civilight.probe"
        minSdk = 29
        targetSdk = 37
        versionCode = 1
        versionName = "0.11.0-probe1"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    // Debug signing is enough: this APK installs next to Civilight (own applicationId) and is thrown away.
}
