package cloud.temestudo.finder

import android.content.Intent
import android.content.pm.PackageManager

/**
 * Google Tradutor on this phone (#3847), by the way in Google documents for it, the one Android's own text menu uses:
 * https://android-developers.googleblog.com/2015/10/in-app-translations-in-android.html. The intent names its activity,
 * so no other app gets the text.
 */
internal object GoogleTranslate {
    private const val PACKAGE = "com.google.android.apps.translate"

    /** What opens [text] there; null on a phone without it. */
    fun intent(packages: PackageManager, text: String): Intent? {
        val intent = Intent(Intent.ACTION_PROCESS_TEXT).setType("text/plain").setPackage(PACKAGE)
        val activity = packages.queryIntentActivities(intent, 0).firstOrNull()?.activityInfo ?: return null
        return intent.setClassName(PACKAGE, activity.name)
            .putExtra(Intent.EXTRA_PROCESS_TEXT, text)
            .putExtra(Intent.EXTRA_PROCESS_TEXT_READONLY, true)
    }
}
