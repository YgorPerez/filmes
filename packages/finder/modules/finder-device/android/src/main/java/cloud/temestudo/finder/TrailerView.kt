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
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import cloud.temestudo.finder.device.R
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.util.concurrent.Executor
import java.util.concurrent.ForkJoinPool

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
internal class YouTubePlayer(
    context: Context,
    private val worker: Executor = ForkJoinPool.commonPool(),
    private val said: (String) -> Unit,
) : FrameLayout(context) {
    private var web: WebView? = null
    private var sound = false

    init {
        descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    }

    override fun dispatchKeyEvent(event: KeyEvent) = false

    // Fabric may set the page before attaching the view to its poster.
    private var pending: String? = null
    private var previewTag: String? = null
    private enum class Preparation { NEW, RUNNING, FINISHED }
    private var preparation = Preparation.NEW
    private val play = Runnable {
        preparation = Preparation.FINISHED
        val page = pending ?: return@Runnable
        if (!isAttachedToWindow) return@Runnable
        val card = poster() ?: return@Runnable
        if (card.tag == previewTag && card.hasFocus()) {
            cancelPreview()
            load(page)
        }
    }

    // Loading the provider can occupy the Fire Stick for a second. Start it
    // only once Home requests a preview, leaving the UI free for the remote.
    private fun preparePreview() {
        val ui = handler ?: return
        when (preparation) {
            Preparation.RUNNING -> return
            Preparation.FINISHED -> {
                ui.post(play)
                return
            }
            Preparation.NEW -> preparation = Preparation.RUNNING
        }
        val app = context.applicationContext
        worker.execute {
            runCatching { WebSettings.getDefaultUserAgent(app) }
                .onFailure { android.util.Log.w("Finder", "preview_provider_failed") }
            // The WebView itself must still be created on the UI thread.
            ui.post(play)
        }
    }

    // Fabric can detach the player and reattach it without setting the page
    // again. Watch the window for a trip to another poster or the menu even
    // then, without keeping the detached player alive.
    private class PreviewFocus(player: YouTubePlayer, private val tree: ViewTreeObserver) :
        ViewTreeObserver.OnGlobalFocusChangeListener {
        private val owner = WeakReference(player)

        init { tree.addOnGlobalFocusChangeListener(this) }

        override fun onGlobalFocusChanged(old: View?, current: View?) {
            val player = owner.get() ?: return stop()
            player.checkFocus(current)
        }

        fun stop() {
            if (tree.isAlive) tree.removeOnGlobalFocusChangeListener(this)
        }
    }

    private var focus: PreviewFocus? = null

    private fun checkFocus(current: View?) {
        when {
            current?.inMenu() == true || (current?.isPoster() == true && current.tag != previewTag) -> cancelPreview()
            isAttachedToWindow && poster()?.hasFocus() == true -> preparePreview()
            // A sheet may borrow focus without changing the selected title.
        }
    }

    private fun cancelPreview() {
        focus?.stop()
        focus = null
        pending = null
        previewTag = null
    }

    private fun poster() = generateSequence(parent as? View) { it.parent as? View }
        .firstOrNull(View::isPoster)

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (pending != null) attachPage()
    }

    fun show(page: String) {
        close()
        pending = page
        if (isAttachedToWindow) attachPage()
    }

    private fun attachPage() {
        val tag = poster()?.tag as? String
        if (previewTag != null && tag != previewTag) return cancelPreview()
        if (tag == null) {
            val page = pending ?: return
            pending = null
            return load(page)
        }
        previewTag = tag
        focus?.stop()
        focus = PreviewFocus(this, viewTreeObserver)
        checkFocus(rootView.findFocus())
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
