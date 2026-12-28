package cloud.temestudo.finder

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle

/** `TV_CALL_PATH` of `app-links.ts`; the code goes after the `#`, which no browser sends to a server. */
private const val CALL_PATH = "/abrir-na-tv"
/** The one Android verified the site's links for (`APP_PACKAGE`). */
private const val OFFICIAL = "cloud.temestudo.finder"
private val CODE = Regex("[A-Za-z0-9_-]{22}")

/**
 * The link that opens Finder on a TV (#4924). The official app's is on the site's address, which Android verified, so no
 * other app answers it and the TV asks nothing. A debug install opens the debug install there, by a scheme of its own.
 */
internal fun callLink(code: String, app: String) =
    if (app == OFFICIAL) "https://finder.temestudo.cloud$CALL_PATH#$code" else "$app://abrir-na-tv#$code"

private fun Uri.callCode() = fragment?.takeIf(CODE::matches)

/**
 * A phone opened Finder on this TV (#4924). The code goes to [LiveHost] in memory and nowhere else: no route, saved state
 * or report has it. It draws nothing, and what Finder had open stays as it was.
 */
class TvCallActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (state == null) take(this, intent)
        finish()
    }

    internal companion object {
        fun take(context: Context, intent: Intent, host: LiveHost? = LiveHost.of(context)) {
            intent.data?.callCode()?.let { host?.called(it) }
            if (host?.shown == true) return
            val packages = context.packageManager
            val home = packages.getLeanbackLaunchIntentForPackage(context.packageName)?.takeIf { host != null }
                ?: packages.getLaunchIntentForPackage(context.packageName)
            home?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }
}
