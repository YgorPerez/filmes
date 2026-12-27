package cloud.temestudo.finder

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri

internal const val CHROME = "com.android.chrome"

/** [url] in the browser called [browser] alone, so that Android never hands it back to this app. */
internal fun browserIntent(url: String, browser: String): Intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
    .addCategory(Intent.CATEGORY_BROWSABLE).setPackage(browser).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

/** The site's `url` in Chrome, whatever the default browser is: only Chrome casts to a Chromecast (#4030). False when
 * this phone has none, or has it turned off. */
internal fun Context.openInChrome(url: String): Boolean = try {
    startActivity(browserIntent(url, CHROME))
    true
} catch (_: ActivityNotFoundException) {
    // Who asked says so to her, and keeps the reason.
    false
}
