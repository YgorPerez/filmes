package cloud.temestudo.finder

import android.content.Context
import android.provider.Settings
import java.security.MessageDigest
import okhttp3.Interceptor
import okhttp3.Response

/**
 * Tells the server which device enters the Casa or opens the app (#3204), so the same one entering again replaces its
 * entry in Aparelhos. It is a hash of Android's own id for this app on this device, which outlives a reinstall, and it
 * leaves on these requests and on the trade that connects the phone to her Casa ([EntersCasa]) only.
 */
internal class Installation(context: Context) : Interceptor {
    private val id by lazy {
        Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)?.takeIf { it.isNotBlank() }?.let {
            MessageDigest.getInstance("SHA-256").digest("finder:$it".toByteArray())
                .joinToString("") { byte -> "%02x".format(byte) }
        }
    }

    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val url = request.url.toString()
        val enters = url in ENTRIES || url == TRADE && request.tag(EntersCasa::class.java) != null
        val installation = id.takeIf { enters } ?: return chain.proceed(request)
        return chain.proceed(request.newBuilder().header("X-Finder-Installation", installation).build())
    }

    private companion object {
        const val TRADE = "$ORIGIN/oauth/token"
        val ENTRIES = setOf("codigo", "entrar", "casa-entrar", "perfis").map { "$ORIGIN/api/tv/$it" }
    }
}
