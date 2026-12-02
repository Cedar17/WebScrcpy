package io.github.cedar17.webscrcpy

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private val handler = Handler(Looper.getMainLooper())
    private var logRevision = -1L
    private var nextAddressRefresh = 0L

    private lateinit var rootStatus: TextView
    private lateinit var serverStatus: TextView
    private lateinit var addressView: TextView
    private lateinit var logView: TextView
    private lateinit var logScroll: ScrollView
    private lateinit var startButton: Button
    private lateinit var stopButton: Button
    private lateinit var pinInput: EditText
    private lateinit var autoStartSwitch: Switch

    private var rootGranted = false
    private var rootCheckInFlight = false
    private var pendingStart = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        prefs = Prefs(this)

        rootStatus = findViewById(R.id.rootStatus)
        serverStatus = findViewById(R.id.serverStatus)
        addressView = findViewById(R.id.addressView)
        logView = findViewById(R.id.logView)
        logScroll = findViewById(R.id.logScroll)
        startButton = findViewById(R.id.startButton)
        stopButton = findViewById(R.id.stopButton)
        pinInput = findViewById(R.id.pinInput)
        autoStartSwitch = findViewById(R.id.autoStartSwitch)

        prefs.pin.takeIf { it.isNotEmpty() }?.let { pinInput.setText(it) }
        autoStartSwitch.isChecked = prefs.autoStart
        autoStartSwitch.setOnCheckedChangeListener { _, checked ->
            prefs.autoStart = checked
        }

        findViewById<Button>(R.id.copyButton).setOnClickListener { copyAddress() }
        startButton.setOnClickListener { onStartClicked() }
        stopButton.setOnClickListener { onStopClicked() }
        findViewById<Button>(R.id.clearLogButton).setOnClickListener {
            ServerState.clearLog()
            renderLog()
        }

        requestNotificationPermissionIfNeeded()
    }

    override fun onResume() {
        super.onResume()
        checkRoot()
        nextAddressRefresh = 0
        WebScrcpyService.refresh()
        handler.post(tick)
    }

    override fun onPause() {
        handler.removeCallbacks(tick)
        super.onPause()
    }

    // ------------------------------------------------------------------ clicks

    private fun onStartClicked() {
        if (!rootGranted) {
            pendingStart = true
            checkRoot()
            return
        }
        startServerNow()
    }

    private fun onStopClicked() {
        WebScrcpyService.stop(this)
        renderServer()
    }

    private fun copyAddress() {
        val address = NetUtils.address()
        val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("WebScrcpy", address))
        toast(getString(R.string.copied, address))
    }

    // ------------------------------------------------------------------ status

    private fun checkRoot() {
        if (rootCheckInFlight) return
        rootCheckInFlight = true
        Thread {
            val granted = RootShell.hasRoot()
            handler.post {
                rootGranted = granted
                rootCheckInFlight = false
                renderRoot(granted)
                val start = pendingStart
                pendingStart = false
                if (granted && start) startServerNow()
            }
        }.start()
    }

    private fun startServerNow() {
        val pin = pinInput.text.toString().trim()
        if (pin.isNotEmpty() && (pin.length != 6 || !pin.all { it in '0'..'9' })) {
            toast(getString(R.string.invalid_pin))
            return
        }
        prefs.pin = pin
        WebScrcpyService.start(this)
        renderServer()
    }

    private val tick = object : Runnable {
        override fun run() {
            renderServer()
            renderLog()
            val now = SystemClock.elapsedRealtime()
            if (now >= nextAddressRefresh) {
                addressView.text = NetUtils.address()
                nextAddressRefresh = now + 5000
            }
            WebScrcpyService.refresh()
            handler.postDelayed(this, 500)
        }
    }

    private fun renderRoot(granted: Boolean) {
        if (granted) {
            rootStatus.text = getString(R.string.root_granted)
            rootStatus.setTextColor(0xFF6EC7AD.toInt())
        } else {
            rootStatus.text = getString(R.string.need_root)
            rootStatus.setTextColor(0xFFD98B72.toInt())
        }
        renderServer()
    }

    private fun renderServer() {
        val state = ServerState.status
        val phase = state.phase
        serverStatus.text = when (phase) {
            ServerState.Phase.STARTING -> getString(R.string.server_starting)
            ServerState.Phase.RUNNING -> getString(R.string.server_running)
            ServerState.Phase.STOPPING -> getString(R.string.server_stopping)
            ServerState.Phase.ERROR -> getString(R.string.server_error, state.error.orEmpty())
            ServerState.Phase.STOPPED -> getString(R.string.server_stopped)
        }
        serverStatus.setTextColor(when (phase) {
            ServerState.Phase.RUNNING -> 0xFF6EC7AD.toInt()
            ServerState.Phase.STARTING, ServerState.Phase.STOPPING -> 0xFFE7B66E.toInt()
            ServerState.Phase.ERROR -> 0xFFD98B72.toInt()
            ServerState.Phase.STOPPED -> 0xFF9E9E9E.toInt()
        })

        startButton.isEnabled = phase == ServerState.Phase.STOPPED || phase == ServerState.Phase.ERROR
        pinInput.isEnabled = startButton.isEnabled
        stopButton.isEnabled = phase == ServerState.Phase.RUNNING || phase == ServerState.Phase.ERROR ||
            phase == ServerState.Phase.STARTING
    }

    private fun renderLog() {
        val (revision, lines) = ServerState.logSince(logRevision) ?: return
        logRevision = revision
        val followTail = !logScroll.canScrollVertically(1)
        logView.text = if (lines.isEmpty()) getString(R.string.log_empty) else lines.joinToString("\n")
        if (followTail) logScroll.post { logScroll.scrollTo(0, logView.height) }
    }

    // ------------------------------------------------------------------ misc

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
                android.content.pm.PackageManager.PERMISSION_GRANTED
            ) {
                requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
            }
        }
    }

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }
}
