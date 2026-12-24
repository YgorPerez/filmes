package cloud.temestudo.finder

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import java.io.Closeable
import java.net.Inet4Address
import java.net.InetAddress

/** A TV with Google's remote service on this network. */
internal data class NearbyTv(val name: String, val host: String)

/** Tells each TV found until it is closed. */
internal fun interface TvSearch { fun start(found: (NearbyTv) -> Unit): Closeable }

/**
 * Through Android's own discovery (NSD). With the app's target SDK at 36 it needs no permission beyond INTERNET;
 * from 37 on, ACCESS_LOCAL_NETWORK, asked for here (app-config.test.ts holds the two together).
 */
internal class AndroidTvSearch(context: Context) : TvSearch {
    private val manager = context.applicationContext.getSystemService(NsdManager::class.java)

    override fun start(found: (NearbyTv) -> Unit): Closeable = Search(found).also {
        manager.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, it)
    }

    private inner class Search(private val found: (NearbyTv) -> Unit) : NsdManager.DiscoveryListener, Closeable {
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
        override fun onStartDiscoveryFailed(type: String, error: Int) = Unit
        override fun onStopDiscoveryFailed(type: String, error: Int) = Unit
    }

    private companion object { const val SERVICE = "_androidtvremote2._tcp" }
}
