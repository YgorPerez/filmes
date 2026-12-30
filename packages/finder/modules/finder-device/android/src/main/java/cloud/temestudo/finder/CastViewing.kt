package cloud.temestudo.finder

import android.content.Context
import android.content.Intent
import java.util.UUID
import java.util.concurrent.Executors

internal fun Context.supportsCastConnect() =
    isTelevision() && !packageManager.hasSystemFeature("amazon.hardware.fire_tv")

/** Main thread only. The private player takes a pending grant once. Neither the profile nor the cookie enters an Intent. */
internal class CastViewing(val grant: CastGrant, val channel: CastChannel, private val closed: () -> Unit = {}) {
    val id = UUID.randomUUID().toString()
    private var player: ViewingActivity? = null

    fun intent(context: Context): Intent {
        pending = this
        return Intent(context, ViewingActivity::class.java).putExtra(EXTRA, id)
    }

    fun attach(tv: ViewingActivity): AutoCloseable {
        player = tv
        channel.receive = tv::receive
        grant.expired = { tv.runOnUiThread { tv.finish() } }
        return AutoCloseable {
            player = null
            channel.receive = {}
            grant.expired = {}
            // Queued after the last checkpoint on this viewing's own worker.
            tv.worker.execute(grant::leave)
            closed()
        }
    }

    fun refresh() = player?.report()

    fun stop() {
        player?.finish()
        if (pending === this) {
            pending = null
            cleanup.execute(grant::leave)
        }
    }

    companion object {
        const val EXTRA = "castViewing"
        private var pending: CastViewing? = null
        private val cleanup = Executors.newSingleThreadExecutor()
        fun take(intent: Intent) = pending?.takeIf { it.id == intent.getStringExtra(EXTRA) }?.also { pending = null }
    }
}
