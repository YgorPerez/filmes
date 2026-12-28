package cloud.temestudo.finder

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.util.Log
import java.io.Closeable
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.security.MessageDigest

/** A TV with Google's remote service on this network. */
internal data class NearbyTv(val name: String, val host: String)

/** Tells each TV found until it is closed, or why it cannot look (`NearTrouble` of whole-tv.ts). */
internal fun interface TvSearch { fun start(found: (NearbyTv) -> Unit, failed: (trouble: String) -> Unit): Closeable }

/** `NsdManager.FAILURE_PERMISSION_DENIED`, which came after the SDK this is built with. */
private const val PERMISSION_DENIED = 7

/** [error]: of `NsdManager`. */
internal fun searchTrouble(error: Int) = if (error == PERMISSION_DENIED) "denied" else "failed"

/** Why something of the whole TV failed, by its kind alone: the error's text may have the TV's address. */
internal fun noteWholeTv(what: String, error: Throwable) {
    Log.w("FinderWholeTv", "$what: ${error.javaClass.simpleName}")
}

/**
 * Where a TV is on the house's network, said without its address (#4924): the TV's Finder says its own and the phone
 * compares, so that a TV with Finder open shows once in Ver na TV. It ties nothing: only the code a TV gives back does.
 */
internal fun placeMark(household: String, address: String) = MessageDigest.getInstance("SHA-256")
    .digest("$household|$address".encodeToByteArray()).take(8).joinToString("") { "%02x".format(it) }

/** This device's addresses on its networks. */
internal fun ownAddresses(): List<String> = runCatching {
    NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }
        .flatMap { it.inetAddresses.toList() }.mapNotNull { it.hostAddress?.substringBefore('%') }
}.onFailure { noteWholeTv("own addresses", it) }.getOrDefault(emptyList())

/**
 * Through Android's own discovery (NSD). With the app's target SDK at 36 it needs no permission beyond INTERNET;
 * from 37 on, ACCESS_LOCAL_NETWORK, asked for here (app-config.test.ts holds the two together).
 */
internal class AndroidTvSearch(context: Context) : TvSearch {
    private val manager = context.applicationContext.getSystemService(NsdManager::class.java)

    override fun start(found: (NearbyTv) -> Unit, failed: (String) -> Unit): Closeable = Search(found, failed).also {
        manager.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, it)
    }

    private inner class Search(private val found: (NearbyTv) -> Unit, private val failed: (String) -> Unit) :
        NsdManager.DiscoveryListener, Closeable {
        /** Android resolves one at a time. */
        private val waiting = ArrayDeque<NsdServiceInfo>()
        private var resolving = false
        private var closed = false

        override fun onServiceFound(service: NsdServiceInfo) = synchronized(this) {
            waiting.add(service)
            next()
        }

        private fun next() {
            if (closed || resolving) return
            val service = waiting.removeFirstOrNull() ?: return
            resolving = true
            manager.resolveService(service, object : NsdManager.ResolveListener {
                override fun onServiceResolved(info: NsdServiceInfo) {
                    val host = info.address()?.hostAddress
                    if (host != null && !closed) found(NearbyTv(info.serviceName, host))
                    done()
                }
                override fun onResolveFailed(info: NsdServiceInfo, error: Int) = done()
            })
        }

        private fun done() = synchronized(this) {
            resolving = false
            next()
        }

        private fun NsdServiceInfo.address(): InetAddress? {
            if (Build.VERSION.SDK_INT < 34) return host
            return hostAddresses.firstOrNull { it is Inet4Address } ?: hostAddresses.firstOrNull()
        }

        override fun close() {
            synchronized(this) {
                if (closed) return
                closed = true
            }
            // It throws when the discovery never started.
            runCatching { manager.stopServiceDiscovery(this) }
        }

        override fun onServiceLost(service: NsdServiceInfo) = Unit
        override fun onDiscoveryStarted(type: String) = Unit
        override fun onDiscoveryStopped(type: String) = Unit
        override fun onStartDiscoveryFailed(type: String, error: Int) {
            Log.w("FinderWholeTv", "search: error $error")
            failed(searchTrouble(error))
        }
        override fun onStopDiscoveryFailed(type: String, error: Int) = Unit
    }

    private companion object { const val SERVICE = "_androidtvremote2._tcp" }
}
