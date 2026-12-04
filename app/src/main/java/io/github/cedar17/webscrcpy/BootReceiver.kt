package io.github.cedar17.webscrcpy

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Optionally starts the WebScrcpy server right after boot. */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = Settings(context)
        if (!prefs.autoStart || !validPinSetting(prefs.pin)) return
        WebScrcpyService.start(context)
    }
}
