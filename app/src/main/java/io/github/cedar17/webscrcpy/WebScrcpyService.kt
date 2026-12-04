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
import android.os.SystemClock
import java.net.HttpURLConnection
import java.net.URL
import java.net.Proxy
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import io.github.cedar17.webscrcpy.ServerState.Phase
import io.github.cedar17.webscrcpy.ServerState.Status

/**
 * Runs the WebScrcpy server (the Go binary shipped as libwebscrcpy.so) as root
 * in the background, so that closing the activity, closing the browser or
 * turning the screen off does not stop the stream.
 */
class WebScrcpyService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                if (!startForegroundCompat()) {
                    worker.execute { publish(Status(Phase.ERROR, "无法启动前台服务")) }
                    stopSelfResult(startId)
                    return START_NOT_STICKY
                }
                worker.execute(::startServer)
            }
            ACTION_STOP -> worker.execute {
                stopServer()
                if (stopSelfResult(startId)) stopForeground(STOP_FOREGROUND_REMOVE)
            }
        }
        return START_NOT_STICKY
    }

    private fun startServer() {
        val phase = ServerState.status.phase
        if (phase == Phase.STARTING || phase == Phase.RUNNING) return
        ServerState.clearLog()
        publish(Status(Phase.STARTING, deadline = Long.MAX_VALUE))
        try {
            // The previous service instance may have left a Go process starting.
            if (runningPids().isNotEmpty()) {
                publishStarting()
                probe()
                return
            }
            check(healthPid() == null) { "端口 $SERVER_PORT 已被其他进程占用" }
            val binary = RootShell.packagedBinary(this)
            check(binary.isFile) { "APK 中缺少 WebScrcpy 二进制 (${binary.absolutePath})" }
            val pin = Settings(this).pin
            check(validPin(pin)) { getString(R.string.invalid_pin) }
            val remote = RootShell.REMOTE_BINARY
            val work = RootShell.shellQuote(RootShell.WORK_DIR)
            val source = RootShell.shellQuote(binary.absolutePath)
            val target = RootShell.shellQuote(remote)
            val palette = listOf(
                R.color.bg, R.color.card, R.color.card_stroke, R.color.accent,
                R.color.accent_dim, R.color.text_primary, R.color.text_secondary, R.color.status_error
            ).joinToString(",") { (getColor(it) and 0xFFFFFF).toString(16).padStart(6, '0') }
            val command = "mkdir -p $work && cp -f $source $target && chmod 755 $target && " +
                "exec $target -port $SERVER_PORT -pin $pin -theme ${RootShell.shellQuote(palette)}"
            ServerState.append("[app] Starting WebScrcpy on port $SERVER_PORT")
            val process = RootShell.start(command)
            launchedProcess = process
            publishStarting()
            kotlin.concurrent.thread(isDaemon = true, name = "WebScrcpy log") {
                try {
                    process.inputStream.bufferedReader().useLines { it.forEach(ServerState::append) }
                    val exit = process.waitFor()
                    ServerState.append("[app] WebScrcpy exited with code $exit")
                    worker.execute {
                        if (launchedProcess === process) {
                            launchedProcess = null
                            if (!isReady()) {
                                if (ServerState.status.phase == Phase.STARTING) {
                                    publish(Status(Phase.ERROR, "WebScrcpy 已退出 ($exit)"))
                                } else {
                                    publish(Status())
                                }
                            }
                        }
                    }
                } catch (e: Exception) {
                    ServerState.append("[app] log reader stopped: ${e.message}")
                }
            }
        } catch (e: Exception) {
            publish(Status(Phase.ERROR, "启动失败: ${e.message}"))
        }
    }

    private fun stopServer() {
        publish(Status(Phase.STOPPING))
        try {
            val stopped = RootShell.run(listOf("pkill", "-f", RootShell.PROCESS_PATTERN), timeoutSeconds = 20)
            check(processCommandSucceeded(stopped)) { "无法停止 WebScrcpy: ${stopped.output.take(200)}" }
            val deadline = SystemClock.elapsedRealtime() + 5000
            while (runningPids().isNotEmpty()) {
                check(SystemClock.elapsedRealtime() < deadline) { "服务仍在运行，请查看 Root 权限和日志" }
                Thread.sleep(200)
            }
            launchedProcess = null
            verifiedPid = null
            check(!isReady()) { "服务仍在运行，请查看 Root 权限和日志" }
            publish(Status())
            ServerState.append("[app] WebScrcpy stopped")
        } catch (e: Exception) {
            publish(Status(Phase.ERROR, "停止失败: ${e.message}"))
        }
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notification_channel),
            NotificationManager.IMPORTANCE_LOW
        )
        channel.description = getString(R.string.notification_channel_desc)
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val address = NetworkAddress.address()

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
            .setContentText(address)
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

    private fun startForegroundCompat(): Boolean = try {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        true
    } catch (e: Exception) {
        ServerState.append("[app] 前台服务启动失败: ${e.message}")
        false
    }

    companion object {
        const val ACTION_START = "io.github.cedar17.webscrcpy.START"
        const val ACTION_STOP = "io.github.cedar17.webscrcpy.STOP"
        private const val CHANNEL_ID = "webscrcpy"
        private const val NOTIFICATION_ID = 4711

        private val worker = Executors.newSingleThreadScheduledExecutor()
        private var launchedProcess: Process? = null
        private var failedProbes = 0
        private var verifiedPid: Int? = null
        private var nextProbe: ScheduledFuture<*>? = null

        private fun publish(status: Status) {
            if (status != ServerState.status) {
                ServerState.status = status
                failedProbes = 0
                status.error?.let { ServerState.append("[app] $it") }
            }
            if (status.phase != Phase.STARTING && status.phase != Phase.RUNNING) {
                verifiedPid = null
                nextProbe?.cancel(false)
                nextProbe = null
            } else if (nextProbe == null) {
                nextProbe = worker.schedule({
                    nextProbe = null
                    probe()
                }, 2, TimeUnit.SECONDS)
            }
        }

        private fun publishStarting() = publish(Status(Phase.STARTING, deadline = SystemClock.elapsedRealtime() + 20_000))

        private fun probe() {
            val observed = ServerState.status
            val ready = isReady()
            if (!ready && observed.phase == Phase.RUNNING && ++failedProbes < 3) {
                publish(observed)
                return
            }
            failedProbes = 0
            publish(observed.observe(ready, SystemClock.elapsedRealtime()))
        }

        fun start(context: Context) = send(context, ACTION_START)

        fun stop(context: Context) = send(context, ACTION_STOP)

        private fun send(context: Context, action: String) {
            val intent = Intent(context, WebScrcpyService::class.java).setAction(action)
            try {
                if (action == ACTION_START) context.startForegroundService(intent)
                else context.startService(intent)
            } catch (e: Exception) {
                worker.execute {
                    if (!isReady()) publish(Status(Phase.ERROR, "操作失败: ${e.message}"))
                }
            }
        }

        // The app may reopen while a detached Go process is still running.
        fun observeServer() {
            worker.execute { if (nextProbe == null) probe() }
        }

        private fun isReady(): Boolean {
            val pid = healthPid() ?: run {
                verifiedPid = null
                return false
            }
            if (pid == verifiedPid) return true
            val matches = runCatching { pid in runningPids() }.getOrDefault(false)
            if (matches) verifiedPid = pid
            return matches
        }

        private fun healthPid(): Int? {
            val connection = runCatching {
                URL("http://127.0.0.1:$SERVER_PORT/healthz").openConnection(Proxy.NO_PROXY) as HttpURLConnection
            }.getOrElse { return null }
            return try {
                connection.connectTimeout = 1000
                connection.readTimeout = 1000
                connection.instanceFollowRedirects = false
                if (connection.responseCode != 200) return null
                connection.inputStream.bufferedReader().use { parseHealthPid(it.readLine().orEmpty()) }
                    if (size == reply.size) return null
                    parseHealthPid(String(reply, 0, size, Charsets.UTF_8))
                }
            } catch (_: Exception) {
                null
            } finally {
                connection.disconnect()
            }
        }

        /** Finds the root-owned WebScrcpy process. */
        private fun runningPids(): Set<Int> {
            val result = RootShell.run(listOf("pgrep", "-f", RootShell.PROCESS_PATTERN), timeoutSeconds = 20)
            check(processCommandSucceeded(result)) { "无法检测 WebScrcpy 进程: ${result.output.take(200)}" }
            return result.output.lineSequence().mapNotNull { it.trim().toIntOrNull() }.toSet()
        }

        private fun processCommandSucceeded(result: RootShell.Result) =
            result.ok || (!result.timedOut && result.exitCode == 1 && result.output.isBlank())
    }
}
