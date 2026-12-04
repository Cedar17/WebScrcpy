package io.github.cedar17.webscrcpy

import android.util.Log

internal fun parseHealthPid(reply: String): Int? = reply.removePrefix("WebScrcpy ready ")
    .takeIf { reply.startsWith("WebScrcpy ready ") }
    ?.toIntOrNull()?.takeIf { it > 0 }

/**
 * Shared, in-process state of the WebScrcpy server, read by the activity and
 * written by the service.
 */
object ServerState {

    private const val MAX_LOG_LINES = 500

    @Volatile
    var onChange: (() -> Unit)? = null

    enum class Phase { STOPPED, STARTING, RUNNING, STOPPING, ERROR }

    data class Status(
        val phase: Phase = Phase.STOPPED,
        val error: String? = null,
        val deadline: Long = 0
    ) {
        fun observe(ready: Boolean, now: Long): Status = when {
            phase == Phase.STOPPING -> this
            ready -> if (phase == Phase.RUNNING) this else Status(Phase.RUNNING)
            phase == Phase.RUNNING -> Status()
            phase == Phase.STARTING && now >= deadline ->
                Status(Phase.ERROR, "WebScrcpy HTTP 未就绪，请确认端口 $SERVER_PORT 未被占用")
            else -> this
        }
    }

    // The service's serial executor is the sole writer.
    @Volatile
    var status = Status()
        internal set(value) {
            if (field == value) return
            field = value
            onChange?.invoke()
        }

    private val logLines = ArrayDeque<String>()
    private val logLock = Any()
    private var logRevision = 0L

    fun append(line: String) {
        // Logcat survives an early service exit.
        Log.i("WebScrcpy", line)
        synchronized(logLock) {
            if (logLines.size >= MAX_LOG_LINES) {
                logLines.removeFirst()
            }
            logLines.addLast(line)
            logRevision++
        }
        onChange?.invoke()
    }

    fun logSince(revision: Long): Pair<Long, List<String>>? = synchronized(logLock) {
        if (revision == logRevision) null else logRevision to logLines.toList()
    }

    fun clearLog() {
        synchronized(logLock) {
            logLines.clear()
            logRevision++
        }
        onChange?.invoke()
    }
}
