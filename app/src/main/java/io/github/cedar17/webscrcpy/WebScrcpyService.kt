package io.github.cedar17.webscrcpy

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import java.net.HttpURLConnection
import java.net.URL
import java.net.Proxy
import java.util.concurrent.Executors
import android.os.SystemClock

/**
 * Runs the webscrcpy server (the Go binary shipped as libwebscrcpy.so) as root
 * in the background, so that closing the activity, closing the browser or
 * turning the screen off does not stop the stream.
 */
class WebScrcpyService : Service() {

    // Both operations share the same monotonically increasing ServerState revision.
    private var queuedRevision: Long? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                val current = ServerState.status
                val revision = if (current.phase == ServerState.Phase.STOPPING) current.revision
                    else ServerState.requestStop()
                if (revision != null && queuedRevision != revision) {
                    queuedRevision = revision
                    worker.execute {
                        stopServer(revision)
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelfResult(startId)
                    }
                }
            }
            else -> {
                val current = ServerState.status
                val revision = if (current.phase == ServerState.Phase.STARTING) current.revision
                    else ServerState.requestStart()
                if (revision == null || queuedRevision == revision) return START_NOT_STICKY
                queuedRevision = revision
                // Some Android 15+ ROMs kill this foreground service after promotion.
                // The detached Go server can continue even if the ordinary service is reclaimed.
                if (Build.VERSION.SDK_INT < 35 || intent?.getBooleanExtra(EXTRA_FOREGROUND, false) == true) {
                    startForegroundCompat()
                }
                worker.execute {
                    try {
                        startServer(revision)
                    } catch (t: Throwable) {
                        fail(revision, "启动失败: ${t.javaClass.simpleName}: ${t.message}")
                        Log.e(TAG, "startServer failed", t)
                    }
                }
            }
        }
        return START_NOT_STICKY
    }

    private fun startServer(revision: Long) {
        if (ServerState.status.revision != revision) return
        val prefs = Prefs(this)
        // An already-running instance can outlive the Android Service.
        if (isReady()) {
            ServerState.transition(revision, ServerState.Phase.RUNNING)
            updateNotification()
            return
        }

        val binary = RootShell.packagedBinary(this)
        if (!binary.isFile) {
            fail(revision, "APK 中缺少 WebScrcpy 二进制 (${binary.absolutePath})")
            return
        }

        if (detectRunning()) {
            awaitReady(revision, 5000)
            return
        }
        if (ServerState.status.revision != revision) return

        val remote = RootShell.REMOTE_BINARY
        val pin = prefs.pin
        if (!validPin(pin)) {
            fail(revision, getString(R.string.invalid_pin))
            return
        }
        val command = "mkdir -p '${RootShell.WORK_DIR}' && " +
            "cp -f '${binary.absolutePath}' '$remote' && chmod 755 '$remote' && " +
            "exec '$remote' -host 0.0.0.0 -port $SERVER_PORT -pin $pin"

        ServerState.append("[app] Starting WebScrcpy on port $SERVER_PORT")
        val started = ProcessBuilder(listOf(RootShell.suBinary(), "-c", command))
            .redirectErrorStream(true).start()

        Thread {
            try {
                started.inputStream.bufferedReader().forEachLine { ServerState.append(it) }
            } catch (e: Exception) {
                ServerState.append("[app] log reader stopped: ${e.message}")
            }
            val code = try { started.waitFor() } catch (e: InterruptedException) { -1 }
            // The old process must never overwrite a later start/stop request.
            ServerState.append("[app] WebScrcpy exited with code $code")
        }.apply { isDaemon = true; start() }

        awaitReady(revision, 20000, started)
    }

    private fun awaitReady(revision: Long, timeoutMs: Long, started: Process? = null) {
        val deadline = SystemClock.elapsedRealtime() + timeoutMs
        while (SystemClock.elapsedRealtime() < deadline && ServerState.status.revision == revision) {
            if (isReady()) {
                if (ServerState.transition(revision, ServerState.Phase.RUNNING)) updateNotification()
                return
            }
            if (started != null && !started.isAlive && !detectRunning()) {
                fail(revision, "服务进程提前退出 (exit=${started.exitValue()})")
                return
            }
            Thread.sleep(200)
        }
        fail(revision, "WebScrcpy HTTP 未就绪，请确认端口 $SERVER_PORT 未被占用")
    }

    private fun stopServer(revision: Long) {
        try {
            RootShell.run(listOf("pkill", "-f", RootShell.PROCESS_PATTERN), timeoutSeconds = 20)
            val deadline = SystemClock.elapsedRealtime() + 5000
            while (detectRunning() && SystemClock.elapsedRealtime() < deadline) Thread.sleep(200)
            if (isReady() || detectRunning()) {
                fail(revision, "服务仍在运行，请查看 Root 权限和日志")
            } else {
                ServerState.transition(revision, ServerState.Phase.STOPPED)
                ServerState.append("[app] WebScrcpy stopped")
            }
        } catch (e: Exception) {
            fail(revision, "停止失败: ${e.message}")
        }
    }

    private fun fail(revision: Long, message: String) {
        val observed = ServerState.status
        if (observed.revision != revision) return
        if (observed.phase == ServerState.Phase.STARTING && isReady()) {
            if (ServerState.transition(revision, ServerState.Phase.RUNNING)) updateNotification()
            return
        }
        if (ServerState.transition(revision, ServerState.Phase.ERROR, message)) {
            ServerState.append("[app] $message")
        }
    }

    // ------------------------------------------------------------ notification

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notification_channel),
            NotificationManager.IMPORTANCE_LOW
        )
        channel.description = getString(R.string.notification_channel_desc)
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val address = NetUtils.address()

        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, WebScrcpyService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val builder = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.notification_running, address))
            .setSmallIcon(R.drawable.ic_stat_webscrcpy)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .addAction(
                Notification.Action.Builder(
                    null,
                    getString(R.string.action_stop),
                    stopIntent
                ).build()
            )

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        return builder.build()
    }

    private fun startForegroundCompat() {
        val candidates = if (Build.VERSION.SDK_INT >= 34) {
            listOf(ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE, -1)
        } else listOf(-1)
        for (type in candidates) {
            try {
                val notification = buildNotification()
                if (type < 0) startForeground(NOTIFICATION_ID, notification)
                else startForeground(NOTIFICATION_ID, notification, type)
                return
            } catch (e: Exception) {
                ServerState.append("[app] 前台服务类型 $type 被拒绝: ${e.message}")
            }
        }
    }

    private fun updateNotification() {
        try {
            val manager = getSystemService(NotificationManager::class.java)
            manager?.notify(NOTIFICATION_ID, buildNotification())
        } catch (e: Exception) {
            // ignore
        }
    }

    companion object {
        const val TAG = "WebScrcpy"
        const val ACTION_START = "io.github.cedar17.webscrcpy.START"
        const val ACTION_STOP = "io.github.cedar17.webscrcpy.STOP"
        private const val EXTRA_FOREGROUND = "foreground"
        private const val CHANNEL_ID = "webscrcpy"
        private const val NOTIFICATION_ID = 4711

        fun start(context: Context) {
            val revision = ServerState.requestStart() ?: return
            ServerState.clearLog()
            val intent = Intent(context, WebScrcpyService::class.java).setAction(ACTION_START)
            try {
                context.startService(intent)
            } catch (e: Exception) {
                try {
                    context.startForegroundService(intent.putExtra(EXTRA_FOREGROUND, true))
                } catch (failure: Exception) {
                    val message = "启动服务失败: ${failure.message}"
                    ServerState.transition(revision, ServerState.Phase.ERROR, message)
                    ServerState.append("[app] $message")
                }
            }
        }

        fun stop(context: Context) {
            val revision = ServerState.requestStop() ?: return
            val intent = Intent(context, WebScrcpyService::class.java).setAction(ACTION_STOP)
            try {
                context.startService(intent)
            } catch (e: Exception) {
                ServerState.transition(revision, ServerState.Phase.ERROR, "停止服务失败: ${e.message}")
            }
        }

        private val worker = Executors.newSingleThreadExecutor()
        private var failedProbes = 0
        private var nextProbeAt = 0L
        private var probeQueued = false

        // The UI only requests an observation. All HTTP reconciliation stays here,
        // including when the Android service was reclaimed but Go is still serving.
        @Synchronized
        fun refresh() {
            val observed = ServerState.status
            val phase = observed.phase
            val now = SystemClock.elapsedRealtime()
            if (phase == ServerState.Phase.STOPPING || probeQueued || now < nextProbeAt) return
            probeQueued = true
            nextProbeAt = now + 2000
            worker.execute {
                try {
                    if (ServerState.status == observed) {
                        val ready = isReady()
                        failedProbes = if (phase == ServerState.Phase.RUNNING && !ready) failedProbes + 1 else 0
                        if (ready || phase != ServerState.Phase.RUNNING || failedProbes >= 3) {
                            ServerState.reconcile(observed, ready)
                            failedProbes = 0
                        }
                    }
                } finally {
                    synchronized(Companion) { probeQueued = false }
                }
            }
        }

        private fun isReady(): Boolean {
            val connection = URL("http://127.0.0.1:$SERVER_PORT/healthz")
                .openConnection(Proxy.NO_PROXY) as HttpURLConnection
            return try {
                connection.connectTimeout = 1000
                connection.readTimeout = 1000
                connection.instanceFollowRedirects = false
                if (connection.responseCode != 200) return false
                connection.inputStream.use { input ->
                    val marker = "WebScrcpy ready".toByteArray()
                    val reply = ByteArray(marker.size)
                    java.io.DataInputStream(input).readFully(reply)
                    marker.contentEquals(reply) && input.read() == -1
                }
            } catch (_: Exception) {
                false
            } finally {
                connection.disconnect()
            }
        }

        /** True when a webscrcpy process is alive (checked through su). */
        private fun detectRunning(): Boolean {
            val result = RootShell.run(listOf("pgrep", "-f", RootShell.PROCESS_PATTERN), timeoutSeconds = 20)
            if (!result.ok) return false
            return result.output.lineSequence().any { line -> line.isNotBlank() && line.all(Char::isDigit) }
        }
    }
}
