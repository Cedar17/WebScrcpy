package io.github.cedar17.webscrcpy

import android.content.Context
import android.util.Log
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Small helpers to talk to the su binary.
 *
 * webscrcpy itself needs root on the device: it runs `app_process` to start the
 * scrcpy server and reads the display from there.
 *
 * The very first `su` call makes the root manager (Magisk / KernelSU / APatch)
 * ask the user for permission, so a failed check usually just means "not
 * approved yet" and is simply retried.
 */
object RootShell {

    private const val TAG = "WebScrcpy"

    const val WORK_DIR = "/data/local/tmp/webscrcpy"
    const val REMOTE_BINARY = "$WORK_DIR/webscrcpy"
    const val PROCESS_PATTERN = "^$REMOTE_BINARY( |$)"

    // Absolute paths first: /system/bin is not always part of an app's PATH.
    private val SU_CANDIDATES = listOf(
        "/system/bin/su",
        "/system/xbin/su",
        "/sbin/su",
        "/debug_ramdisk/su",
        "/data/adb/ksu/bin/su",
        "/data/adb/magisk/su",
        "su"
    )

    data class Result(val exitCode: Int, val output: String, val timedOut: Boolean) {
        val ok: Boolean get() = exitCode == 0 && !timedOut
    }

    /** First available su candidate; authorization is checked separately. */
    fun suBinary(): String {
        for (candidate in SU_CANDIDATES) {
            if (!candidate.contains('/')) return candidate
            if (File(candidate).exists()) return candidate
        }
        return "su"
    }

    /** True when `su -c id` reports uid=0(root). */
    fun hasRoot(): Boolean {
        val result = run(listOf("id"), timeoutSeconds = 25)
        val granted = result.ok && result.output.lineSequence().any { it.startsWith("uid=0(") || it.startsWith("uid=0 ") || it == "uid=0" }
        Log.i(
            TAG,
            "root check: su=${suBinary()} exit=${result.exitCode} timedOut=${result.timedOut} " +
                "granted=$granted out=${result.output.take(200).trim()}"
        )
        return granted
    }

    fun shellQuote(value: String): String = "'" + value.replace("'", "'\\''") + "'"

    fun start(command: String): Process = ProcessBuilder(listOf(suBinary(), "-c", command))
        .redirectErrorStream(true).start()

    fun run(command: List<String>, timeoutSeconds: Long = 60): Result {
        val su = suBinary()
        return try {
            val process = start(command.joinToString(" ", transform = ::shellQuote))
            // Drain concurrently: waiting before reading can deadlock on a full pipe.
            val output = java.io.ByteArrayOutputStream()
            val reader = kotlin.concurrent.thread(isDaemon = true, name = "WebScrcpy root output") {
                runCatching {
                    process.inputStream.use { input ->
                        val buffer = ByteArray(4096)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            if (output.size() < 64 * 1024) {
                                output.write(buffer, 0, minOf(count, 64 * 1024 - output.size()))
                            }
                        }
                    }
                }
            }
            val finished = process.waitFor(timeoutSeconds, TimeUnit.SECONDS)
            if (!finished) {
                process.destroyForcibly()
                reader.join(1000)
                Log.w(TAG, "su command timed out: ${command.firstOrNull()}")
                return Result(-1, "Root command timed out", true)
            }
            reader.join(1000)
            if (reader.isAlive) {
                process.inputStream.close()
                return Result(-1, "Root command output did not close", true)
            }
            Result(process.exitValue(), output.toString(Charsets.UTF_8.name()), false)
        } catch (e: Exception) {
            Log.w(TAG, "su command failed ($su): ${e.message}")
            Result(-1, e.message ?: "failed to run su", false)
        }
    }

    /** File name of the webscrcpy binary shipped inside the apk. */
    fun packagedBinary(context: Context): File =
        File(context.applicationInfo.nativeLibraryDir, "libwebscrcpy.so")
}
