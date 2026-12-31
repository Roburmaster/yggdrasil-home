import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Signing details live outside version control, in "signing" or the folder WALLPANEL_SIGNING points to.
// Without them the release build is unsigned.
val signingFolder = System.getenv("WALLPANEL_SIGNING")?.let(::file) ?: rootProject.file("signing")
val signing = Properties().apply {
    signingFolder.resolve("keystore.properties").takeIf { it.exists() }?.inputStream()?.use { load(it) }
}

android {
    namespace = "no.yggdrasil.wallpanel"
    compileSdk = 35

    defaultConfig {
        applicationId = "no.yggdrasil.wallpanel"
        minSdk = 30
        // A higher target only adds background restrictions. Android 16 needs 34 to update without asking.
        targetSdk = 33
        // The properties are for testing an update.
        versionCode = (findProperty("panelVersionCode") as String?)?.toInt() ?: 9
        versionName = findProperty("panelVersionName") as String? ?: "0.2.1"
    }

    signingConfigs {
        if (signing.isNotEmpty()) create("panel") {
            storeFile = signingFolder.resolve(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("storePassword")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("panel")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    buildFeatures { buildConfig = true }

    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.all {
            it.maxHeapSize = "2g"
            it.maxParallelForks = 3
            // Android's TLS library reads this field. Only needed on a PC.
            it.jvmArgs("--add-opens=java.base/java.net=ALL-UNNAMED")
        }
    }
    lint {
        // Sideloaded only, never on Google Play.
        disable += setOf("ExpiredTargetSdkVersion", "OldTargetApi", "GradleDependency", "AndroidGradlePluginVersion", "AppBundleLocaleChanges", "Typos")
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.zxing:core:3.5.3")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core:1.6.1")
}
