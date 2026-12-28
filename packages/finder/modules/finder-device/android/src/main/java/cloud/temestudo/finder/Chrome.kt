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

/** Only a Custom Tab (Chrome 161+, #4360). The site checks the device and
 * language pair. Back closes the tab in the calling activity's task. */
internal fun Context.reviewTab(): String? {
    val service = Intent("android.support.customtabs.action.CustomTabsService")
    return listOf(CHROME, "com.chrome.beta", "com.chrome.dev", "com.chrome.canary").firstOrNull { browser ->
        packageManager.resolveService(service.setPackage(browser), 0) != null &&
            (packageManager.getPackageInfo(browser, 0).versionName?.substringBefore('.')?.toIntOrNull() ?: 0) >= 161
    }
}

internal fun android.app.Activity.openReviewTab(browser: String, film: String, show: Boolean) {
    require(Regex("tt[0-9]+").matches(film))
    val kind = if (show) "serie" else "filme"
    val url = "$ORIGIN/$kind/$film#resenhas-trakt"
    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(browser)
        .putExtras(android.os.Bundle().apply { putBinder("android.support.customtabs.extra.SESSION", null) }))
}
