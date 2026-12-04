package io.github.cedar17.webscrcpy

import android.content.Context
import java.net.Inet4Address
import java.net.NetworkInterface

internal const val SERVER_PORT = 8079
internal fun validPin(pin: String) = pin.length == 6 && pin.all { it in '0'..'9' }

internal class Settings(context: Context) {

    private val sp = context.getSharedPreferences("webscrcpy", Context.MODE_PRIVATE)

    var pin: String
        get() = sp.getString("pin", "") ?: ""
        set(value) = sp.edit().putString("pin", value).apply()

    var autoStart: Boolean
        get() = sp.getBoolean("auto_start", false)
        set(value) = sp.edit().putBoolean("auto_start", value).apply()

}

internal object NetworkAddress {

    /** Best guess of the LAN address other devices can reach this phone at. */
    fun localIpAddress(): String? {
        val candidates = ArrayList<Pair<String, String>>() // (name, address)
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
            for (nif in interfaces) {
                if (!nif.isUp || nif.isLoopback) continue
                for (address in nif.inetAddresses) {
                    if (address is Inet4Address && !address.isLoopbackAddress && address.isSiteLocalAddress) {
                        candidates.add(Pair(nif.name, address.hostAddress ?: continue))
                    }
                }
            }
        } catch (e: Exception) {
            return null
        }
        // Prefer the usual Wi-Fi interface, then use the first reachable IPv4 candidate.
        for (preferred in listOf("wlan0", "wlan1", "ap0", "eth0")) {
            candidates.firstOrNull { it.first == preferred }?.let { return it.second }
        }
        return candidates.firstOrNull()?.second
    }

    fun address(): String = "http://${localIpAddress() ?: "<手机IP>"}:$SERVER_PORT"
}
