package io.github.cedar17.webscrcpy

import android.content.Context
import java.net.Inet4Address
import java.net.NetworkInterface

internal const val SERVER_PORT = 8079
internal fun validPinSetting(pin: String) = pin.isEmpty() || (pin.length == 6 && pin.all { it in '0'..'9' })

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

    private fun localIpAddress(): String? = try {
        NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
            .asSequence()
            .filter { it.isUp && !it.isLoopback }
            .sortedBy {
                when {
                    it.name.startsWith("wlan") -> 0
                    it.name.startsWith("ap") || it.name.startsWith("eth") -> 1
                    it.name.startsWith("tun") -> 2
                    else -> 3
                }
            }
            .flatMap { it.inetAddresses.toList().asSequence() }
            .filterIsInstance<Inet4Address>()
            .firstOrNull { !it.isLoopbackAddress }
            ?.hostAddress
    } catch (_: java.net.SocketException) {
        null
    }

    fun address(): String = "http://${localIpAddress() ?: "<手机IP>"}:$SERVER_PORT"
}
