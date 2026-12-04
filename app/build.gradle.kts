plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Optional distribution signing (a fixed keystore passed by CI through the
// environment, so consecutive builds can update each other). Without it the
// regular debug signature is used.
val distributionKeystore: File? = System.getenv("WEBSCRCPY_KEYSTORE")
    ?.takeIf { it.isNotBlank() }
    ?.let { file(it) }
    ?.also { check(it.isFile) { "Signing keystore does not exist: $it" } }

android {
    namespace = "io.github.cedar17.webscrcpy"
    compileSdk = 34

    defaultConfig {
        applicationId = "io.github.cedar17.webscrcpy"
        minSdk = 26
        targetSdk = 34
        versionCode = providers.environmentVariable("WEBSCRCPY_VERSION_CODE").orElse("1").get().toInt()
        versionName = "1.6.0"
        ndk {
            abiFilters += "arm64-v8a"
        }
    }

    signingConfigs {
        val keystore = distributionKeystore
        if (keystore != null) {
            create("distribution") {
                storeFile = keystore
                storePassword = System.getenv("WEBSCRCPY_KEYSTORE_PASSWORD") ?: "webscrcpy"
                keyAlias = System.getenv("WEBSCRCPY_KEY_ALIAS") ?: "webscrcpy"
                keyPassword = System.getenv("WEBSCRCPY_KEY_PASSWORD") ?: "webscrcpy"
                storeType = "PKCS12"
            }
        }
    }

    buildTypes {
        configureEach {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("distribution")
                ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    // The Go binary is shipped as libwebscrcpy.so and must exist as a real file
    // on disk (android:extractNativeLibs) so that it can be copied to
    // /data/local/tmp and executed as root.
    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }

}

dependencies {
    testImplementation("junit:junit:4.13.2")
}
