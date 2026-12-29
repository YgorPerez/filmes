package cloud.temestudo.finder

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import java.util.concurrent.Executors
import javax.crypto.SecretKey
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject

internal class ViewingLauncher(private val resume: () -> Unit = {}, private val returned: (String) -> Unit) : BaseActivityEventListener() {
    private var viewing = false
    fun active() = viewing

    /** [start]: how she asked for it (#4327). */
    fun open(activity: Activity, body: String, start: String? = null) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed || viewing) return@runOnUiThread
            val intent = Intent(activity, ViewingActivity::class.java).putExtra("viewing", body).putExtra("start", start)
            try {
                // The TV waits for the result too: Continuar asks for the quality that played (#2189).
                viewing = true
                activity.startActivityForResult(intent, 1857)
            } catch (error: RuntimeException) {
                viewing = false
                android.widget.Toast.makeText(activity, "Não foi possível abrir o vídeo.", android.widget.Toast.LENGTH_SHORT).show()
            }
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != 1857) return
        viewing = false
        resume()
        if (resultCode == Activity.RESULT_OK) data?.getStringExtra("playback")?.let(returned)
    }
}

/**
 * Opções › Você › Reprodução (#2053): leaving the player, the app opens the Pessoa's playback settings. [recover] is
 * the next step of a failed play the app carries out (#2171): `casa` opens Administrar a Casa, `signin` the start.
 */
internal object PlaybackSettingsLink {
    @Volatile var open: ((String) -> Unit)? = null
    @Volatile var recover: ((String) -> Unit)? = null
    /** Ver mais detalhes (#3466): the page of the title in play, a show's on the episode. */
    @Volatile var details: ((String) -> Unit)? = null
    @Volatile var downloads: PhoneDownloads? = null
}

