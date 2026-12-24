package cloud.temestudo.finder

import android.annotation.SuppressLint
import android.content.Context
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import cloud.temestudo.finder.device.R
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/**
 * The hero's trailer on the TV (#2971): the page of `trailer.ts`, with YouTube's player alone in it. It is a picture: the
 * remote never lands on it, and it takes no key. What its player says goes to the screen, which decides what shows; a
 * device with no web view, or one whose web view dies, says nothing, and the still stays.
 */
class TrailerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    private val onSaid by EventDispatcher<Map<String, String>>()
    private var web: WebView? = null
    private var sound = false

    init {
        descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun dispatchKeyEvent(event: KeyEvent) = false

    @SuppressLint("SetJavaScriptEnabled")
    fun show(page: String) {
        close()
        // Android throws when the web view is missing or being updated.
        val view = runCatching { WebView(context) }.getOrNull() ?: return
        web = view
        view.isFocusable = false
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        view.setBackgroundColor(token(R.color.finder_canvas))
        view.settings.javaScriptEnabled = true
        view.settings.mediaPlaybackRequiresUserGesture = false
        view.settings.allowFileAccess = false
        view.addJavascriptInterface(Player(), "Finder")
        view.webViewClient = object : WebViewClient() {
            /** The page never leaves for another. */
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.isForMainFrame
            /** Without this, Android ends the app with the web view. */
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                onSaid(mapOf("message" to """{"event":"onError"}"""))
                close()
                return true
            }
        }
        addView(view, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        // YouTube plays only in a page with an address: the site's.
        view.loadDataWithBaseURL(ORIGIN, page, "text/html", "utf-8", null)
    }

    fun sound(on: Boolean) {
        if (sound == on) return
        sound = on
        web?.evaluateJavascript("sound($on)", null)
    }

    fun close() {
        web?.let { removeView(it); it.destroy() }
        web = null
    }

    private inner class Player {
        /** Off the main thread, from any frame of the page: the message is only read, never run. */
        @JavascriptInterface fun said(message: String) {
            post { if (web != null) onSaid(mapOf("message" to message)) }
        }
    }
}
