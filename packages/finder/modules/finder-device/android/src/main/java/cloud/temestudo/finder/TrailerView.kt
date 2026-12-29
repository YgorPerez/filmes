package cloud.temestudo.finder

import android.annotation.SuppressLint
import android.content.Context
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import cloud.temestudo.finder.device.R
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject

/**
 * YouTube's player on the TV, alone in a page of ours: the hero's trailer (#2971, `trailer.ts`) and a video she opened
 * (#4521, `tv-video.ts`). It is a picture: the remote never lands on it, and it takes no key; the screen over a video
 * hears the keys and gives the player its orders. What the player says goes to the screen, which decides what shows, and
 * so does a web view that is missing or that dies, as an error of the player's.
 */
class TrailerView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    // The poster can add its WebView after React Native laid out the trailer.
    // Let Expo measure the new child inside the size React Native gave us.
    override val shouldUseAndroidLayout = true
    private val onSaid by EventDispatcher<Map<String, String>>()
    internal val player = YouTubePlayer(context) { onSaid(mapOf("message" to it)) }

    init {
        addView(player, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }
}

/** The web view of [TrailerView]; [said] hears the player. */
internal class YouTubePlayer(context: Context, private val said: (String) -> Unit) : FrameLayout(context) {
    private var web: WebView? = null
    private var sound = false

    init {
        descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun dispatchKeyEvent(event: KeyEvent) = false

    // Fabric may set the page before attaching the view to its poster.
    private var pending: String? = null
    private val play = Runnable {
        val page = pending ?: return@Runnable
        if (poster()?.hasFocus() == true) {
            cancelPreview()
            load(page)
        }
    }

    // Keep listening while a sheet borrows focus without changing the selected title.
    private val moved = ViewTreeObserver.OnGlobalFocusChangeListener { _, current -> checkFocus(current) }

    private fun checkFocus(current: View?) {
        removeCallbacks(play)
        when {
            // Let queued input run after Fabric mounts the player. Home already
            // waited 1.5 seconds, including when the page came from a lookup.
            poster()?.hasFocus() == true -> post(play)
            current?.isPoster() == true || current?.inMenu() == true -> cancelPreview()
        }
    }

    private fun cancelPreview() {
        removeCallbacks(play)
        if (isAttachedToWindow) viewTreeObserver.removeOnGlobalFocusChangeListener(moved)
        pending = null
    }

    override fun onDetachedFromWindow() {
        cancelPreview()
        super.onDetachedFromWindow()
    }

    private fun poster() = generateSequence(parent as? View) { it.parent as? View }
        .firstOrNull(View::isPoster)

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        pending?.let { show(it) }
    }

    fun show(page: String) {
        close()
        if (isAttachedToWindow && poster() == null) return load(page)
        pending = page
        if (isAttachedToWindow) {
            viewTreeObserver.addOnGlobalFocusChangeListener(moved)
            checkFocus(rootView.findFocus())
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun load(page: String) {
        // Android throws when the web view is missing or being updated.
        val view = runCatching { WebView(context) }.getOrNull() ?: return failed("no_web_view")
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
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail?): Boolean {
                close()
                failed("web_view_gone")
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

    /** An order to the player, in the words of its own script. */
    fun tell(order: String) {
        web?.evaluateJavascript("tell(${JSONObject.quote(order)})", null)
    }

    /** After this turn: the first page comes before the screen hears the view. */
    private fun failed(cause: String) {
        post { said("""{"event":"onError","info":"$cause"}""") }
    }

    fun close() {
        cancelPreview()
        web?.let { removeView(it); it.destroy() }
        web = null
    }

    private inner class Player {
        /** Off the main thread, from any frame of the page: the message is only read, never run. */
        @JavascriptInterface fun said(message: String) {
            post { if (web != null) this@YouTubePlayer.said(message) }
        }
    }
}