// Only these operations cross the bridge (FinderDeviceModule). Neither bearer is returned to JS.
class DeviceModule internal constructor(context: ReactApplicationContext, key: ((String) -> SecretKey)?, http: OkHttpClient) :
    ReactContextBaseJavaModule(context) {
    constructor(context: ReactApplicationContext) : this(context, null, OkHttpClient())

    private val store = FinderStore(context, key = key)
    private val last = LastViewers(context)
    private val translations = if (android.os.Build.VERSION.SDK_INT >= 31) ReviewTranslator(context) else null
    private val supportsLocalVideo by lazy {
        runCatching {
            android.media.MediaCodecList(android.media.MediaCodecList.REGULAR_CODECS).codecInfos.any { codec ->
                !codec.isEncoder && codec.supportedTypes.any { it.startsWith("video/") }
            }
        }.getOrDefault(false)
    }
    private val downloads = PhoneDownloads(context, store, ::locallyPlayable, { event ->
        context.emitDeviceEvent("FinderDownload", event.toString())
    }, failed = { token, person, failure ->
        failureWorker.execute {
            runCatching { requests.failures.tell(context, Viewers(requests.reporter(token), listOf(person)), failure) }
        }
    })
    private val calls = DeviceCalls()
    private val worker = calls.changes
    private val importFile = ImportFile()
    fun clearImport() { worker.execute { importFile.clear() } }
    private val picker = ImportPicker(context, worker, importFile).also { context.addActivityEventListener(it) }
    fun pickImport(promise: Promise) { picker.open(promise) }
    private val supplied = SuppliedLauncher().also { context.addActivityEventListener(it) }

    /** Usar arquivo ou link próprio (#2581): a file of this phone when [link] is null, else her https link. Answers
     * the check, `invalid` for a link [suppliedLink] refuses, or null when the choice was canceled. */
    fun playSupplied(link: String?, promise: Promise) {
        val activity = reactApplicationContext.currentActivity ?: return promise.resolve(null)
        val media = link?.let { suppliedLink(it) ?: return promise.resolve("invalid") }
        supplied.open(activity, media) { promise.resolve(it) }
    }
    private val scanner = QrLauncher().also { context.addActivityEventListener(it) }

    /** Ler QR (#3038): answers what `scan-qr.ts` reads. */
    fun scanQr(promise: Promise) {
        val activity = reactApplicationContext.currentActivity ?: return promise.resolve(QrLauncher.CANCELED)
        scanner.open(activity) { promise.resolve(it) }
    }

    /** The logo of a card (#3959), as `film-logo.tsx` reads it: null for one that would not read as a title. */
    fun logo(url: String, promise: Promise) = logos.execute {
        runCatching { FilmLogo.read(pictures, url)?.json() }.fold(promise::resolve) { promise.reject("logo", it) }
    }
    private val pages = SavedPages(context)
    private val failureWorker = Executors.newSingleThreadExecutor()
    private val logos = Executors.newFixedThreadPool(2)
    init {
        worker.execute { downloads.resume() }
    }
    private val pictures = http.newBuilder().followRedirects(true).build()
    private val client = http.newBuilder().followRedirects(false).addInterceptor(Installation(context)).build()
    private val requests = FinderRequests(client, store, phone = !context.isTelevision(), importFile = importFile)
    private val account = PersonalAccount(client, DeviceRecords(context, key), importFile)
    private val householdLink = HouseholdLink(client, store, context.isTelevision())
    // Serialize with refresh and sign-out. Her own Conta saves hers; anyone else's goes by the Casa (#3680).
    internal fun syncAppearance(person: String, look: SubtitleAppearance, done: (Boolean) -> Unit) {
        worker.execute {
            val saved = runCatching {
                val change = JSONObject().put("person", person).put("appearance", look.fields()).toString()
                !reactApplicationContext.isTelevision() && store.member(person) &&
                    (if (account.signedIn() && (account.person() ?: person) == person) account.act("aparencia", change)
                    else requests.personal(person, "aparencia", emptyMap(), change)).first == 200
            }.getOrDefault(false)
            done(saved)
        }
    }

    private var pending: String? = null
    override fun getName() = "FinderDevice"
    private val remote = LiveSocket(store) { frame ->
        reactApplicationContext.emitDeviceEvent("FinderControl", frame.toString())
    }
    /** The TV's side of the same connection (#3035). */
    private val host by lazy { LiveHost.of(context) }
    private val deliveryWorker = Executors.newSingleThreadScheduledExecutor()
    private fun retryDepartures(delay: Long = 5) {
        if (deliveryWorker.isShutdown || !store.hasDepartures()) return
        deliveryWorker.schedule({
            runCatching { requests.finishDepartures() }
            retryDepartures(minOf(delay * 2, 300))
        }, delay, java.util.concurrent.TimeUnit.SECONDS)
    }

    private fun reconnect() {
        sendFailures()
        if (!failureWorker.isShutdown) failureWorker.execute(::sendStarts)
        if (!calls.isShutdown) worker.execute {
            runCatching {
                if (store.hasEvents()) {
                    requests.refreshDownloads()
                    reactApplicationContext.emitDeviceEvent("FinderViewingSync", null)
                }
            }
            if (!reactApplicationContext.isTelevision() && store.pendingSync()) runCatching {
                if (account.reader() == null && account.signedIn()) account.read("perfil")
                // Each profile's go when it is the one in use, her own Conta's too (use-edit-sync.ts).
                reactApplicationContext.emitDeviceEvent("FinderSync", null)
            }
        }
    }
    // Before the callback below, which reads it from another thread.
    private val warming = lazy {
        TorrentEngine.of(reactApplicationContext, LiveSocket.http)?.let { engine ->
            val asking = FinderRequests(LiveSocket.http, store)
            SourceWarmup(engine, store, Executors.newCachedThreadPool(), { reactApplicationContext.playbackContext() }, { reactApplicationContext.onWifi() }, asking::cancelResolution,
                look = { body, cancel -> store.deviceToken()?.let { asking.lookAhead(it, body, cancel) } }) { body ->
                store.deviceToken()?.let { asking.resolve(it, body) }
            }
        }
    }

    private val warmup by warming
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            // A page that waits for it opens by itself (#3170).
            reactApplicationContext.emitDeviceEvent("FinderConnection", null)
            reconnect()
            if (!calls.isShutdown)
                worker.execute { runCatching { downloads.resume() } }
        }

        /** Told right after [onAvailable] too, once the device knows what the network is. */
        override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
            // The engine is not looked for before a title page asks, and a page back on the screen prepares again.
            if (warming.isInitialized() && reactApplicationContext.lifecycleState == com.facebook.react.common.LifecycleState.RESUMED)
                warmup?.networkChanged()
        }
    }
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    /** Whether there is a network now: a read that failed does not say why. */
    fun online() = connectivity?.activeNetwork != null
    private val csv = CsvPicker(worker)
    private val playback = ViewingLauncher(::reconnect) { reactApplicationContext.emitDeviceEvent("FinderPlayback", it) }
    /** UI 1% low FPS monitor for the app's screens, excluding [ViewingActivity] video playback (#4420, #4423). */
    private val fpsMonitor = UiFrameMonitor { report, watchers, guest ->
        if (calls.isShutdown || playback.active()) return@UiFrameMonitor
        calls.pages.execute {
            val login = store.waiting.loginOf(guest)
            val bearer = requests.reporter(guest, store.deviceToken(), account)
            failureWorker.execute {
                // Best-effort telemetry reporting from the UI frame monitor; must not throw on the UI/worker thread.
                runCatching { requests.failures.tell(reactApplicationContext, Viewers(bearer, watchers, login), report) }
            }
        }
    }
    /** What the pairing screen asked of the window (#4635), for the window the app has next. */
    @Volatile private var awake = false
    private val fpsLifecycle = object : LifecycleEventListener {
        override fun onHostResume() {
            if (!playback.active()) fpsMonitor.attach(reactApplicationContext.currentActivity?.window)
            // A window made again, or none yet when the screen asked, gets what it asked.
            if (awake) keepWindowOn(true)
        }
        override fun onHostPause() = fpsMonitor.detach()
        override fun onHostDestroy() = fpsMonitor.detach()
    }
    init {
        context.addActivityEventListener(csv)
        context.addActivityEventListener(playback)
        context.addLifecycleEventListener(fpsLifecycle)
        if (context.lifecycleState == com.facebook.react.common.LifecycleState.RESUMED && !playback.active())
            fpsMonitor.attach(context.currentActivity?.window)
        if (!context.isTelevision()) {
            PlaybackSettingsLink.downloads = downloads
            HandToTv.tell = { frame -> reactApplicationContext.emitDeviceEvent("FinderHandToTv", frame) }
        }
        PlaybackSettingsLink.open = { person -> reactApplicationContext.emitDeviceEvent("FinderPlaybackSettings", person) }
        PlaybackSettingsLink.recover = { action -> reactApplicationContext.emitDeviceEvent("FinderPlaybackRecovery", action) }
        PlaybackSettingsLink.details = { title -> reactApplicationContext.emitDeviceEvent("FinderPlayerDetails", title) }
        FinderStore.Refused.listener = {
            if (!calls.isShutdown) worker.execute(::forgetCasa)
            reactApplicationContext.emitDeviceEvent("FinderLeftCasa", null)
        }
        connectivity?.registerDefaultNetworkCallback(network)
        deliveryWorker.execute { retryDepartures() }
        // Before the screens say who is there now: a crash is of whoever was there last.
        failureWorker.execute {
            runCatching {
                val (people, guest) = store.waiting.watching()
                val login = store.waiting.loginOf(guest)
                for (crash in AppCrashes.collect(context)) {
                    val at = crash.remove("at") as Long
                    store.waiting.keep(login, people, requests.failures.reportOf(context, crash), at)
                }
            }
            sendFailures()
            sendStarts()
        }
    }

    private val starts by lazy { StartOutbox(context) }

    /** The playback starts the player could not tell, of an app that was closed too (#4327). */
    private fun sendStarts() {
        StartGuard.measure {
            starts.send { said ->
                val token = store.deviceToken() ?: throw java.io.IOException("No access")
                requests.request("desfecho", token, said.toString()).first
            }
        }
    }

    /** The failures that waited, once there is a network, with the login a change before them left. */
    private fun sendFailures() {
        if (!calls.isShutdown) calls.pages.execute {
            val rows = runCatching { store.waiting.prune() }.getOrDefault(emptyList())
            if (rows.isEmpty() || failureWorker.isShutdown) return@execute
            val own = if (rows.any { it.getString("login") == WaitingFailures.Login.ACCOUNT.name }) runCatching { account.reporter() } else Result.success(null)
            failureWorker.execute {
                runCatching {
                    store.waiting.flush(requests.failures) { login ->
                        when (login) {
                            WaitingFailures.Login.HOUSEHOLD -> store.deviceToken()?.let(requests::reporter)
                            WaitingFailures.Login.ACCOUNT -> own.getOrElse { throw java.io.IOException(it) }
                            WaitingFailures.Login.GUEST -> null
                        }
                    }
                }
            }
        }
    }

    /** An error of the screens that ends the app (app-errors.ts). */
    /** The thumb of the remote's bar came back to the mark (#3769), as [TitleBar] says it: the phone's own touch
     * feedback, which asks for no permission. */
    fun tick() {
        val window = reactApplicationContext.currentActivity?.window ?: return
        window.decorView.post { window.decorView.performHapticFeedback(android.view.HapticFeedbackConstants.CLOCK_TICK) }
    }

    /** The pairing screen's window stays on while its code shows (#4635), so the screensaver of Fire OS or Google TV
     * doesn't pause the app before the Dono confirms. Only this window's flag: the player's views keep their own. */
    fun keepAwake(on: Boolean) {
        awake = on
        keepWindowOn(on)
    }

    private fun keepWindowOn(on: Boolean) {
        val activity = reactApplicationContext.currentActivity ?: return
        activity.runOnUiThread {
            val flag = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            if (on) activity.window.addFlags(flag) else activity.window.clearFlags(flag)
        }
    }

    fun crashed(failure: String) = AppCrashes.screens(reactApplicationContext, JSONObject(failure))

    override fun invalidate() {
        reactApplicationContext.removeActivityEventListener(picker)
        reactApplicationContext.removeActivityEventListener(csv)
        reactApplicationContext.removeActivityEventListener(playback)
        reactApplicationContext.removeLifecycleEventListener(fpsLifecycle)
        fpsMonitor.detach()
        PlaybackSettingsLink.open = null
        PlaybackSettingsLink.recover = null
        PlaybackSettingsLink.details = null
        HandToTv.tell = null
        if (PlaybackSettingsLink.downloads === downloads) PlaybackSettingsLink.downloads = null
        FinderStore.Refused.listener = null
        connectivity?.unregisterNetworkCallback(network)
        reactApplicationContext.runOnUiQueueThread {
            // The pages that come next say who is chosen in them.
            host?.page("chosen", "")
            remote.close()
            VolumeKeys.open = null
        }
        wholeTv?.shutdown()
        downloads.close()
        translations?.shutdown()
        calls.shutdownNow()
        failureWorker.shutdownNow()
        logos.shutdownNow()
        deliveryWorker.shutdownNow()
    }

    @Volatile private var editing = false
    @Volatile private var safeScreen = false

    fun editingForm(active: Boolean) { editing = active }

    fun updateScreen(safe: Boolean) { safeScreen = safe }

    private val updates = AppUpdates(context, {
        safeScreen && !editing && !remote.busy() && host?.busy() != true && !playback.active() &&
            reactApplicationContext.lifecycleState == com.facebook.react.common.LifecycleState.RESUMED &&
            calls.idle() && runCatching { !store.pendingSync() }.getOrDefault(false)
    })

    /** The title page shows what [body] would play, in the shape of [view], or was left (null) (#2803). */
    fun prepare(body: String?) {
        if (body == null) warmup?.leave()
        else if (!playback.active()) warmup?.prepare(JSONObject(body))
    }

    fun view(body: String) {
        fpsMonitor.detach()
        try {
            warmup?.handOver()
            val viewing = JSONObject(body)
            val start = viewing.remove("start")?.toString()
            reactApplicationContext.currentActivity?.let { playback.open(it, viewing.toString(), start) }
        } catch (error: Throwable) {
            fpsMonitor.attach(reactApplicationContext.currentActivity?.window)
            throw error
        }
    }

    fun control(action: String, body: String) {
        reactApplicationContext.runOnUiQueueThread {
            host?.let { return@runOnUiQueueThread it.page(action, body) }
            when (action) {
                "open" -> store.deviceToken()?.let { remote.connect(it, body) }
                "send" -> remote.send(body)
                "close" -> remote.close()
                "hand" -> HandToTv.player?.invoke(JSONObject(body))
                // The phone's side buttons belong to the TV while its remote is on the screen (#3036).
                "volume" -> VolumeKeys.open = if (body == "on") VolumeKeys { change ->
                    reactApplicationContext.emitDeviceEvent("FinderVolumeKey", change)
                } else null
            }
        }
    }

    /** The remote of the whole TV (#3145). None on a TV. */
    private val wholeTv = if (context.isTelevision()) null else
        WholeTv(store.wholeTvs, AndroidTvKeys, AndroidTvSearch(context), { context.onWifi() },
            link = { callLink(it, context.packageName) },
            mark = { address -> store.deviceToken()?.let { placeMark(it.substringBefore('.'), address) } }) { frame ->
            reactApplicationContext.emitDeviceEvent("FinderWholeTv", frame.toString())
        }

    fun wholeTv(action: String, body: String) { wholeTv?.act(action, JSONObject(body)) }

    private val practice by lazy { reactApplicationContext.getSharedPreferences("finder_voting", 0) }

    fun finishPractice() {
        practice.edit().putBoolean("four-gestures", true).apply()
    }

    override fun getConstants() = mutableMapOf<String, Any>(
        "practiced" to practice.getBoolean("four-gestures", false),
        "television" to reactApplicationContext.isTelevision(),
        "lowMemory" to reactApplicationContext.getSystemService(ActivityManager::class.java).isLowRamDevice,
        "origin" to ORIGIN
    )

    private fun login(action: String, body: String? = null): Pair<Int, String> {
        val builder = Request.Builder().url("$ORIGIN/api/tv/$action")
        // What it is, so that a phone never takes the place of a TV (#3035).
        if (action != "token")
            builder.header("X-Finder-Device", if (reactApplicationContext.isTelevision()) "android-tv" else "android-phone")
        if (action == "token") builder.header("Authorization", "Bearer ${requireNotNull(pending)}")
        builder.post((body ?: "{}").toRequestBody("application/json".toMediaType()))
        return client.newCall(builder.build()).execute().use {
            it.code to if (it.isSuccessful) it.body?.string().orEmpty() else ""
        }
    }

    /** Puts this phone or TV in a Casa, by any of the ways in. */
    private fun enterCasa(access: JSONObject): String {
        downloads.cancel()
        pending = null
        val entered = store.acceptGrant(access)
        reactApplicationContext.runOnUiQueueThread { host?.signedIn() }
        return entered
    }

    /** Whether the PIN was wrong or has to wait (#3675), for its page to say (`pinRefusal`). */
    private fun refusePin(promise: Promise, refused: PinRefused) =
        if (refused.wait == null) promise.reject("pin", "Wrong PIN") else promise.reject("wait", refused.wait.toString())

    /** What this app kept of the Casa it is no longer in. The Downloads and their protection stay (ADR 0014). */
    private fun forgetCasa() {
        reactApplicationContext.runOnUiQueueThread { remote.close() }
        downloads.cancel()
        pages.clear("")
        runCatching { VideoCache.clear(reactApplicationContext) }
    }

    /** Takes this phone or TV out of its Casa. */
    private fun leaveCasa() {
        reactApplicationContext.runOnUiQueueThread { remote.close() }
        pending = null
        downloads.cancel()
        last.clear()
        pages.clear("")
        runCatching { VideoCache.clear(reactApplicationContext) }
        val finish = requests.disconnect()
        deliveryWorker.execute {
            runCatching { finish() }
            retryDepartures()
        }
    }

    /** The Link da Casa that opened the app (#3206): [HouseholdLink] keeps its key. */
    private fun householdLink(input: JSONObject): JSONObject = when (input.getString("op")) {
        "abrir" -> {
            reactApplicationContext.currentActivity?.let { it.runOnUiThread(it::forgetHouseholdLink) }
            householdLink.open(if (input.has("link")) input.getString("link") else null)
        }
        "entrar" -> householdLink.enter(::leaveCasa, ::enterCasa)
        else -> error("Unsupported Casa link request")
    }

    /** Sua Conta (#2102): the Entrada pessoal's steps and reads. The tokens stay in PersonalAccount. */
    private fun personal(input: JSONObject, promise: Promise) {
        when (input.getString("op")) {
            "autorizar-perfil" -> {
                val status = requests.approveSelf(account, input.getString("device"), input.optString("person").ifEmpty { null })
                if (status == 401) promise.reject("pair", "Sign in again")
                else promise.resolve(JSONObject().put("ok", status == 200).put("confirm", status == null).toString())
            }
            "casa" -> {
                val act = input.getString("acao")
                val (status, data) = requests.householdShare(account, act, input.getString("casa"), input.optString("person").ifEmpty { null })
                promise.resolve(when {
                    status >= 500 -> return promise.reject("offline", "Casa access unavailable")
                    status != 200 -> JSONObject().put("refused", status)
                    act == "compartilhar" -> householdLinkScreen(JSONObject(data), reactApplicationContext)
                    else -> JSONObject(data)
                }.toString())
            }
            "edicoes" -> promise.resolve(account.edits(input, store::opens).toString())
            "leitor" -> promise.resolve(JSONObject().put("person", account.reader()).toString())
            "estado" -> promise.resolve(JSONObject().put("signedIn", account.signedIn())
                .put("casa", store.deviceToken() != null).put("person", account.person()).toString())
            "entrar" -> promise.resolve(account.start(casa = store.canPair()).toString())
            // Never in this app, so the page is where she is signed in; its address has no secret (#3198).
            "continuar" ->
                if (openBrowser(account.askBrowser(casa = store.canPair()))) promise.resolve("{}")
                else promise.reject("missing", "No browser")
            "voltar" -> promise.resolve(JSONObject().put("status", account.comeBack(input.getString("link")) { enterCasa(it) }).toString())
            "confirmar" -> promise.resolve(JSONObject().put("status", account.poll {
                // The Casa she entered meanwhile stays.
                check(store.canPair())
                enterCasa(it)
            }).toString())
            "sair" -> {
                account.signOut()
                pages.clear("conta:")
                promise.resolve("{}")
            }
            "site" -> {
                // The one-use link never crosses the bridge: the browser gets it here. Without one, the plain page,
                // where she signs in with Google.
                val path = input.getString("path")
                if (openBrowser(requests.siteLink(account, path, input.optString("person").ifEmpty { null }) ?: "$ORIGIN$path")) promise.resolve("{}")
                else promise.reject("missing", "No browser")
            }
            "ler" -> {
                val query = input.optJSONObject("query")
                    ?.let { q -> q.keys().asSequence().associateWith { q.getString(it) } }
                    .orEmpty()
                val previous = account.reader()
                val (status, data) = account.read(input.getString("path"), query)
                if (previous != account.reader() && account.reader() != null)
                    reactApplicationContext.emitDeviceEvent("FinderSync", null)
                if (status in 200..299) promise.resolve(data)
                else promise.reject(
                    when (status) {
                        401 -> "pair"
                        403, 404, 410 -> "missing"
                        else -> "offline"
                    },
                    "Personal read failed",
                )
            }
            "agir" -> {
                val body = input.getJSONObject("body")
                if (input.getString("path") in setOf("editar", "importar") && account.reader() != body.getString("person")) {
                    promise.reject("pair", "Personal grant changed")
                    return
                }
                val (status, data) = account.act(input.getString("path"), body.toString())
                if (status in 200..299) promise.resolve(data)
                else promise.reject(
                    when (status) {
                        401 -> "pair"
                        404 -> "missing"
                        400, 429 -> "refused"
                        else -> "offline"
                    },
                    // The server's code (name_required, rate_limited...), for the screen to say.
                    runCatching { JSONObject(data).optString("error") }.getOrDefault(""),
                )
            }
            else -> error("Unsupported personal request")
        }
    }

    /** What is hers in the profile of `person`, open on this phone by the Casa (#3680, `openedProfile` in personal.ts). */
    private fun openedProfile(input: JSONObject, promise: Promise) {
        val person = input.getString("person")
        val query = input.optJSONObject("query")?.let { q -> q.keys().asSequence().associateWith { q.getString(it) } }.orEmpty()
        val body = if (input.getString("op") == "agir") input.getJSONObject("body") else null
        // An edit kept for someone else never goes in this profile.
        if (input.getString("path") in setOf("editar", "importar")) require(body?.getString("person") == person)
        val (status, data) = requests.personal(person, input.getString("path"), query, body?.toString())
        if (status in 200..299) promise.resolve(data)
        else promise.reject(
            when (status) {
                401 -> "pair"
                403, 404 -> "missing"
                400, 429 -> if (body == null) "offline" else "refused"
                else -> "offline"
            },
            runCatching { JSONObject(data).optString("error") }.getOrDefault(""),
        )
    }

    /** The site's `url` in a browser, never in this app (#2788): the site's verified App Links would hand a page
     * of theirs straight back to it, over and over. The default browser, or the first one there is; false when
     * there is none, as on many TVs. */
    private fun openBrowser(url: String): Boolean {
        val packages = reactApplicationContext.packageManager
        val own = reactApplicationContext.packageName
        val probe = Intent(Intent.ACTION_VIEW, android.net.Uri.parse("https://")).addCategory(Intent.CATEGORY_BROWSABLE)
        val default = packages.resolveActivity(probe, android.content.pm.PackageManager.MATCH_DEFAULT_ONLY)
            ?.activityInfo?.packageName?.takeIf { it != own && it != "android" }
        val browser = default ?: packages.queryIntentActivities(probe, 0)
            .map { it.activityInfo.packageName }.firstOrNull { it != own } ?: return false
        return runCatching { reactApplicationContext.startActivity(browserIntent(url, browser)) }.isSuccess
    }

    /** What she has seen (#2152): `ler` a kept page, `gravar` one, `esquecer` those under a prefix or a person's (#2170). */
    private fun page(input: JSONObject): String? {
        val key = input.optString("key")
        return when (input.getString("op")) {
            "ler" -> pages.read(key)?.let { kept ->
                // Who watched last is this device's, newer than the kept profiles.
                val saved = JSONObject(kept)
                val roster = saved.optJSONObject("page")
                if (key.startsWith("perfis:") && roster != null) {
                    roster.remove("last")
                    last.read(roster.optString("household"))?.let { roster.put("last", it) }
                }
                saved.toString()
            }
            "gravar" -> pages.write(key, input.getJSONObject("saved").toString()).let { "{}" }
            "esquecer" -> {
                val person = input.optString("person")
                if (person.isEmpty()) pages.clear(input.optString("prefix")) else pages.forgetPerson(person)
                "{}"
            }
            else -> error("Unsupported page request")
        }
    }

    /** A Continuar no app not opened yet (#2577): only its finder:// link and when it lapses, so it survives
     * pairing in the browser and Android ending the process. The bridge reads it back on a plain launch. */
    private val continuation by lazy { reactApplicationContext.getSharedPreferences("finder_continuation", 0) }

    private fun transfer(input: JSONObject, paired: Boolean): Pair<Int, String> {
        if (paired) {
            val token = store.deviceToken() ?: return 403 to ""
            return requests.request("administrar", token, input.toString())
        }
        if (reactApplicationContext.isTelevision()) return 403 to ""
        return account.zip(input, importFile.upload(input))
    }

    fun accountZip(json: String, paired: Boolean, promise: Promise) {
        val input = JSONObject(json)
        val action = input.getString("action")
        if (action == "backup") {
            reactApplicationContext.runOnUiQueueThread {
                csv.choose(reactApplicationContext.currentActivity, CsvExport(input.getString("person"), "zip"), promise::resolve) {
                    transfer(input, paired)
                }
            }
            return
        }
        worker.execute {
            try {
                when (action) {
                    "start" -> promise.resolve(account.startZip().toString())
                    "poll" -> promise.resolve(account.pollZip())
                    "clear" -> {
                        account.clearZip()
                        promise.resolve("cleared")
                    }
                    "preview", "restore", "cancel" -> {
                        val (status, body) = transfer(input, paired)
                        promise.resolve(when (status) {
                            200 -> body
                            400, 413 -> "invalid"
                            401, 403 -> "denied"
                            409 -> "expired"
                            else -> "interrupted"
                        })
                    }
                    else -> promise.resolve("denied")
                }
            } catch (_: Exception) {
                promise.resolve("interrupted")
            } finally {
                if (action == "preview") importFile.clear()
            }
        }
    }

    fun saveTransfer(person: String, format: String, operation: String, promise: Promise) {
        reactApplicationContext.runOnUiQueueThread {
            csv.choose(reactApplicationContext.currentActivity, CsvExport(person, format), promise::resolve) {
                transfer(JSONObject().put("person", person).put("operation", operation)
                    .put("action", "files").put("step", "download"), true)
            }
        }
    }

    fun exportCsv(person: String, format: String, paired: Boolean, promise: Promise) {
        reactApplicationContext.runOnUiQueueThread {
            csv.choose(reactApplicationContext.currentActivity, CsvExport(person, format), promise::resolve) {
                val body = JSONObject().put("person", person).put("format", format)
                val token = store.deviceToken()
                when {
                    paired && token != null -> requests.request("administrar", token, body.put("action", "exportar").toString())
                    !paired && !reactApplicationContext.isTelevision() -> account.exportCsv(body)
                    else -> 403 to ""
                }
            }
        }
    }

    /**
     * A Relatório de falha of the screens (#2930, app-failure-report.ts): whether one about `watchers` may leave, or,
     * with a `report`, sends it on its own, and it waits here when it does not arrive (#2935). `running` says who is on the screen and which JavaScript runs, for a crash. It always answers, and
     * nothing the server says of it signs this device out.
     */
    private fun tellFailure(input: JSONObject, promise: Promise) {
        val watchers = input.optJSONArray("watchers")?.everyString().orEmpty()
        val guest = input.optBoolean("guest")
        input.optString("running").takeIf { it.isNotEmpty() }?.let { bundle ->
            AppCrashes.running(bundle)
            failureWorker.execute {
                runCatching { store.waiting.watching(watchers, guest) }
                promise.resolve("{}")
            }
            return
        }
        if (!input.has("report") && input.has("route")) {
            fpsMonitor.place(input.optString("route").ifEmpty { null }, watchers, guest)
            promise.resolve("{}")
            return
        }
        calls.pages.execute {
            val login = store.waiting.loginOf(guest)
            val bearer = requests.reporter(guest, store.deviceToken(), account)
            // The network takes its time apart from the screens' requests.
            failureWorker.execute {
                val report = input.optJSONObject("report")
                val answer = if (report == null)
                    JSONObject().put("automatic", runCatching { requests.failures.leave(bearer, watchers) }.getOrDefault(false))
                else JSONObject().also { requests.failures.tell(reactApplicationContext, Viewers(bearer, watchers, login), report) }
                promise.resolve(answer.toString())
            }
        }
    }

    /** "Relatar problema" of the app's pages (#2931): the sheet over the page, with the `report` of it. */
    private fun reportProblem(input: JSONObject) = reactApplicationContext.runOnUiQueueThread {
        val host = reactApplicationContext.currentActivity ?: return@runOnUiQueueThread
        val watchers = input.getJSONArray("watchers").everyString()
        val guest = input.getBoolean("guest")
        ReportSheet(host, Problem(requests.failures.reportOf(reactApplicationContext, input.getJSONObject("report")),
            input.optString("title").ifEmpty { null }, watchers, child = input.optBoolean("child"),
            // A Link da Sessão stands in a window of its own, over the page Android would picture.
            // Nor the Casa's password or link, on the screen of who may see them (#3206).
            picture = !guest && !input.optBoolean("secret")) {
            // With the login a change before it left.
            java.util.concurrent.FutureTask(java.util.concurrent.Callable<String?> {
                requests.reporter(guest, store.deviceToken(), account).also {
                    if (it == null && store.waiting.loginOf(guest) != WaitingFailures.Login.GUEST) throw java.io.IOException("No login now")
                }
            }).also(calls.pages::execute).get()
        }, failureWorker, requests.failures).show()
    }

    fun call(action: String, body: String?, promise: Promise) {
        if (action == "continuacao") {
            val held = body?.let { JSONObject(it).optString("held") }.orEmpty()
            if (body == null) promise.resolve(continuation.getString("held", null)?.let(JSONObject::quote) ?: "null")
            else {
                continuation.edit().apply { if (held.isEmpty()) remove("held") else putString("held", held) }.apply()
                promise.resolve("{}")
            }
            return
        }
        if (action == "atualizacao") {
            updates.act(JSONObject(requireNotNull(body)), reactApplicationContext.currentActivity, promise)
            return
        }
        if (action == "navegador") {
            // A page of the site the app has none for (#2788).
            val input = JSONObject(requireNotNull(body))
            val path = input.getString("path")
            // `chrome`: in no other browser (#4030).
            val open = if (input.optBoolean("chrome")) reactApplicationContext::openInChrome else ::openBrowser
            if (path.startsWith("/") && !path.startsWith("//") && open("$ORIGIN$path")) promise.resolve("{}")
            else promise.reject("missing", "No browser")
            return
        }
        if (action == "resenhasChrome") {
            runCatching {
                val browser = reactApplicationContext.reviewTab()
                if (body == null) (browser != null).toString()
                else {
                    val input = JSONObject(body)
                    requireNotNull(reactApplicationContext.currentActivity).openReviewTab(
                        requireNotNull(browser), input.getString("film"), input.optBoolean("show"))
                    "{}"
                }
            }.onSuccess(promise::resolve).onFailure { promise.reject("missing", "No Chrome tab") }
            return
        }
        if (action == "inicio-recusado") {
            // The Termos asked her before the player opened (#4327).
            StartGuard.measure {
                StartIntent.read(body)?.let { intent ->
                    val report = PlaybackStarts.refused(reactApplicationContext, intent)
                    failureWorker.execute {
                        StartGuard.measure { starts.keep(report) }
                        sendStarts()
                    }
                }
            }
            promise.resolve("{}")
            return
        }
        if (action == "traducao") {
            translations?.call(JSONObject(requireNotNull(body)), promise) ?: promise.resolve("unavailable")
            return
        }
        if (action == "tradutor") {
            // Whether the phone has it, or the text to open there (#3847).
            val text = body?.let { JSONObject(it).getString("text") }
            val intent = GoogleTranslate.intent(reactApplicationContext.packageManager, text.orEmpty())
            val activity = reactApplicationContext.currentActivity
            if (text == null) promise.resolve((intent != null).toString())
            else if (intent != null && activity != null && runCatching { activity.startActivity(intent) }.isSuccess) promise.resolve("{}")
            else promise.reject("missing", "No translator")
            return
        }
        if (action == "pagina") {
            calls.kept.execute {
                runCatching { page(JSONObject(requireNotNull(body))) }
                    .onSuccess { promise.resolve(it ?: "null") }
                    .onFailure { promise.reject("offline", "Unable to read saved page") }
            }
            return
        }
        if (action == "downloads" && body != null && JSONObject(body).has("kept")) {
            // A launch with no answer (#3170): [worker] may still wait for the server.
            calls.kept.execute {
                runCatching { store.lockProfiles(); downloads.list(null) }
                    .onSuccess(promise::resolve)
                    .onFailure { promise.reject("offline", "Unable to read the downloads") }
            }
            return
        }
        if (action == "falha") {
            tellFailure(JSONObject(requireNotNull(body)), promise)
            return
        }
        if (action == "link-da-casa" && JSONObject(requireNotNull(body)).getString("op") == "esquecer") {
            // Now, since [worker] may be entering by it, and there too, for one it has not opened yet.
            householdLink.forget()
            worker.execute { householdLink.forget() }
            promise.resolve("{}")
            return
        }
        if (action == "segredo") {
            val shown = JSONObject(requireNotNull(body))
            val activity = reactApplicationContext.currentActivity
            reactApplicationContext.runOnUiQueueThread {
                SecretScreen.show(activity, password = shown.getBoolean("password"), link = shown.getBoolean("link"))
            }
            promise.resolve("{}")
            return
        }
        if (action == "copiar") {
            copySecret(JSONObject(requireNotNull(body)).getString("text"), reactApplicationContext)
            promise.resolve("{}")
            return
        }
        if (action == "relatar") {
            reportProblem(JSONObject(requireNotNull(body)))
            promise.resolve("{}")
            return
        }
        calls.of(action, body?.let(::JSONObject)).execute {
            try {
                // A Link da Sessão travels without account, profile or pairing credentials.
                if (action == "convite") {
                    val request = Request.Builder().url("$ORIGIN/api/tv/convite")
                        .header("Origin", ORIGIN)
                        .post(requireNotNull(body).toRequestBody("application/json".toMediaType())).build()
                    client.newCall(request).execute().use {
                        if (it.isSuccessful) promise.resolve(it.body!!.string())
                        else promise.reject("offline", "Guest request failed")
                    }
                    return@execute
                }
                if (action == "conta") {
                    // A TV is shared: it stays paired with its Casa and never holds a person's own sign-in.
                    if (reactApplicationContext.isTelevision()) promise.reject("pair", "Personal sign-in is phone only")
                    else personal(JSONObject(requireNotNull(body)), promise)
                    return@execute
                }
                if (action == "pessoal") {
                    // The TV has its own routes for the pages it has.
                    if (reactApplicationContext.isTelevision()) promise.reject("missing", "Phone only")
                    else openedProfile(JSONObject(requireNotNull(body)), promise)
                    return@execute
                }
                if (action == "link-da-casa") {
                    promise.resolve(householdLink(JSONObject(requireNotNull(body))).toString())
                    return@execute
                }
                if (action == "edicoes-casa") {
                    val input = JSONObject(requireNotNull(body))
                    val pendingEdits = requests.exitEdits(input.getString("person"), input.getString("op"))
                    promise.resolve(JSONObject().put("pending", pendingEdits).toString())
                    return@execute
                }
                if (action == "sair") {
                    leaveCasa()
                    promise.resolve("{}")
                    return@execute
                }
                if (action == "download-space") {
                    val files = reactApplicationContext.filesDir
                    val available = if (files.canWrite() && supportsLocalVideo) files.usableSpace else -1L
                    promise.resolve(JSONObject().put("available", available).toString())
                    return@execute
                }
                if (action == "download-options") {
                    if (body != null) downloads.configure(JSONObject(body))
                    promise.resolve(downloads.preferences().toString())
                    return@execute
                }
                if (action == "downloads") {
                    if (body == null) store.lockProfiles()
                    if (body != null && JSONObject(body).has("pin")) {
                        val input = JSONObject(body)
                        try {
                            check(requests.unlockDownloads(input.getString("person"), input.getString("pin")))
                        } catch (refused: PinRefused) {
                            refusePin(promise, refused)
                            return@execute
                        }
                        promise.resolve("{}")
                        return@execute
                    }
                    requests.refreshDownloads()
                    promise.resolve(downloads.list(body))
                    return@execute
                }
                if (action == "cache") {
                    promise.resolve(VideoCache.configure(reactApplicationContext, JSONObject(body ?: "{}")).toString())
                    return@execute
                }
                if (action == "qualidade") {
                    // This device's maximum quality (#1952): read, or save a new resolution.
                    val resolution = body?.let { JSONObject(it).optInt("maxResolution") }
                    if (resolution != null) store.saveMaxResolution(resolution)
                    promise.resolve(JSONObject().put("maxResolution", store.quality().maxResolution).toString())
                    return@execute
                }
                if (action == "site-qr") {
                    // The TV (#2173): a QR of a page of the site, which the phone that reads it opens and signs in to.
                    promise.resolve(siteQr(JSONObject(requireNotNull(body)).getString("path"), reactApplicationContext).toString())
                    return@execute
                }
                if (action == "qr") {
                    val url = JSONObject(requireNotNull(body)).getString("url")
                    promise.resolve(finderQr(url, reactApplicationContext).toString())
                    return@execute
                }
                if (action == "catalogo-local") {
                    val data = JSONObject(requireNotNull(body))
                    val key = data.getString("key")
                    val preferences = reactApplicationContext.getSharedPreferences("finder_catalog", 0)
                    val memory = data.optJSONObject("memory")
                    if (memory != null) preferences.edit().putString(key, memory.toString()).apply()
                    promise.resolve(preferences.getString(key, "{}"))
                    return@execute
                }
                if (action == "ultimo") {
                    store.selectViewers(JSONObject(requireNotNull(body)))
                    last.save(body)
                    promise.resolve("{}")
                    return@execute
                }
                val token = store.deviceToken()
                if (action == "notas-pendentes") {
                    val input = JSONObject(requireNotNull(body))
                    val access = requireNotNull(token)
                    val author = JSONObject().put("person", input.getString("person"))
                    if (input.has("id")) store.viewingChoices(access, input)
                    if (input.optBoolean("mine")) runCatching { requests.sendViewings(access) }
                    promise.resolve(store.viewingChoices(access, author).toString())
                    return@execute
                }
                if (action == "assistida") {
                    val synced = requests.saveViewing(requireNotNull(token), JSONObject(requireNotNull(body)))
                    promise.resolve(JSONObject().put("pending", !synced).toString())
                    return@execute
                }
                if (action == "download") {
                    val data = JSONObject(requireNotNull(body))
                    if (data.has("discard")) {
                        downloads.discard(data.getString("person"), data.getString("discard"), data.getBoolean("saved"))
                        promise.resolve("{}")
                    } else if (data.has("retry")) {
                        requests.refreshDownloads()
                        downloads.retry(data.getString("person"), data.getString("retry"), requireNotNull(token))
                        promise.resolve("{}")
                    } else {
                        downloads.enqueue(data, requireNotNull(token))
                        promise.resolve("{}")
                    }
                    return@execute
                }
                if (action == "perfis" && token == null) {
                    promise.reject("pair", "Pair this device")
                    return@execute
                }
                val (status, data) = when (action) {
                    "codigo", "token" -> login(action)
                    "entrar" -> login(action, requireNotNull(body))
                    "amigos", "gosto",
                    "lista-criar", "lista-salvar",
                    "nome", "importar", "baixar", "administrar", "meu-perfil", "desbloquear", "perfis", "prateleiras", "perfil-fundo", "perfil", "lista", "estatisticas", "remover", "buscar", "explorar", "para-ver", "episodios", "sessao", "assistida", "titulo", "acao",
                    "sessoes", "sessao-ler", "sessao-votar", "sessao-contar", "sessao-editar", "hoje", "retomar",
                    "desmarcar-episodio", "diario", "termos-reproducao", "relatorios" ->
                        requests.request(action, requireNotNull(token), body)
                    else -> error("Unsupported device request")
                }
                // Debug measurement only. An explicit local request reads the live card before a tap.
                if (action == "prateleiras" && status in 200..299 && body != null && token != null) {
                    val dir = reactApplicationContext.filesDir
                    val flag = java.io.File(dir, "measure-arm")
                    if (flag.delete()) {
                        val access = token
                        val query = JSONObject(body)
                        val rows = JSONObject(data).optJSONArray("unfinished")
                        Thread {
                            val ask = java.io.File(dir, "measure-read")
                            val result = java.io.File(dir, "measure-card")
                            val part = java.io.File(dir, "measure-tmp")
                            repeat(600) {
                                Thread.sleep(200)
                                if (ask.delete()) {
                                    val point = runCatching {
                                        val list = requireNotNull(rows)
                                        val item = (0 until list.length()).map { list.getJSONObject(it) }.single {
                                            it.optInt("year") == 1977 && !it.optBoolean("dismissed") &&
                                                it.optInt("position") > 0 && it.isNull("episode")
                                        }
                                        check(query.isNull("attendees") || query.getJSONArray("attendees").length() == 1)
                                        val answer = requests.position(access, JSONObject().put("person", query.getString("person"))
                                            .put("film", item.getString("id")))
                                        val key = item.getString("title") + " (" + item.getInt("year") + ")"
                                        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(key.toByteArray())
                                        JSONObject().put("key", android.util.Base64.encodeToString(digest, android.util.Base64.NO_WRAP))
                                            .put("position", answer.getLong("position")).put("revision", answer.getJSONArray("revisions").getLong(0))
                                            .put("shown", item.getLong("position")).put("length", item.getLong("lengthMs"))
                                    }.getOrElse { JSONObject().put("failure", it.javaClass.simpleName) }
                                    part.writeText(point.toString())
                                    part.renameTo(result)
                                }
                            }
                        }.start()
                    }
                }
                // Before the page has the list, and looks for its downloads.
                if (action == "episodios" && status in 200..299) downloads.follow(data)
                if (action == "retomar" && status in 400..499 && status != 401) {
                    // A refused Continuar no app (#2571) names why; the device stays paired.
                    promise.resolve(data)
                    return@execute
                }
                if (action == "diario" && status in setOf(400, 404)) {
                    // Why the entry did not change (#2983), for the sheet to say.
                    promise.reject("refused", runCatching { JSONObject(data).optString("error") }.getOrDefault(""))
                    return@execute
                }
                pinRefused(status, data)?.takeIf { action == "desbloquear" }?.let {
                    refusePin(promise, it)
                    return@execute
                }
                if (status !in 200..299) {
                    val rejected = status == 401 || status == 410
                    if (rejected && token != null && action !in setOf("codigo", "entrar", "token")) forgetCasa()
                    promise.reject(when {
                        rejected -> "pair"
                        action == "amigos" && status == 404 -> "missing"
                        action == "amigos" && status in 400..499 -> "refused"
                        action == "importar" && status == 400 -> "file"
                        // The approval of the TV is over or never came, or her profile closed here: not a site that did not answer (#4231).
                        action == "administrar" && status in setOf(403, 423) &&
                            JSONObject(requireNotNull(body)).optString("action").startsWith("servico-") ->
                            if (status == 423) "locked" else "refused"
                        status in setOf(403, 404) && (!reactApplicationContext.isTelevision() ||
                            action in setOf("buscar", "explorar", "titulo", "episodios")) -> "refused"
                        (action == "prateleiras" || action == "sessao") && status in 400..499 && status != 408 -> "refused"
                        else -> "offline"
                    }, "Device request failed")
                    return@execute
                }
                val result = JSONObject(data)
                if (action == "relatorios") result.optJSONObject("reports")?.let {
                    store.waiting.leave(listOf(JSONObject(requireNotNull(body)).getString("person")), it.optBoolean("automatic"))
                }
                if (action == "administrar" && JSONObject(requireNotNull(body)).optString("action") == "compartilhar") {
                    promise.resolve(householdLinkScreen(result, reactApplicationContext).toString())
                    return@execute
                }
                if (action == "administrar" && JSONObject(requireNotNull(body)).optString("action") == "servico-codigo") {
                    promise.resolve(serviceCode(result, reactApplicationContext).toString())
                    return@execute
                }
                if (action == "administrar" && result.optBoolean("signedOut")) forgetCasa()
                when (action) {
                    "sessao-ler" -> {
                        val view = sessionScreen(result, reactApplicationContext)
                        promise.resolve(view.toString())
                        return@execute
                    }
                    "codigo" -> {
                        val screen = pairingScreen(result, reactApplicationContext.isTelevision(), reactApplicationContext)
                        pending = result.getString("pollToken")
                        promise.resolve(screen.toString())
                        return@execute
                    }
                    "token", "entrar" -> {
                        if (action == "token" && status == 202) {
                            promise.resolve("""{"status":"pending"}""")
                        } else {
                            require(status == 200)
                            promise.resolve(enterCasa(result))
                        }
                        return@execute
                    }
                }
                if (action == "perfis") {
                    if (!result.has("deviceName")) runCatching {
                        val name = android.provider.Settings.Global.getString(reactApplicationContext.contentResolver, "device_name")
                            ?.takeIf { it.isNotBlank() } ?: android.os.Build.MODEL
                        val input = JSONObject().put("name", name.take(48)).put("initial", true)
                        val (code, reply) = requests.request("nome", requireNotNull(token), input.toString())
                        if (code == 200) result.put("deviceName", JSONObject(reply).getString("deviceName"))
                    }
                    last.read(result.getString("household"))?.let { result.put("last", it) }
                    result.put("membershipUrl", membershipUrl(result.getString("household"), reactApplicationContext.isTelevision()))
                }
                promise.resolve(result.toString())
                if (action == "perfis") {
                    runCatching { requests.drain(requireNotNull(token)) }
                }
            } catch (_: java.net.SocketTimeoutException) {
                promise.reject("timeout", "Device request timed out")
            } catch (_: Exception) {
                promise.reject("offline", "Unable to read device data")
            }
        }
    }
}
