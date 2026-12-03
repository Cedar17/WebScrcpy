package io.github.cedar17.webscrcpy

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/** Optionally starts the webscrcpy server right after boot. */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = Prefs(context)
        if (!prefs.autoStart || !validPin(prefs.pin)) {
            Log.i(TAG, "auto start disabled or PIN not configured")
            return
        }
        try {
            WebScrcpyService.start(context)
        } catch (e: Exception) {
            Log.w(TAG, "could not start service on boot: ${e.message}")
        }
    }

    companion object {
        private const val TAG = "webscrcpy-boot"
    }
}
