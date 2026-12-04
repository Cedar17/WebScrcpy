plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// versionCode follows the number of commits, so every build is installable as
// an update of the previous one.
fun gitVersionCode(): Int {
    return try {
        val shallow = ProcessBuilder("git", "rev-parse", "--is-shallow-repository")
            .directory(project.rootDir).start()
        val shallowOutput = shallow.inputStream.bufferedReader().readText().trim()
        check(shallow.waitFor() == 0 && shallowOutput == "false") { "Full Git history required for versionCode" }
        val proc = ProcessBuilder("git", "rev-list", "--count", "HEAD")
            .directory(project.rootDir)
            .redirectErrorStream(true)
            .start()
        val text = proc.inputStream.bufferedReader().readText().trim()
        proc.waitFor()
        check(proc.exitValue() == 0) { "git rev-list failed" }
        text.toIntOrNull()?.takeIf { it > 0 } ?: error("Invalid Git version code")
    } catch (e: Exception) {
        throw GradleException("Cannot derive versionCode from Git history", e)
    }
}

// Optional distribution signing (a fixed keystore passed by CI through the
// environment, so consecutive builds can update each other). Without it the
// regular debug signature is used.
val distributionKeystore: File? = System.getenv("WEBSCRCPY_KEYSTORE")
    ?.takeIf { it.isNotBlank() }
    ?.let { file(it) }
    ?.takeIf { it.isFile }

android {
    namespace = "io.github.cedar17.webscrcpy"
    compileSdk = 34

    defaultConfig {
        applicationId = "io.github.cedar17.webscrcpy"
        minSdk = 26
        targetSdk = 34
        versionCode = gitVersionCode()
        versionName = "1.5.0"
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
