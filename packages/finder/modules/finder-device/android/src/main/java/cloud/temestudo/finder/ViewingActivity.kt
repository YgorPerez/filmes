package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.app.Activity
import android.app.AlertDialog
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.KeyEvent
import android.widget.*
import android.window.OnBackInvokedDispatcher
import android.view.View
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.decoder.ffmpeg.SpeechFfmpeg
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.ui.PlayerView
import com.facebook.react.bridge.Arguments
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONArray
import org.json.JSONObject

/** A viewing borrows the TV's connection to its phones. Replacing the prepared media keeps that viewing. */
open class ViewingActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    internal open val worker = Executors.newSingleThreadExecutor()
    private val casting by lazy { CastViewing.take(intent) }
    private val localProfile get() = if (casting == null) store else null
    private val original by lazy { casting?.grant?.viewing ?: JSONObject(intent.getStringExtra("viewing")!!) }
    private var handoff: CastHandoff? = null
    private var incoming: CastHandoff? = null
    private val session get() = castSession ?: original
    private var castSession: JSONObject? = null
    private val chooser get() = session.optString("chooser", session.getJSONArray("attendees").getString(0))
    private val films by lazy { session.optJSONArray("films") ?: org.json.JSONArray() }
    internal open val store by lazy { FinderStore(this) }
    internal open val downloads get() = PlaybackSettingsLink.downloads
    private var playerDownload: PlayerDownload? = null
    private val token: String? by lazy { casting?.id ?: store.deviceToken() }
    internal open val requests by lazy { FinderRequests(LiveSocket.http, store, grant = casting?.grant) }
    /** The TV's phones (#3035); none on a phone. */
    internal open val host: LiveHost? by lazy { if (casting == null) LiveHost.of(this) else null }
    private val controlled = object : LiveHost.Viewing {
        override val attendees get() = session.getJSONArray("attendees")
        override val closing get() = ended
        override fun receive(frame: JSONObject) = this@ViewingActivity.receive(frame)
    }
    private var remotes = emptyList<Remote>()
    private var connecting: ConnectPhone? = null
    /** Where the title's Media3 view goes: the phone's [PhoneVideo], or the TV's frame. */
    private lateinit var stage: FrameLayout
    private val phone get() = if (::stage.isInitialized) stage as? PhoneVideo else null
    private var titleView: PlayerView? = null
    /** The current title's Media3 state, kept across its sources. */
    private var media: TitlePlayback? = null
    private val offline by lazy { session.optBoolean("offline") }
    /** The backdrop, the title and the step until the first frame, or what failed. */
    private lateinit var loading: PlayerLoading
    private data class Source(val data: JSONObject, val url: String, val next: Int, val choices: List<Int>,
                              val video: VideoCache.Phone? = null, val local: Boolean = false, val manual: Boolean = false,
                              /** The same lookup across late list updates and the relay's direct fallback. */
                              val lookup: JSONObject = data) {
        /** What the app's engine holds for this source: the torrent, or the link it relays. */
        val torrent: String? get() = data.optString("relay").takeIf { it.isNotBlank() }
            ?: data.optJSONObject("torrent")?.optString("infoHash")?.lowercase()
        /** Its Via, or `link` for one that has none: what is said of a file that gave way, and nothing else of it. */
        val route: String get() = if (data.has("torrent")) "torrent" else if (data.has("linkId") || data.has("debridRef")) "debrid" else "link"
        /** The Real-Debrid link itself, when the engine relays it: what plays if the relay fails. */
        val direct: String? get() = data.optString("direct").takeIf { it.isNotBlank() }
        /** The one language the file says it has, as it names it. */
        val audioTag: String? by lazy {
            val detail = SourceDetail.list(data.optJSONArray("sourceDetails")).find { it.next == next }
            val tags = data.optJSONArray("audio")
            val audio = List(tags?.length() ?: 0) { tags!!.optString(it) } + detail?.audio.orEmpty()
            if (detail?.ambiguousAudio == true) null else audio.distinctBy(::language).singleOrNull()
        }
        /** The languages the file says it has. */
        private val saidAudio: JSONArray get() {
            val detail = SourceDetail.list(data.optJSONArray("sourceDetails")).find { it.next == next }
            val audio = JSONArray(detail?.audio.orEmpty())
            data.optJSONArray("audio")?.let { tags -> for (i in 0 until tags.length()) audio.put(tags.get(i)) }
            return audio
        }
        /** The same file read directly, when it comes by the engine's relay. */
        fun plain(): Source? = direct?.let { link ->
            val data = JSONObject(data.toString()).put("url", link)
            data.remove("direct")
            data.remove("relay")
            copy(data = data, url = link)
        }
        fun speaks(code: String) = speaksLanguage(saidAudio, code)
        /** The server's guess for a release that names no language: English alone, marked ambiguous. */
        val guessedAudio: Boolean get() =
            SourceDetail.list(data.optJSONArray("sourceDetails")).find { it.next == next }?.ambiguousAudio == true &&
                saidAudio.let { audio -> (0 until audio.length()).all { language(audio.optString(it)) == language("en") } }
        /** Nobody named its language: the server assumed one. */
        val assumesAudio: Boolean get() =
            data.optBoolean("assumedAudio") || SourceDetail.list(data.optJSONArray("sourceDetails")).find { it.next == next }?.assumedAudio == true
        /** Whether the file itself, and not a guess, says it has [code]. */
        fun promises(code: String): Boolean {
            // A fresh answer can contradict the older list of files.
            val tags = data.optJSONArray("audio")
            return !guessedAudio && if (tags != null && tags.length() > 0) speaksLanguage(tags, code) else speaks(code)
        }
        /** Whether the file itself says it has a language that is not [code]. */
        fun promisesBeside(code: String): Boolean {
            val tags = data.optJSONArray("audio")?.takeIf { it.length() > 0 } ?: saidAudio
            return !guessedAudio && !assumesAudio && tags.strings().any { language(it) != language(code) }
        }
        /** Whether the file says which languages it has, and [code] is none of them. */
        fun lacks(code: String) = saidAudio.length() > 0 && !speaks(code)
        /** What the player goes by for a track that says no language. */
        val said get() = SaidAudio(audioTag?.let(::language), saidAudio.strings().filter(::promises))
        /** What is told of it when its [tracks] lack the languages [wanted]. */
        fun leftFor(wanted: List<String>, tracks: Tracks) = LeftAudio(wanted, saidAudio.strings(), tracks.spokenAudio())
        val subtitles get() = ExternalSubtitle.list(data.optJSONArray("subtitles")) +
            ExternalSubtitle.list(data.optJSONArray("askedSubtitles")).map { it.asAsked() }
        /** The file by its hash, with its saved subtitle delay (#1943); null when the hash was not read. */
        val subtitleFile get() = SubtitleFile.of(data.optJSONObject("subtitleFile"))
        /** What the server asks this device to read of the file (#1945). */
        val subtitleNeeds get() = data.optJSONArray("subtitleNeeds")?.let { n -> List(n.length()) { n.optString(it) } }.orEmpty()
    }
    /** The engine that plays torrents without debrid; none in a build without it. */
    internal open val torrentEngine: TorrentEngine? by lazy { TorrentEngine.of(this, LiveSocket.http) }
    // Never shut down: a torrent opened after the viewing ended still has to close.
    internal open val torrentWorker: java.util.concurrent.Executor = Executors.newCachedThreadPool()
    /** The torrents this viewing opened and has not closed. */
    private val heldTorrents = mutableSetOf<String>()
    /** The torrent that played well: let go, it waits for the next play instead of closing (#2802). */
    private var playedWell: String? = null
    /** What the source being opened holds in the engine: no other race or late answer closes it. */
    private var loadingTorrent: String? = null
    /** What this play saw of each torrent file it opened or tried (#2588), told to the resolver. */
    private val observations = Observations()
    /** The codecs this device decodes, told to the resolver (#2588). */
    private val capabilities by lazy { mediaCapabilities() }
    /** Each file handed to the player, reported once to the anonymous ranking aggregates (#2594). */
    private val outcomes = PlaybackOutcomes(android.os.SystemClock::elapsedRealtime, { playbackContext() }, ::tellOutcome)
    /** This play from the tap to its first frame, its failure or her leaving (#3236). */
    private val stages = PlayStages(android.os.SystemClock::elapsedRealtime, { playbackContext() }, ::tellOutcome)
    private val deliveryMeasurement = DeliveryMeasurement()
    private fun tellDelivery(source: Source, result: String, rate: Long? = null) {
        StartGuard.measure {
            val attempt = source.data.optString("deliveryAttempt")
            if (attempt.isNotEmpty()) tellOutcome(JSONObject().put("deliveryAttempt", attempt)
                .put("deliveryResult", result).put("deliveryPath", if (source.direct == null) "direct" else "proxy")
                .putOpt("deliveryRate", rate))
        }
    }
    private fun tellOutcome(outcome: JSONObject) {
        val device = token ?: return
        runCatching { worker.execute { runCatching { requests.save("desfecho", device, outcome) } } }
    }
    /** The playback starts, for the 95 in 100 of each mode (#4327). */
    private val starts by lazy {
        PlaybackStarts.of(this, main, torrentWorker, { trace = PlaybackTrace() }) { said ->
            val device = token ?: throw java.io.IOException("No access")
            requests.request("desfecho", device, said.toString()).first
        }
    }
    /** How she asked for the title that begins next. */
    private var startedBy: StartIntent? = null
    /** Whether this title was watched whole, which proves the kind of TV it is on (#4028). */
    private var whole = WholePlay()
    /** Only the kind goes: nothing of the title, who watches or the Casa. */
    private fun tellKind() {
        val kind = tvKind() ?: return
        val device = token ?: return
        val journey = trace
        runCatching {
            worker.execute {
                // The next title watched whole tells it again.
                runCatching { requests.save("desfecho", device, JSONObject().put("finished", kind)) }
                    .onSuccess { if (!it) journey.note("tv_kind", "refused") }
                    .onFailure { journey.note("tv_kind", it.kind()) }
            }
        }
    }
    /** Why a file the player began to open was left before its picture (#5013). */
    private val fileStart = FileStart(SystemClock::elapsedRealtime) { trace }
    /** Relatórios de falha (#2930): what went wrong in this viewing. */
    private val failures by lazy { PlayFailures(this, torrentWorker) { requests.failures } }
    /** Media3's own code of the last failure of a file, for a play that ends without a film. */
    private var lastMedia = "media_error" to null as Int?
    /** The last file that failed, still the one to tell when the search after it finds nothing. */
    private var lastFailed: JSONObject? = null
    private var watch: PlayWatch? = null
    /** Media3 reports an error before the next file is looked for. */
    private var broke: PlaybackException? = null
    /** The film stopped, or its link broke. A file that this device does not play would be no better the second time. */
    private val mayReturn get() = broke?.let(::brokeOnTheWay) != false

    /** The failure on the screen: its code, the answer that named its file and the server's status. */
    private var shownFailure: Triple<String, JSONObject?, Int?>? = null
    private var problem: ReportSheet? = null

    /** The chooser first: the TV follows the switch of who is watching. */
    private fun people(): List<String> {
        download?.let { return listOf(it.person) }
        val audience = handoff?.audience ?: session.getJSONArray("attendees")
        return (listOf(chooser) + List(audience.length()) { audience.getString(it) }).distinct()
    }
    private fun viewers(device: String) = Viewers(requests.reporter(device), people())

    /** This play, as a report tells it. */
    private fun described(code: String, status: Int? = null): JSONObject {
        val at = titleView?.player?.currentPosition ?: media?.positionMs
        val said = JSONObject().put("operation", "playback").put("code", code).put("status", status)
            .put("position", at?.div(1000)).put("steps", trace.steps())
            .put("playbackStart", starts.playbackStart(media?.subtitleChoice, trace))
        val item = download
        if (item == null) {
            said.put("film", titleId.ifEmpty { null }).put("audio", language.preferred).put("subtitle", media?.subtitleChoice)
            episode?.report(said)
        } else {
            said.put("film", item.show ?: item.id)
            if (item.show != null) said.put("episodeId", item.id).put("season", item.season).put("episode", item.number)
        }
        return said
    }

    private fun tellFailure(code: String, data: JSONObject? = playingSource?.data, status: Int? = null, chosen: Pair<String, String>? = null) {
        shownFailure = Triple(code, data, status)
        if (casting != null) android.util.Log.w("FinderCast", "Playback: $code, status $status")
        val device = token?.takeUnless { casting != null || revoked } ?: return
        val failure = described(code, status)
        chosen?.let { (name, value) -> failure.put(name, value) }
        failures.tell(viewers(device), failure, failedFile(data))
    }

    /** This play as it is now, to be told later as [code] with what is known by then (#4057). The failure on the screen stays. */
    private fun holdFailure(code: String, source: Source): (String, JSONObject) -> Unit {
        val failure = described(code)
        val file = failedFile(source.data)
        return { name, value ->
            val device = token?.takeUnless { casting != null || revoked }
            if (device != null) failures.tell(viewers(device), failure.put(name, value), file)
        }
    }

    /** A play that takes over 8 s to reach its first frame, or is abandoned after 8 s (#4420, #4423). */
    private val slowStart = SlowStartWatch(android.os.SystemClock::elapsedRealtime, ::tellSlowStart)

    private fun tellSlowStart(took: Long) {
        val device = token?.takeUnless { revoked } ?: return
        val failure = described("slow_start").put("took", took)
        failures.tell(viewers(device), failure, failedFile(playingSource?.data ?: lastFailed))
    }

    /** What the picture and the pauses of the file in play add up to (#4057). */
    private var stutterWatch: StutterWatch? = null

    private fun lookForStutters(now: Long) {
        val watch = stutterWatch ?: return
        val player = titleView?.player as? androidx.media3.exoplayer.ExoPlayer ?: return
        val counts = player.videoDecoderCounters?.takeUnless { paused || player.playbackParameters.speed > 1 }
        counts?.ensureUpdated()
        watch.look(now, player.currentPosition, heldBy(player), waitsForFilm(player), player.isPlaying,
            counts?.renderedOutputBufferCount, counts?.droppedBufferCount ?: 0)
    }

    private fun waitsForFilm(player: Player) = !replacing && player.playWhenReady && player.playbackState == Player.STATE_BUFFERING

    /** The film ahead of her, in the player's memory and on the disk. */
    private fun heldBy(player: Player) = player.totalBufferedDuration + (media?.ahead?.heldMs(player.duration) ?: 0)

    /** [player] stopped or went on just now: the looks alone would round it to theirs (#5290). */
    private fun filmTurned(player: Player, ready: Boolean = false) {
        val held = maxOf(heldBy(player), media?.startedWith?.takeIf { ready } ?: 0)
        val now = SystemClock.elapsedRealtime()
        val waiting = waitsForFilm(player)
        stutterWatch?.turn(now, player.currentPosition, held, waiting, player.isPlaying)
        if (controls.prepared != null && cameFrom == null && player.playWhenReady && !paused && !replacing) {
            val before = stops.ms
            stops.turn(now, player.currentPosition, waiting)
            stages.stopped(stops.ms - before)
        }
    }

    /** Whether this title already said how it is not as she asked. */
    private var toldMissed = false

    /** What plays is not in the quality or the language she asked for (#4057), once nothing better comes by itself. */
    private fun tellMissed(source: Source, leaving: Boolean = false) {
        if (toldMissed || source.local || watched.ms < (if (leaving) MISSED_LEFT_MS else UPGRADE_MS)) return
        if (!leaving && (improving != null || cameFrom != null)) return
        toldMissed = true
        // A file she picked is as she asked.
        if (source.manual) return
        val wanted = exact?.marked ?: language.preferred
        // As is a track she turned to. A language the file promised and does not play is `wrong_audio`.
        val hers = media?.audioPicked == true || wanted?.let(source::promises) == true
        missedOf(source.data, exact?.height ?: ceiling, playingResolution(source.data, source.next), wanted, heard(source).takeUnless { hers })
            .forEach { (code, missed) -> holdFailure(code, source)("missed", missed) }
    }

    /** Whether this title already said that nobody knows its original language. */
    private var toldUnknown = false

    /** Nobody knows the original she asks for, and the voice is a guess (#6141). */
    private fun tellUnknown(playback: TitlePlayback) {
        if (toldUnknown || !playback.originalUnknown) return
        toldUnknown = true
        trace.note("track", "original_unknown", "origin" to if (playback.guessedOriginal.isNullOrEmpty()) "nothing" else "country")
        tellFailure("original_unknown")
    }

    /** "Relatar problema" (#2931): this play as it is now, with why it failed while that is on the screen. The film
     * stops there while she writes. */
    private fun reportProblem() {
        if (playingNow) overlay.toggle.performClick()
        problem = ReportSheet(this, problemNow(), torrentWorker, requests.failures).apply {
            overlay.reporting = true
            setOnDismissListener { overlay.reporting = false }
            show()
        }
    }

    private fun problemNow(): Problem {
        val device = token?.takeUnless { casting != null || revoked }
        val (code, data, status) = shownFailure?.takeIf { loading.failed } ?: Triple("reported", playingSource?.data, null)
        val file = failedFile(data)
        val said = described(code, status).put("file", file?.put("link", failures.link(file.getString("id"))))
        return Problem(requests.failures.reportOf(this, said), download?.title ?: filmTitle, people()) { device?.let(requests::reporter) }
    }

    /** Reads why the link of [source] failed, before another file takes its place. */
    private fun testLink(source: Source) {
        lastFailed = source.data
        val device = token?.takeUnless { casting != null || revoked || source.local } ?: return
        val file = source.data.optString("fileId").takeIf { it.isNotBlank() } ?: return
        // A torrent closes with its failure, and asking for it would open it again.
        val url = (source.direct ?: source.url).takeUnless { source.data.has("torrent") }
        failures.test(viewers(device), file, url, source.video, trace)
    }

    /** A Download that does not play: it has no resolver's file and no link to read. */
    private fun tellDownload(error: PlaybackException) {
        val code = mediaCode(error)
        trace.media(cause = code)
        tellFailure(code, null)
    }

    /** The alternatives preparing side by side after a failure (#2588). */
    private var race: SourceRace<JSONObject, Pair<JSONObject, VideoCache.Phone?>>? = null
    /** The [resolution] the race answers to: another one started since, and its answers are late. */
    private var raceRequest = 0
    /** Reads the frames of the seek-bar thumbnails (#1948) on this device. */
    internal open val frameReaders: FrameReaders = KeyFrameReaders()
    internal open val thumbnailWorker: java.util.concurrent.Executor by lazy {
        Executors.newSingleThreadExecutor { job ->
            Thread(job, "seek-thumbnails").apply {
                isDaemon = true
                priority = Thread.MIN_PRIORITY
            }
        }
    }
    private val thumbnails by lazy { SeekThumbnails(java.io.File(cacheDir, "seek-thumbnails"), frameReaders, thumbnailWorker,
        failed = { trace.note("thumbnails", it?.kind() ?: "no_frame", "status" to it?.status()) }) }
    private var prepared: Source? = null
    private val successor get() = prepared?.data?.optJSONObject("nextEpisode")
    private var monitoring: AutoCloseable? = null
    @Volatile private var revoked = false
    private val ended get() = revoked || isFinishing || isDestroyed
    internal var trace = PlaybackTrace()
        private set
    internal fun diagnostics() = trace.read()
    private var operation = "start"
    /** The next request to the resolver is sent once: one that nobody answers is asked again by the wait it is part of. */
    private var once = false
    @Volatile private var resolution = 0
    private var generation = 0
    private val ready = ReadyPlayer()
    private val nextEpisode = NextEpisode(this, main, ::report)
    private val controls = ViewingControls(::savePosition) {
        remember()
        refreshControls()
        report()
    }
    private var episode: EpisodePlayback? = null
    private var nextButton: Button? = null
    private lateinit var episodesButton: Button
    private val playerEpisodes get() = prepared?.data?.let { it.optJSONArray("allEpisodes") ?: it.optJSONArray("seasonEpisodes") }
    /** Our controls over the title, the same on phone and TV (#1941). */
    private lateinit var overlay: PlayerControls
    /** "Pular resumo" and "Pular abertura" from the episode's Marcadores (#1946). */
    private lateinit var skip: SkipButton
    /** The language she wanted, looked for while another plays (#2704). */
    private lateinit var languageOffer: LanguageOffer
    private var ageRating: AgeRatingCard? = null
    /** In picture-in-picture: no button over the small window. */
    private var floating = false

    /** Whether the title on screen plays; at its end Media3 still wants to, and it does not. */
    private val playingNow get() = if (controls.prepared != null) controls.player?.isPlaying == true
        else titleView?.player?.let { it.playWhenReady && it.playbackState != Player.STATE_ENDED } == true

    /** The title is on its way: its details, language, subtitle and quality are already hers to choose (#3466). */
    private val arriving get() = download == null && controls.prepared == null && ::loading.isInitialized && loading.loading

    /** On a TV a panel she has open keeps the focus; the screen under it takes it once it closes. */
    private fun holdLoadingFocus() {
        if (isTelevision() && !overlay.panel.isOpen) loading.holdFocus()
    }

    private fun focusAction() {
        if (isTelevision() && !overlay.panel.isOpen && !loading.focusQuestion()) loading.action.requestFocus()
    }

    private fun refreshControls() {
        if (!::overlay.isInitialized) return
        // For the moment the picture takes to change, the controls stay as they were.
        if (picking?.taking == true && controls.prepared == null && !loading.isShown) return
        val online = controls.prepared
        val local = titleView?.player?.takeIf { download != null }
        when {
            // The end keeps the controls: play watches it again.
            online != null -> overlay.update(online.currentPosition, online.duration, playingNow, !replacing, online.media3?.bufferedPosition?.toInt() ?: 0)
            local != null -> overlay.update(local.currentPosition.toInt(),
                local.duration.takeIf { it != androidx.media3.common.C.TIME_UNSET }?.toInt() ?: 0,
                playingNow, localReady, local.bufferedPosition.toInt())
            else -> overlay.update(0, 0, false, false)
        }
        overlay.opening = arriving
        // Until the episode shows, and while it changes, each keeps its place: the buttons before it do not move.
        val coming = episode != null && (controls.prepared == null || replacing)
        fun Button.offer(now: Boolean, held: Boolean) {
            visibility = if (now) View.VISIBLE else if (held) View.INVISIBLE else View.GONE
        }
        nextButton?.offer(controls.player != null && successor != null && !replacing, coming || successor != null)
        episodesButton.offer(download?.show != null ||
            (controls.prepared != null && !replacing && (playerEpisodes?.length() ?: 0) > 0), coming)
    }

    /**
     * Without IntroDB's markers the resolver names the episode's file (`audioFile`): the audio this
     * device plays of it feeds its Impressão do áudio (#1947), uploaded when the file stops playing.
     */
    private fun listen(source: Source) {
        val playback = media ?: return
        val file = source.data.optString("audioFile").takeIf { it.isNotEmpty() && episode != null }
        if (playback.heard?.file == file) return
        uploadHeard()
        playback.heard = file?.let(::HeardAudio)
    }

    @Volatile private var reading: Pair<Source, FileReading>? = null

    /** Reads of the source's file what the server asked for its subtitles (#1945), once per source. */
    private fun readFile(source: Source) {
        if (reading?.first == source) return
        stopReading()
        val playback = media ?: return
        val file = source.subtitleFile ?: return
        val device = token ?: return
        if (source.subtitleNeeds.isEmpty()) return
        // The play this reading belongs to: another may be on when it fails.
        val trace = trace
        val wifi = WifiCheck(this)
        val read = FileReading(file, source.url, source.subtitleNeeds, torrentWorker,
            // The speech puts the subtitle on the screen in its time, and takes minutes; this is for the next time.
            { mayRead(wifi) && playback.speechSync?.reads != true },
            send = { requests.subtitles(device, it) },
            failed = { trace.note("embedded_text", it.kind(), "status" to it.status()) }, clock = readingClock)
        reading = source to read
        read.start(playback)
    }

    /** A file she picked gets ready beside the film, and goes before the text of the one in play (#3915). */
    internal open fun mayRead(wifi: WifiCheck) = picking == null && wifi.now()

    /** What the readings beside the film go by, and what decodes the sound of one: a test has its own. */
    internal open val readingClock get() = ReadingClock()
    internal open val speechDecoder: (androidx.media3.common.Format) -> SpeechDecoder get() = ::SpeechFfmpeg

    /** Reads parts of the file for their speech (#5438), as [readFile] does its text, which waits for it. */
    private fun speechAhead(source: Source, playback: TitlePlayback, audio: String, cancelled: () -> Boolean): SpeechAhead {
        val wifi = WifiCheck(this)
        // What is read here is not kept: it would take the place of the film on the disk. A link that asks for headers keeps nothing.
        val files = source.video?.takeIf { it.did == null } ?: androidx.media3.datasource.DefaultHttpDataSource.Factory()
        return SpeechAhead(files.createDataSource(), android.net.Uri.parse(source.url), audio, speechDecoder, cancelled,
            { !plenty.yes || !mayRead(wifi) }, readingClock)
    }

    private fun stopReading() {
        val (_, read) = reading ?: return
        reading = null
        media?.let(read::stop)
    }

    /** Sends what was heard of the file, once; the server answers the markers on the next play. */
    private fun uploadHeard() {
        val playback = media ?: return
        val heard = playback.heard ?: return
        playback.heard = null
        val body = episode?.resolve(0) ?: return
        val token = token ?: return
        torrentWorker.execute {
            val points = heard.upload() ?: return@execute
            runCatching { requests.save("impressao", token, body.put("audioFile", heard.file).put("points", points)) }
        }
    }

    /** The online title while it is on screen, whole. */
    private fun marked() = controls.prepared?.takeIf { controls.player != null && !replacing && !floating }

    private fun markers(): EpisodeMarkers? {
        val playing = marked() ?: return null
        return EpisodeMarkers.of(prepared?.data?.optJSONObject("markers"), playing.duration.toLong())
    }

    /** The skip on offer where the online title is, and the next episode's countdown once its credits start. */
    private fun followMarkers() {
        val online = marked()
        val source = prepared
        val view = titleView
        val markers = markers()
        val position = online?.currentPosition?.toLong() ?: 0L
        skip.update(markers, position)
        val offered = markers?.skipAt(position)?.label
        if (offered != toldSkip) {
            toldSkip = offered
            report()
        }
        if (online == null || source == null || view == null || markers?.inCredits(position) != true) return
        if (!online.isPlaying || overlay.panel.isOpen || nextEpisode.offered) return
        // A withheld episode is asked about here and shows nothing: the comments alone wait for the end.
        if (source.data.has("nextEpisode")) offerEnding(titleId, source, view) else offerNext(titleId, source, view)
    }

    /** Credits may advance before the last frame. Keep their countdown when the player reaches the end. */
    private fun offerEnding(id: String, source: Source, view: PlayerView) {
        if (!nextEpisode.offered) offerNext(id, source, view)
        if (episode != null && !session.optBoolean("noConversation")) nextEpisode.comments(titlePage(conversation = true))
    }

    /** The rating as the film starts, while nothing of ours is over it. */
    private fun followRating() {
        val card = ageRating ?: return
        val playback = media ?: return
        val player = marked()?.media3
        val playing = player?.playWhenReady == true && player.playbackState == Player.STATE_READY
        val clear = playing && !overlay.shown && !overlay.panel.isOpen && !overlay.reporting && !loading.isShown &&
            !languageOffer.shown && !nextEpisode.shown && incoming == null && !skip.shown && !overlay.telling
        card.follow(playing, clear, playback.cues?.placed.orEmpty(), playback.appearance)
    }

    /** The skip the phones' remotes know of, by its label. */
    private var toldSkip: String? = null

    /** The next episode's countdown, or its button when autoplay is off or the viewing is paused. */
    private fun offerNext(id: String, source: Source, view: PlayerView) {
        val next = source.data.optJSONObject("nextEpisode") ?: return decideWithheld(id, view)
        val autoplay = !paused && broughtToEnd !== view && (session.optJSONObject("playbackProfile")?.optBoolean("autoplay", true) ?: true)
        val missing = next.optJSONObject("missing")
        nextEpisode.show(next.getString("code"), autoplay, missing?.getString("code"), find = {
            if (!ended && titleView === view && missing != null) play(id, missing)
        }) {
            countedIn = nextEpisode.counted
            if (!ended && titleView === view) play(id, next)
        }
        if (nextEpisode.counting && next.isNull("airDate")) holdUntilAired(next.getString("episode"), view)
    }

    /** The day the next one airs was not known as this one opened: the count stops when the site by now says that it is
     *  still to come. With no answer it goes on (#4413). */
    private fun holdUntilAired(next: String, view: PlayerView) {
        askNextDay { answer, failure ->
            failure?.let { android.util.Log.w("Finder", "next episode's day: ${it.optString("error")}") }
            val waits = answer?.optString("stillToAir") == next
            if (waits && !ended && titleView === view && nextEpisode.counting) nextEpisode.cancelCountdown()
        }
    }

    /** What the site knows by now of the episode that follows, or why it did not say. False with nobody to ask. */
    private fun askNextDay(done: (JSONObject?, JSONObject?) -> Unit): Boolean {
        val body = episode?.resolve(0)?.put("navigationOnly", true) ?: return false
        val device = token ?: return false
        worker.execute {
            val answer = runCatching { requests.resolve(device, body) }
            main.post { done(answer.getOrNull(), answer.exceptionOrNull()?.let(::failedSource)) }
        }
        return true
    }

    /** The episode that follows, when its day had not come as this one opened (#4691). */
    private val withheld get() = prepared?.data?.optString("stillToAir")?.takeIf { it.isNotEmpty() && successor == null }

    /** The last ask of [decideWithheld]: the play, and whether it had ended. */
    private var decided: Pair<PlayerView, Boolean>? = null

    /** The episode ended and the site was not heard on the withheld one: for the remotes it is still this title. */
    private var deciding = false

    /** At the credits, and again at the end for a day that turned meanwhile: the site says whether the withheld episode
     *  airs by now, and it is offered as any other. With no answer in time it stays withheld. */
    private fun decideWithheld(id: String, view: PlayerView) {
        val next = withheld ?: return
        val now = view to (controls.player == null)
        if (decided == now) return
        decided = now
        var waiting = true
        fun answered(answer: JSONObject?, failure: JSONObject?) {
            if (!waiting) return
            waiting = false
            failure?.let(::tellNextDay)
            if (ended || titleView !== view) return
            // An answer to the credits' ask leaves the end's one waiting.
            if (decided == now) deciding = false
            val aired = answer?.optJSONObject("nextEpisode")?.takeIf { it.optString("episode") == next }
            if (aired != null && successor == null) {
                prepared?.data?.put("nextEpisode", aired)
                refreshControls()
            }
            // During the credits the ticker offers it, and after a replay nothing does.
            val offers = successor != null && controls.player == null && !replacing && !nextEpisode.offered
            if (offers) prepared?.let { offerEnding(id, it, view) } else report()
        }
        val asked = askNextDay(::answered)
        deciding = asked && now.second
        if (asked) main.postDelayed({ answered(null, JSONObject().put("error", "network_timeout")) }, AIRED_WAIT_MS)
        if (now.second) report()
    }

    /** Nobody sees it, and the episode stays withheld: only its Relatório de falha says why. */
    private fun tellNextDay(failure: JSONObject) {
        val code = failure.getString("error")
        val status = failure.optInt("status").takeIf { it > 0 }
        trace.note("next_day", code, "status" to status)
        val device = token?.takeUnless { revoked } ?: return
        failures.tell(viewers(device), described(code, status), failedFile(null))
    }

    private fun requestNext() {
        val next = successor ?: return
        if (nextEpisode.offered) nextEpisode.start()
        else if (next.has("missing")) offerNext(titleId, prepared ?: return, titleView ?: return)
        else play(titleId, next)
    }

    private fun showTransport() {
        if (!::overlay.isInitialized) return
        refreshControls()
        overlay.show()
    }

    /** After a failure the loading screen offers another source, or the same again. */
    private fun sourceAction(failed: Boolean) {
        loadingChoice = null
        loading.alternative.visibility = View.GONE
        loading.action.text = if (choices.size > 1) "Trocar fonte" else "Tentar novamente"
        loading.action.visibility = if (failed) View.VISIBLE else View.GONE
        if (failed) focusAction()
    }

    /** The step before the first frame: once the source opened, whether the buffer has begun to fill. */
    private fun loadingStep() {
        if (!loading.loading || controls.prepared != null || download != null) return
        val player = titleView?.player ?: return
        if (player.playbackState != Player.STATE_BUFFERING) return
        if (recovering) return
        if (player.bufferedPosition > player.currentPosition) loading.buffer(sourceNote)
        else loading.connect(sourceNote)
        cancelAction()
    }
    private var offlineTracks: LiveTracks? = null
    private var choices = emptyList<Int>()
    private val sourceNames = SourceNames()
    private var active = 0
    private var external: Intent? = null

    private var qualityOffer: AlertDialog? = null

    private fun offerAutomatic() {
        val fixed = exact ?: return
        if (ended || offline || isFinishing || qualityOffer != null) return
        ++resolution
        cancelOpening()
        race?.cancel()
        cancelBackup()
        stopLanguageSearch()
        stopImproving()
        val label = resolutionLabel(fixed.height)
        val dialog = AlertDialog.Builder(this)
            .setTitle("Nenhuma fonte em $label abriu.")
            .setMessage("Na qualidade automática, o Finder pode tentar outras resoluções.")
            .setNegativeButton("Manter $label", null)
            .setPositiveButton("Usar qualidade automática", null)
            .show().cinemaDialog()
        qualityOffer = dialog
        dialog.setOnDismissListener { if (qualityOffer === dialog) qualityOffer = null }
        val automatic = dialog.getButton(AlertDialog.BUTTON_POSITIVE)
        automatic.setOnClickListener {
            if (qualityOffer !== dialog || !dialog.isShowing || exact !== fixed) return@setOnClickListener
            qualityOffer = null
            dialog.dismiss()
            pickQuality(null, null)
        }
        automatic.isFocusableInTouchMode = true
        automatic.requestFocus()
    }

    private fun fileActions(message: String, details: String? = null) {
        only = null
        behind = null
        offerAutomatic()
        starts.failed(StartFailure.MEDIA)
        stages.failed()
        slowStart.failed()
        active = 0
        recovering = false
        sourceAction(failed = true)
        loading.action.text = when (choices.size) {
            0 -> "Tentar novamente"
            1 -> "Escolher fonte"
            else -> "Trocar fonte"
        }
        val vlc = external?.takeIf { it.resolveActivity(packageManager) != null }
        val hint = if (vlc == null) details
            else listOfNotNull(details, "O Finder mantém sua posição. O progresso no VLC não volta ao Finder.").joinToString("\n")
        loading.message(message, hint)
        offerSearchDetails()
        if (vlc != null) loading.offer(loading.action.text.toString(), "Abrir no VLC")
        focusAction()
    }
    /** She chose the source on its way, or its quality: its notice says so (#2097). */
    private var chosenSource = false
    /** She chose it in a phone's remote, which shows it: the TV says nothing over the film once it opens. */
    private var chosenOnPhone = false
    private val quietChoice get() = chosenSource && chosenOnPhone
    /** A source failed since the last one played or she chose: the one on its way replaces it. */
    private var fellBack = false
    /** Why the player left the source that the one in play took the place of, for Detalhes. */
    private var previous: PlaybackRecovery.LeftSource? = null

    /** What failed before her choice is not what it replaces. */
    private fun chose() {
        chosenOnPhone = fromPhone
        chosenSource = true
        fellBack = false
        changed(PlaybackRecovery.SourceChange())
    }
    private var completedFilm = false
    /** The resolution of the last source that played, for the phone's result. */
    private var played: Int? = null
    private var titleId = ""
    private var filmTitle: String? = null
    /** [titleId] as the server tells it for the chooser (#2057): the pause screen's, Detalhes' and the rating's. */
    private var filmDetails: JSONObject? = null
    private var anime: AnimeAudio? = null
    private var animeProfile: JSONObject? = null
    private val preferences get() = animeProfile ?: session.optJSONObject("playbackProfile")
    private val plan get() = preferences?.let { FinderPlaybackPlan.of(it) }

    private fun prepareAudio(id: String, episode: JSONObject?) {
        val base = session.optJSONObject("playbackProfile")
        anime = if (casting == null && AnimeAudio.owns(titleCard(), base) && session.optJSONObject("resume")?.has("subtitlesOff") != true)
            AnimeAudio(this, chooser, id.takeIf { episode != null }) else null
        animeProfile = base?.let { anime?.profile(it) }
    }

    private fun keepVoice(code: String) {
        val choice = anime ?: return
        if (episode == null || code.isBlank() || code == "und") return
        choice.keep(code)
        val device = token ?: return
        val body = JSONObject().put("person", chooser).put("film", titleId).put("language", code)
        worker.execute {
            val reason = try {
                if (requests.save("audio-anime", device, body)) {
                    choice.synced(code)
                    return@execute
                }
                "refused"
            } catch (failure: Exception) {
                failure.kind()
            }
            main.post {
                trace.note("track", "anime_audio_" + reason)
                tellFailure("wrong_audio")
            }
        }
    }

    private fun chooseSource() {
        loadingChoice?.let { (first, _) ->
            loadingChoice = null
            loading.alternative.visibility = View.GONE
            return first()
        }
        if (replacing) return
        recovering = false
        if (choices.none { it != active }) return retrySource()
        // Her own choice starts the count of files that did not open again.
        resetAttempts()
        stalls = 0
        openSources()
    }

    private fun openSources() {
        // The bar is away with nothing to play: here Opções leads to the sources and the qualities too.
        overlay.openMenu("Opções", SOURCES) {
            listOf(MenuRow(SOURCES, R.drawable.player_list, list = sources()), MenuRow(PlayerOptions.QUALITY, R.drawable.player_quality, list = qualities(null))) +
                optionMenu()
        }
    }

    private fun remember() {
        val current = controls.player ?: return
        media?.remember(current)
    }

    private var download: Download? = null
    // Only this activity can produce this marker. Never accept a file path from the resolver.
    private val localSource = JSONObject()
    private var localFailed = false

    private fun availableCopy(body: JSONObject): java.io.File? {
        if (phone == null || localFailed || chosenSource || exact?.anyAudio == true || body.optInt("from") != 0 || body.optBoolean("refresh") ||
            body.getJSONArray("attendees").length() != 1 || body.getJSONArray("attendees").getString(0) != chooser)
            return null
        return localProfile?.localFile(chooser, playedTitle(body.getString("film")))?.takeIf { it.length() > 0 }
    }

    private var completion: Long? = null
    private var lastPosition: Int? = null
    private var ratePrevious: Button? = null

    private var localReady = false
    private var localEnded = false

    private fun saveDownload(done: Boolean) {
        if (!done && (!localReady || localEnded)) return
        val item = download ?: return
        val player = titleView?.player ?: return
        val duration = player.duration.takeIf { it != androidx.media3.common.C.TIME_UNSET }?.toInt() ?: 0
        val ms = player.currentPosition.toInt().coerceAtLeast(0)
        if (done || (duration > 0 && ms * 10L >= duration * 9L)) {
            if (completion != null) return
            val at = System.currentTimeMillis()
            lastPosition = null
            completion = at
            store.record(item, 0, true, at = at)
            store.keepPlace(item, 0)
        } else if (ms != lastPosition) {
            completion = null
            lastPosition = ms
            store.record(item, ms)
            store.keepPlace(item, ms)
        }
    }

    private fun offerDownload(person: String, current: Download) {
        val library = store.libraryIfUnlocked(person) ?: return finish()
        val next = current.next(library) ?: return
        val code = "T${next.season}E${next.number}"
        // An older download cannot prove the last episode of a season.
        val expected = current.successorCode.ifEmpty {
            if (current.season == next.season) "T${current.season}E${current.number + 1}" else ""
        }
        val missing = expected.takeUnless { it == code }
        // A download may stay offline through its premiere. Use the same civil day as the server.
        val today = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.ROOT).apply {
            timeZone = java.util.TimeZone.getTimeZone("America/Sao_Paulo")
        }.format(java.util.Date())
        nextEpisode.show(code, next.airDate <= today && !paused && broughtToEnd !== titleView && store.autoplay(person), missing, online = true, find = {
            if (store.libraryIfUnlocked(person) == null) return@show finish()
            val lookup = JSONObject().put("findShow", current.show).put("person", person)
                .put("code", expected).put("title", current.title.substringBefore(" · "))
            setResult(RESULT_OK, Intent().putExtra("playback", lookup.toString()))
            finish()
        }) {
            if (!ended) playDownload(person, next.id)
        }
    }

    private fun playDownload(person: String, film: String) {
        val current = store.libraryIfUnlocked(person)?.firstOrNull { it.goesBy(film) } ?: return finish()
        val file = store.localFile(person, current.id) ?: return finish()
        loading.done()
        overlay.panel.close()
        download = current
        describeTitle()
        lastPosition = null
        completion = null
        releaseTitle()
        val playback = TitlePlayback(runCatching { store.localPlan(person) }.getOrNull())
        localProfile?.appearance(person)?.let { playback.appearance = it }
        // Where she stopped: on this device, else what her shelves said as the app opened the film (#2918).
        val place = store.localPlace(person, film)
            ?: session.optInt("position").takeIf { session.optString("film") == film }
        playback.restore(place ?: 0)
        playback.volume = volumeOf(person, current.show ?: current.id)
        media = playback
        val view = titleView(this, playback)
        val player = view.createTitlePlayer(playback)
        starts.begin(current.id, startedBy ?: StartIntent(nextEpisode.trigger, SystemClock.elapsedRealtime()), own = true)
        startedBy = null
        starts.watch(player, playback)
        attach(view)
        offlineTracks = LiveTracks(player)
        localReady = false
        localEnded = false
        var dark = false
        val picture = PictureWatch()
        fun broken(error: PlaybackException) {
            // Media3 may already have reset its position by the time it reports the failure.
            val position = player.currentPosition
            if (position in 1L..Int.MAX_VALUE.toLong() && (player.duration <= 0 || position <= player.duration)) {
                savePosition()
            }
            localReady = false
            tellDownload(error)
            starts.failed(StartFailure.MEDIA)
            loading.message("Não foi possível reproduzir o título baixado.")
            showTransport()
        }
        fun leaveDark(error: PlaybackException) {
            dark = true
            player.stop()
            broken(error)
        }
        lookForPicture = { now -> if (!dark) missingPicture(picture, player, promised = true, now)?.let(::leaveDark) }
        player.addListener(object : Player.Listener {
            override fun onRenderedFirstFrame() {
                picture.shown = true
            }

            override fun onTracksChanged(tracks: Tracks) {
                if (titleView !== view || dark) return
                noPicture(tracks)?.let { return leaveDark(it) }
                // A pick in the panel applies only once Media3 reselects: its check follows here.
                refreshPanels()
                if (tracks.groups.isNotEmpty()) playback.selectTracks(player, tracks)
            }

            override fun onPlayerError(error: PlaybackException) {
                if (titleView !== view || dark) return
                broken(error)
            }

            override fun onEvents(source: Player, events: Player.Events) {
                if (titleView !== view) return
                if (events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED)) {
                    phone?.refreshAction()
                    if (source.playWhenReady) nextEpisode.clear()
                }
                if (source.playbackState == Player.STATE_READY && !source.playWhenReady &&
                    (events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED) || events.contains(Player.EVENT_POSITION_DISCONTINUITY) ||
                        events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED))) saveDownload(false)
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (titleView !== view || dark) return
                when (state) {
                    Player.STATE_READY -> {
                        if (!localReady) readThumbnails(current.id, thumbnailIdentity(null, file.absolutePath), file.absolutePath, player.duration) { titleView === view }
                        localReady = true
                        refreshControls()
                        localEnded = false
                        phone?.refreshAction()
                        lookForTvs()
                    }
                    Player.STATE_ENDED -> if (!localEnded) {
                        localEnded = true
                        showTransport()
                        phone?.refreshAction()
                        finishDownload(person, current)
                    }
                }
            }
        })
        playback.open(player, file.absolutePath)
        player.setPlaybackSpeed(playback.speed)
        player.prepare()
    }

    private fun finishDownload(person: String, current: Download) {
        saveDownload(true)
        val at = completion
        if (!ended && current.show != null) {
            offerDownload(person, current)
            nextEpisode.comments(titlePage(conversation = true))
        }
        if (at == null || ended || store.deviceToken() == null || !store.member(person)) return
        fun rate() {
            askNota(current.title) { rating ->
                store.record(current, 0, true, rating, at)
                ratePrevious?.visibility = View.GONE
            }
        }
        if (!nextEpisode.offered) return rate()
        val button = ratePrevious ?: overlay.action("Avaliar episódio anterior", R.drawable.player_rate) {}.also { ratePrevious = it }
        button.visibility = View.VISIBLE
        button.setOnClickListener {
            nextEpisode.cancelCountdown()
            titleView?.player?.pause()
            rate()
        }
    }

    private fun picture() = Picture(this, download?.show ?: download?.id ?: titleId)

    /** [placed] is already on the stage. */
    private fun attach(view: PlayerView, placed: Boolean = false, same: Boolean = false) {
        // The tracks on a second page of Legenda were the last file's; Aparência da legenda is about any.
        if (overlay.panel.page != APPEARANCE) overlay.panel.first()
        remotePanels.first()
        picture().applyTo(view, overlay.panel.isOpen)
        titleView = view
        placeCues(view)
        if (same) return
        // The picture takes its shape once the video says it, under controls that stay where they are.
        view.subtitleView?.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> if (titleView === view) placeCues(view) }
        val phone = phone
        if (placed) {
            // Taken off the stage, it would lose its picture.
            view.layoutParams = FrameLayout.LayoutParams(-1, -1)
            phone?.turnTo(view)
        } else if (phone != null) phone.show(view) else stage.addView(view, 0, FrameLayout.LayoutParams(-1, -1))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (intent.hasExtra(CastViewing.EXTRA) && (casting == null || !supportsCastConnect())) {
            super.finish()
            return
        }
        starts.resume(savedInstanceState?.getString(STARTS))
        startedBy = StartIntent.read(intent.getStringExtra("start"))
        listenForBack()
        if (!offline) {
            // Keep the caller authorized while a temporary chooser is on screen.
            monitoring = casting?.attach(this) ?: store.monitor(token ?: return finish(), session) {
                revoked = true
                runOnUiThread { if (!isDestroyed && !isFinishing) finish() }
            } ?: return finish()
            getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(network)
            if (!session.has("film")) keepEngine()
        }
        loading = PlayerLoading(this, LiveSocket.http).apply {
            action.setOnClickListener { chooseSource() }
            alternative.setOnClickListener {
                if (loadingChoice == null) {
                    val intent = external ?: return@setOnClickListener
                    if (!revoked && !ended) try {
                        startActivity(intent)
                    } catch (_: SecurityException) {
                        alternative.visibility = View.GONE
                    } catch (_: android.content.ActivityNotFoundException) {
                        alternative.visibility = View.GONE
                    }
                    return@setOnClickListener
                }
                val (_, second) = loadingChoice ?: return@setOnClickListener
                loadingChoice = null
                alternative.visibility = View.GONE
                second?.invoke()
            }
        }
        val television = isTelevision()
        if (!television && !session.has("film")) return finish()
        val phone = if (television) null else PhoneVideo(this) { offline || !ended }
        phone?.playback = { media }
        stage = phone ?: FrameLayout(this)
        overlay = PlayerControls(this, television)
        val layout = PlayerFrame(this, stage, overlay)
        layout.addView(loading, FrameLayout.LayoutParams(-1, -1))
        overlay.onSeek = { value ->
            broughtToEnd = titleView.takeIf { television && nearEnd(value) }
            seekTo(value)
        }
        if (!television) overlay.onJump = { value ->
            broughtToEnd = titleView.takeIf { nearEnd(value) }
            if (broughtToEnd != null && nextEpisode.counting) nextEpisode.cancelCountdown()
            seekTo(value)
        }
        overlay.thumbnails = { at, radius -> thumbnails.stripAt(at, radius) }
        overlay.onBack = ::finish
        overlay.onDetails = ::openDetails
        overlay.onPanel = { open ->
            loading.hold(open)
            titleView?.let { picture().applyTo(it, open) }
        }
        overlay.onUnfocused = { if (loading.isShown) loading.holdFocus() }
        loading.above = overlay::focusTop
        loading.below = overlay::focusBar
        // Subtitles keep clear of the bars while they show.
        overlay.onShown = { shown ->
            if (shown) ageRating?.leave()
            titleView?.let(::placeCues)
        }
        // The line on screen is not of the point she is going to, and the frame and its time cover it.
        overlay.onPreview = { on -> titleView?.subtitleView?.visibility = if (on) View.INVISIBLE else View.VISIBLE }
        overlay.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> titleView?.let(::placeCues) }
        // A sample line stands in while Aparência da legenda is open and no cue shows.
        overlay.panel.onPage = { page ->
            val looking = changesTheLook(page)
            if (!looking) flushAppearance()
            overlay.previewCaptions(looking)
            media?.sample = looking
            titleView?.let(::placeCues)
        }
        layout.addView(overlay, FrameLayout.LayoutParams(-1, -1))
        loading.onHidden = { if (overlay.shown) overlay.settleFocus() }
        loading.onStopped = { main.post(::report) }
        ageRating = AgeRatingCard(this).also { it.attach(layout, television) }
        skip = SkipButton(this, television) { target -> seekTo(target.toInt()) }
        skip.attach(layout)
        languageOffer = LanguageOffer(this, television, ::acceptLanguage, ::declineLanguage)
        languageOffer.attach(layout)
        val toggle = if (offline) Button(this).apply {
            setOnClickListener {
                val local = titleView?.player ?: return@setOnClickListener
                if (local.playbackState == Player.STATE_ENDED) {
                    nextEpisode.clear()
                    broughtToEnd = null
                    local.seekTo(0)
                    local.playWhenReady = true
                } else local.playWhenReady = !local.playWhenReady
                if (!local.playWhenReady) saveDownload(false)
                refreshControls()
            }
        } else controls.playPauseButton(this, {
            completedFilm = false
            broughtToEnd = null
            nextEpisode.clear()
        }, { playChange() }) { !replacing }
        val back = Button(this).apply { setOnClickListener { seek(-10000) } }
        val forward = Button(this).apply { setOnClickListener { seek(10000) } }
        overlay.attachTransport(back, toggle, forward)
        attachBarActions()
        phone?.onFloating = { active ->
            floating = active
            if (active) ageRating?.leave()
            overlay.pictureMode(active)
            languageOffer.floating(active)
        }
        setContentView(layout)
        overlay.focusToggle()
        // The clock and the seek bar follow the title on screen, local or online.
        main.post(object : Runnable {
            override fun run() {
                if (ended) return
                refreshControls()
                followMarkers()
                followRating()
                loadingStep()
                loading.estimate()
                tellOffers()
                replay?.let(::followReplay)
                main.postDelayed(this, 500)
                checkStall()
                starts.look()
                lookForPicture(android.os.SystemClock.elapsedRealtime())
                lookForStutters(android.os.SystemClock.elapsedRealtime())
                if (playingSource != null) watch?.look()
                thumbnails.pace(networkToSpare(), android.os.SystemClock.elapsedRealtime())
            }
        })
        if (phone != null) {
            WindowCompat.getInsetsController(window, window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
            val film = session.getString("film")
            if (offline) return playDownload(session.getString("person"), film)
            play(film)
            return
        }
        if (offline) return playDownload(session.getString("person"), session.getString("film"))
        if (casting != null) beginTitle(session.getString("film"), session.optJSONObject("episode"), session.opt("position") as? Int)
        else if (session.has("film")) play(session.getString("film"))
        else loading.message(if (sent == null) "Escolha o título no celular conectado a esta TV." else "Abrindo o título do celular…")
        if (host == null && casting == null) return
        host?.let {
            remotes = it.remotes
            it.attach(controlled)
        }
        sent?.let {
            cast(it)
            leaveUnlessCast()
        }
        main.post(object : Runnable {
            override fun run() {
                report()
                // Her own remote also gives the sound back.
                if (isTelevision()) showVolume()
                main.postDelayed(this, 2500)
            }
        })
    }

    private fun attachBarActions() {
        val (volume, quality, voice, subtitles, episodes) = PlayerOptions.bar
        val (next, options) = PlayerOptions.bar.takeLast(2)
        if (isTelevision()) volumeButton = overlay.action(volume, R.drawable.player_volume) {
            if (!ended && !replacing) overlay.openPanel(volume, { listOfNotNull(media?.volume?.section()) }, "volume")
        } else overlay.attachVolume { media?.volume }
        showVolume()
        // A download is one file.
        if (!offline) overlay.attachQuality {
            if (!ended && !replacing) overlay.openPanel(quality, ::qualitySections, "quality")
        }
        showQuality()
        overlay.action(voice, R.drawable.player_speech) {
            if (!ended && !replacing) overlay.openPanel(voice, ::voiceSections, "audio")
        }
        overlay.action(subtitles, R.drawable.player_tracks) {
            if (ended || replacing) return@action
            overlay.openPanel(subtitles, ::subtitleSections, "subtitles")
        }
        episodesButton = overlay.action(episodes, R.drawable.player_list) {
            openEpisodes(episodes)
        }.apply { visibility = View.GONE }
        if (!offline) nextButton = overlay.action(next, R.drawable.player_next) {
            if (!replacing && controls.player != null) requestNext()
        }.apply { visibility = View.GONE }
        overlay.action(options, R.drawable.player_options) {
            if (!ended && !replacing) overlay.openMenu(options, rows = ::optionMenu)
        }
    }

    /** The TV's, which opens the panel; the phone's are in its controls (#3649). */
    private var volumeButton: Button? = null

    /** Ver na TV (#3768): the TVs are looked for once a film plays here. */
    private var toTv: HandToTv? = null
    /** The film goes on on a TV, or on the phone that took it from this one (#3767): the place there is the one that counts now. */
    private var elsewhere = false

    /** Ver aqui (#3767): the title came from the TV, which has its place until the picture is here and it lets go. */
    private var coming: JSONObject? = null
    private var cameOnce = false
    private var pictureHere = false
    /** What reads the title's place from the server. */
    private var comingPlace: JSONObject? = null

    /** The first picture of a title that came from the TV. */
    private fun arrived() {
        val title = coming?.takeUnless { pictureHere } ?: return
        lookForTvs()
        val pages = toTv ?: return
        pictureHere = true
        pages.here(title) { answered ->
            if (!answered) trace.note("from_tv", "no_answer")
            keepPlace(title)
        }
    }

    /** A file whose picture this phone does not play gives its sound alone: it did not open here, and the TV goes on. */
    private fun soundAlone(tracks: Tracks): Boolean {
        if (coming == null || pictureHere || tracks.groups.isEmpty() || tracks.isTypeSelected(C.TRACK_TYPE_VIDEO)) return false
        trace.note("from_tv", "no_picture")
        tellFailure("media_decoding_format_unsupported")
        Toast.makeText(this, "Não foi possível abrir aqui. O título continua na TV.", Toast.LENGTH_LONG).show()
        finish()
        return true
    }

    /** The TV let go, or did not answer: the server refuses what a player that stayed behind writes after this. */
    private fun keepPlace(title: JSONObject, again: Boolean = false) {
        val body = comingPlace ?: return
        if (ended || coming !== title) return
        worker.execute {
            val saved = runCatching {
                check(!revoked)
                requests.position(requireNotNull(token), body)
            }.onFailure { if (!again) trace.note("from_tv", it.kind(), "status" to it.status()) }.getOrNull()
            main.post {
                if (ended || coming !== title) return@post
                if (saved == null) {
                    main.postDelayed({ keepPlace(title, again = true) }, CONFIRM_AGAIN_MS)
                    return@post
                }
                coming = null
                checkpoint = PlaybackCheckpoint(saved, retries)
                savePosition()
            }
        }
    }

    /**
     * Ver aqui (#3767): a phone shows what plays here. This player keeps the place, closes on the title's page and
     * answers; from then on only the phone writes. Another title by now goes on.
     */
    private fun leaveToPhone(frame: JSONObject) {
        val phone = frame.getString("controller")
        val same = frame.getString("film") == titleId && frame.optString("episodeId") == episode?.id.orEmpty()
        if (!same) {
            host?.letGo(phone)
            return
        }
        fun leave() {
            if (elsewhere) return
            elsewhere = true
            titlePage()?.invoke() ?: finish()
            host?.letGo(phone)
        }
        titleView?.player?.playWhenReady = false
        nextEpisode.clear()
        // A file on its way would save the place again once it took over.
        if (picking != null) {
            ++resolution
            cancelOpening()
            dropPick()
        }
        if (checkpoint == null || controls.player == null || offline) leave()
        else checkpointPosition(false) { leave() }
    }

    private fun lookForTvs() {
        if (phone == null || toTv != null || token == null) return
        toTv = HandToTv(this, object : HandToTv.Film {
            private var playing = false

            override fun hold(done: (JSONObject, String) -> Unit, failed: () -> Unit) {
                val sent = sentTitle() ?: return failed()
                overlay.panel.close()
                nextEpisode.clear()
                playing = titleView?.player?.playWhenReady == true
                titleView?.player?.playWhenReady = false
                refreshControls()
                val (title, name) = sent
                if (offline) {
                    saveDownload(false)
                    val item = download ?: return failed()
                    // The TV reads where she stopped before this phone would say it by itself.
                    worker.execute {
                        val unsent = runCatching {
                            requests.refreshDownloads()
                            store.unsent(item)
                        }.onFailure { trace.note("to_tv", it.kind()) }.getOrDefault(true)
                        main.post { if (!ended) if (unsent) failed() else done(title, name) }
                    }
                } else checkpointPosition(false) { saved -> if (saved) done(title, name) else failed() }
            }

            override fun goOn(reason: String?) {
                reason?.let { trace.note("to_tv", it) }
                if (playing) titleView?.player?.playWhenReady = true
                refreshControls()
                picking?.held?.let { take ->
                    picking?.held = null
                    take()
                }
            }

            override fun failed(reason: String) = trace.note("to_tv", reason)

            override fun accepted() {
                elsewhere = true
                finish()
            }

            override fun offered() = overlay.panel.refresh()
        })
    }

    /** What plays here, at its place, as a TV takes it, and its name. None while nothing plays, nor in a play that keeps
     * no place, nor without a connection. */
    private fun sentTitle(): Pair<JSONObject, String>? {
        val local = download
        val at = if (local != null) titleView?.player?.takeIf { localReady && !localEnded }?.currentPosition?.toInt()
            else controls.player?.takeIf { checkpoint != null && !replacing }?.currentPosition
        if (at == null || getSystemService(ConnectivityManager::class.java)?.activeNetwork == null) return null
        val (film, line) = currentFilm()
        val title = JSONObject().put("film", local?.show ?: local?.id ?: titleId).put("position", at.coerceAtLeast(0))
        if (local?.show != null) title.put("episodeId", local.id).put("season", local.season).put("episode", local.number)
        else episode?.report(title)
        return title to listOfNotNull(film.title, line).joinToString(" · ")
    }

    /** Volume (#3556), as [person] left it for [film], a série's for all its episodes. */
    private fun volumeOf(person: String, film: String) = TitleVolume(if (casting == null) this else null, person, film).apply {
        changed = ::showVolume
        rerouted = { refreshPanels() }
    }

    /** The TV's own sound out counts as well: a phone's remote takes that one (#3769). */
    internal fun showVolume() {
        if (!::overlay.isInitialized) return
        val tv = getSystemService(AudioManager::class.java)?.isStreamMute(AudioManager.STREAM_MUSIC) == true
        volumeButton?.volumeIcon(tv || media?.volume?.silent == true)
        overlay.showVolume()
    }

    private fun openEpisodes(title: String) {
        if (ended || replacing) return
        val sections = episodeSections(title) ?: return
        nextEpisode.clear()
        overlay.openPanel(title, sections, "episodes")
    }

    /** One Temporada at a time, first the one that plays; none without the list, or when it lacks this episode. */
    private fun episodeSections(title: String): (() -> List<PanelSection>)? {
        val choices = download?.let { downloadedEpisodes(it) } ?: onlineEpisodes()
        val seasons = choices.keys.sorted()
        val playing = seasons.indexOfFirst { season -> choices.getValue(season).any { it.selected } }
        if (playing < 0) return null
        var index = playing
        return {
            val season = seasons[index]
            buildList {
                if (seasons.size > 1) {
                    val picker = PanelStepper("Temporada $season", "‹", "›",
                        { index = (index + seasons.size - 1) % seasons.size },
                        { index = (index + 1) % seasons.size }, "Temporada anterior", "Próxima temporada")
                    add(PanelSection("season", title, stepper = picker))
                }
                add(PanelSection("episodes", title, choices.getValue(season)))
            }
        }
    }

    private fun onlineEpisodes(): Map<Int, List<PanelChoice>> {
        val items = playerEpisodes ?: return emptyMap()
        return List(items.length()) { items.getJSONObject(it) }.groupBy({ it.getInt("season") }) { item ->
            val current = item.getBoolean("current")
            val unavailable = item.optBoolean("unavailable")
            val label = item.getString("label") + if (unavailable) " · Indisponível" else ""
            PanelChoice(label, current, enabled = !unavailable) {
                closePanels()
                if (!current) play(titleId, item)
            }
        }
    }

    private fun downloadedEpisodes(current: Download): Map<Int, List<PanelChoice>> {
        val library = store.libraryIfUnlocked(current.person) ?: return emptyMap()
        return library.filter { it.show == current.show }
            .sortedBy { it.number }.groupBy({ it.season }) { item ->
                val selected = item.id == current.id
                PanelChoice(item.title, selected) {
                    overlay.panel.close()
                    if (!selected) {
                        saveDownload(false)
                        playDownload(current.person, item.id)
                    }
                }
            }
    }

    /** The panels open in the phones' remotes (#3765): the same rows, with nothing over the film here. */
    private val remotePanels: RemotePanels = RemotePanels({ name ->
        if (ended || replacing || controls.player == null) null else when (name) {
            "voice" -> RemotePanels.Source("Voz", ::voiceSections)
            "subtitles" -> RemotePanels.Source("Legenda", ::subtitleSections)
            "quality" -> RemotePanels.Source(PlayerOptions.QUALITY, ::qualitySections)
            "episodes" -> remoteEpisodes()
            "details" -> RemotePanels.Source("Detalhes", ::detailSections)
            "options" -> RemotePanels.Source(OPTIONS, ::remoteOptions)
            else -> null
        }
    }, { generation }) { frame -> casting?.channel?.report(frame) ?: host?.say(controlled, frame) }

    /** Episódios in a phone's remote (#3766); none for a film. */
    private fun remoteEpisodes(): RemotePanels.Source? {
        if (episode == null && download?.show == null) return null
        val title = "Episódios"
        var sections = episodeSections(title)
        return RemotePanels.Source(title) {
            // The list comes with the source, which may open after the panel.
            if (sections == null) sections = episodeSections(title)
            sections?.invoke() ?: listOf(PanelSection("episodes", title, note = "A TV não tem a lista de episódios desta série."))
        }
    }

    private fun remoteOptions() = remoteOptions(::speedPanel,
        titleView?.let { view -> { picture().section(view, overlay.panel.isOpen) } }, media?.volume) {
        val reports = requests.failures
        RemoteReport(problemNow(), torrentWorker, { reports.words(it.bearer(), it.people) },
            { reports.ask(it.bearer(), it.people, it.report, null, null) },
            { kind, status -> trace.note("report", kind, "status" to status) }, remotePanels::follow)
    }

    /** A phone's row is being taken: its remote shows what changed, and the TV says nothing over the film. */
    private var fromPhone = false

    private fun askedPanel(frame: JSONObject) {
        fromPhone = true
        try {
            remotePanels.receive(frame)
            // The TV's own panel, when it is open too, shows what she changed.
            if (frame.optString("do") == "take") overlay.panel.refresh()
        } finally {
            fromPhone = false
        }
    }

    private fun refreshPresets() {
        if (!isTelevision()) return
        val profile = media?.plan ?: plan
        val choices = if (shownMedia == null || profile == null) emptyList()
            else languagePresets(panelSections(forPresets = true), profile, originals()) { caption ->
                picking?.presetCaption = caption
            }
        overlay.showPresets(choices) {
            if (!ended && !replacing) overlay.openPanel("Voz e legenda", ::panelSections, "audio")
        }
    }

    private fun refreshPanels() {
        refreshPresets()
        overlay.panel.refresh()
        remotePanels.follow()
    }

    private fun closePanels() {
        overlay.panel.close()
        remotePanels.close()
    }

    /** Voz (#2949): one list, of the file's audio, the other sources' and the languages the app can look for. */
    private fun voiceSections() = panelSections().filter { it.key == "audio" }

    /** Legenda (#3549, #3655): the subtitles, then the pages of their time and of Aparência, which a source with none has not. */
    private fun subtitleSections() = panelSections().filterNot { it.key == "audio" }

    /** What plays now: the online title's Media3, or the download's. */
    private val shownMedia get() = controls.prepared?.media3 ?: titleView?.player?.takeIf { download != null }

    private fun panelSections() = panelSections(forPresets = false)

    private fun panelSections(forPresets: Boolean): List<PanelSection> {
        val sections = mutableListOf<PanelSection>()
        val playback = media
        val view = titleView
        val shown = shownMedia
        val source = prepared
        sections += trackSections(shown, playback, ::tell, { tracks, turn ->
            val take = { track: Track, name: String ->
                if (casting == null) {
                    starts.picked(playing = true)
                    turn(track, name)
                }
            }
            if (offline || (source == null && download != null)) audioSection(tracks, plan?.lists, originals(), take)
            else voicesOf(source?.data ?: JSONObject(), tracks, take, forPresets)
        }, ::appearanceMenu, ::keepTurn) {
            view?.let { playback?.style(it) }
            report()
        }
        if (shown != null) return sections
        fun waiting(key: String, title: String) = PanelSection(key, title, note = "O vídeo ainda está abrindo.")
        sections += if (download != null || offline) waiting("audio", "Voz")
            else languageSection(language.preferred ?: language.profile, plan?.lists ?: NO_LISTS, originals(), ::pickAudio)
        if (arriving && playback != null) {
            sections += captionSection(playback, ::pickCaption)
            sections += subtitleOptions(null, ::appearanceMenu)
        } else sections += waiting("subtitles", "Legenda")
        return sections
    }

    /** The languages the title in play was made in, as the server told them. */
    private fun originals() = language.originals.ifEmpty { media?.originalAudio.orEmpty() }

    /** Voz of a source. While another voice is on its way, a tap on the one that plays cancels it, and one of the file's own replaces it. */
    private fun voicesOf(data: JSONObject, tracks: () -> List<Track>, take: (Track, String) -> Unit, forPresets: Boolean): PanelSection {
        val coming = picking?.pick?.takeIf { it.kind == PickKind.VOICE }
        val opened = beforePick?.takeIf { coming != null }?.language ?: language
        fun stay() {
            if (coming == null) return
            closePanels()
            cancelPick()
        }
        return sourceAudioSection(data, choices, active, tracks, { track, name ->
            if (coming == null) take(track, name)
            else if (track.group.isTrackSelected(track.index)) {
                stay()
                keepTurn(track)
            }
            else {
                undoVoice()
                dropVoice()
                take(track, name)
            }
        }, plan?.lists ?: NO_LISTS, originals(), opened.asked, coming?.asked?.language.takeUnless { forPresets }, blockedFiles,
            ::stay, if (download == null) ::pickAudio else null, ::switchSource)
    }

    /**
     * She picked an audio language (#2636): the file's track in it, when it has one; else the
     * resolver is asked for a source in it, from where the play is, as Qualidade asks again.
     */
    private fun pickAudio(code: String) {
        if (casting != null) return
        if (ended || replacing || offline) return
        closePanels()
        dropSlow()
        val under = picking
        if (under?.pick?.kind == PickKind.VOICE && under.pick.asked.language == code) return
        starts.picked(controls.prepared != null)
        undoVoice()
        beforePick = BeforePick(pickedAudio, recalledAudio, pickedEarlier, language, exact, turnedVoice())
        keepVoice(code)
        pickedAudio = code
        recalledAudio = null
        pickedEarlier = false
        language = playLanguage().also { it.learn(JSONArray(language.originals), null) }
        // From here on the language comes before the quality, and no other plays in the one she picked now.
        exact = exact?.let { ExactQuality(it.height, now = it.now, nearest = it.nearest) }
        val playback = media
        playback?.speak(code)
        val shown = controls.prepared?.media3
        val track = shown?.currentTracks?.available(C.TRACK_TYPE_AUDIO)?.firstOrNull { language(it.language) == language(code) }
        if (shown != null && playback != null && track != null) {
            playback.selectTracks(shown, shown.currentTracks, prepared?.said)
            // Her own file has it: a file on its way for another voice is not wanted. It is no word on a quality.
            if (under?.pick?.kind == PickKind.VOICE) dropVoice()
            rememberVoice(code)
            tell(switchNotice(Switch.Audio(languageName(code))))
            return
        }
        // The voices of a search under way wait for this pick to find nothing.
        val kept = keptVoices.takeIf { controls.prepared == null }
        if (controls.prepared != null) savePosition() else restRecovery()
        operation = "language"
        resetAttempts()
        keptVoices = kept
        beforePick?.inSearch = controls.prepared == null && (kept != null || stallVoices.isNotEmpty())
        if (controls.prepared != null) chose()
        startPick(PickKind.VOICE, PickedFile(language = code), choice(beforePick?.exact))
        outcomes.search()
        resolve(titleId, 0)
    }

    /**
     * She picked [track] of the file in play in Voz, the one that already played too: its language is the voice of the
     * next episodes, as one of another file is ([pickAudio]), and of this title in its next play (#6156). A commentary
     * is no voice of a film, and leaves the one she had.
     */
    private fun keepTurn(track: Track) {
        val code = track.language.takeIf(::namesLanguage) ?: prepared?.takeIf { track.group.isTrackSelected(track.index) }?.audioTag
        code?.let(::keepVoice)
        if (track.format.audioRole != null) return
        pickedAudio = code
        pickedEarlier = true
        recalledAudio = null
        // The one the play started in, or was asked for, is no longer hers.
        if (language.picked?.let { code == null || language(it) != language(code) } == true)
            language = playLanguage().also { it.learn(JSONArray(language.originals), null) }
        rememberVoice(code)
    }

    /** The title's next play starts in [code], which she picked of the file in play, or in none of hers. */
    private fun rememberVoice(code: String?) {
        // The film may be on its retry after a stall: the search that follows has this voice, and not the one before it.
        stallVoices = emptyList()
        fun of(last: FinderStore.LastFile) = last.copy(picked = last.picked || code != null && inHerQuality(prepared), voice = voiceKept(code))
        val under = picking
        val left = under?.last
        // A pick of a quality under way gives the title its last file back when it ends.
        if (left != null) under.last = of(left) else (prepared?.let(::keptOf) ?: chosenFile)?.let(::of)?.let(::keepLast)
    }

    /** Anime with a voice of its own keeps it for the whole show ([AnimeAudio]), and not for the title. */
    private fun voiceKept(code: String?) = code.takeIf { anime == null }

    private fun keepLast(last: FinderStore.LastFile) =
        localProfile?.saveLastFile(chooser, playedTitle(titleId), last.file, last.picked, last.byHand, last.voice)

    /** A file played in place of the quality she picked is not her choice, though the language was. */
    private fun inHerQuality(source: Source?) = exact?.marked == null &&
        (exact == null || source != null && playingResolution(source.data, source.next) == exact?.height)

    /** She turned to a voice of the film in play: the file on its way for another is not waited for. */
    private fun dropVoice() {
        ++resolution
        cancelOpening()
        val now = picking ?: return
        if (now.before.kept != choice().kept) settleQuality(now, PickStage.CANCELLED)
        keepFilm(now, null)
    }

    /** She chose the subtitle before the first frame (#3466): nothing restarts, and the title begins with it. */
    private fun pickCaption(code: String) {
        val playback = media ?: return
        playback.askCaptions(code)
        val player = titleView?.player
        if (player != null && !player.currentTracks.isEmpty)
            playback.selectTracks(player, player.currentTracks, playingSource?.said)
        bringCaptions()
    }

    /** The subtitles of the file on its way in the language she asked for, when it was opened without them. */
    private fun bringCaptions() {
        val playback = media ?: return
        val code = playback.askedCaption?.takeIf { it != NO_CAPTIONS } ?: return
        val source = playingSource ?: return
        val device = token ?: return
        if (source.local || source.data.optString("askedIn") == code) return
        val reads = sourceReads[source.lookup]
        val asking = askedSubtitles(resolverBody(titleId, 0, null, false, emptySet()), source.data)
        whenOpen { url ->
            torrentWorker.execute {
                val found = lookUpSubtitles(device, asking, url, code, source.video, reads).subtitles.map { it.asAsked() }
                if (found.isEmpty()) return@execute
                main.post {
                    val player = titleView?.player
                    if (!ended && player != null && playingSource === source && playback.askedCaption == code) {
                        playback.attachSubtitles(player, playback.subtitles.filterNot { it.asked } + found,
                            main, torrentWorker, requests::webVtt, source.said)
                    }
                }
            }
        }
    }

    /** What the lookup in the language she asked for says: that one and no other. */
    private fun askedSubtitles(body: JSONObject, source: JSONObject) =
        subtitleRequest(body, session.optJSONObject("playbackProfile"), source).apply { remove("subtitleFallbacks") }

    /** The cues of [view] in the Aparência da legenda, clear of the controls while they show. */
    private fun placeCues(view: PlayerView) {
        val playback = media ?: return
        val captions = view.subtitleView ?: return
        playback.captionRoom = overlay.captionRoom(captions)
        playback.style(view)
    }

    private var changedAppearance: Pair<String, SubtitleAppearance>? = null
    private fun flushAppearance() {
        val (person, look) = changedAppearance ?: return
        changedAppearance = null
        val module = if (isTelevision()) null else FinderHost.device?.get()
        fun report(saved: Boolean) {
            main.post {
                if (!isDestroyed && !isFinishing && !saved) tell("Legenda salva só neste aparelho.")
            }
        }
        if (module != null) module.syncAppearance(person, look, ::report) else report(false)
    }

    /** Personalizar was opened in Aparência da legenda. */
    private var customizing = false

    /** Aparência da legenda (#2057): the profile's look, changed for this viewing. */
    private fun appearanceMenu(): MenuRow? {
        val playback = media ?: return null
        return appearanceRow(playback::appearance, customizing, isTelevision(), { customizing = true }) { look ->
            playback.appearance = look
            val person = download?.person ?: chooser
            // Said as she leaves the page on the TV, which a phone never opened.
            if (!fromPhone && casting == null) changedAppearance = person to look
            worker.execute { runCatching { localProfile?.saveAppearance(person, look) } }
            titleView?.let(::placeCues)
        }
    }

    /** Velocidade (#2053): the title keeps it across its sources. */
    private fun speedPanel() = speedSection(media?.speed ?: 1f) { speed ->
        media?.speed = speed
        shownMedia?.setPlaybackSpeed(speed)
    }

    /**
     * The quality the play asks for beside the ceiling (#3653). With [anyAudio] she picked it for this very play. [marked] is
     * the language of the row she picked, `só em`: the first of this playback, and nothing keeps it. [now]: it came of a
     * pick in this playback, whose voice stays (#4669). [nearest]: it came from the phone through Cast, where she may be far
     * from the control, so without that quality the nearest one plays and nobody is asked (#5985).
     */
    private class ExactQuality(val height: Int, val anyAudio: Boolean = false, val marked: String? = null, val now: Boolean = anyAudio,
                               val nearest: Boolean = false) {
        /** No other height plays without asking her. */
        val fixed get() = now && !nearest
    }

    /** The files left out for their voice while the play has a quality remembered from another ([turnOf]). */
    private val otherVoices = mutableSetOf<String>()
    /** Those of them that play with nothing else left. */
    private val forLast = mutableSetOf<String>()
    /** Nothing else is left: they have their turn, once. */
    private var lastTurn = false
    /** The files left out that state no voice, until none that states the one looked for is left ([silentTurn]), and whether that came. */
    private val silent = mutableSetOf<String>()
    private var silentsTurn = false

    private fun forgetVoices() {
        otherVoices.clear()
        forLast.clear()
        lastTurn = false
        silent.clear()
        silentsTurn = false
    }

    private fun leaveVoice(file: String, turn: VoiceTurn): Boolean {
        if (turn == VoiceTurn.LAST) forLast.add(file)
        if (turn == VoiceTurn.SILENT) silent.add(file)
        return otherVoices.add(file)
    }

    /** With a file of [answer] left out, so is every other that states a voice with no turn now: asked for one by one, each
     * would be fetched first. Whether one of the list may still have its turn. */
    private fun leavesVoices(answer: JSONObject): Boolean {
        val listed = (answer.optJSONArray("sourceDetails") ?: return true).let { list -> (0 until list.length()).mapNotNull(list::optJSONObject) }
        val known = originals().ifEmpty { answer.optJSONArray("originalAudio").strings() }
        listed.filterNot { it.optBoolean("assumedAudio") || it.optBoolean("ambiguousAudio") }.forEach { file ->
            val turn = listedTurn(file, known)
            if (turn != VoiceTurn.NOW) file.optString("fileId").takeIf { it.isNotBlank() }?.let { leaveVoice(it, turn) }
        }
        val out = leftOut()
        return listed.isEmpty() || listed.any { !it.optBoolean("unplayable") && it.optString("fileId") !in out }
    }

    /** An original of this episode played already. */
    private var originalPlayed = false

    /** Whether the files left for last have their turn. A dub has none while an original may still open, and never takes the
     * place of one that played: Automática is offered. */
    private fun hasLastTurn(): Boolean {
        if (lastTurn || forLast.isEmpty()) return false
        if (language.avoided != null) return true
        val later = setAside + slowFiles + laterFiles
        return !originalPlayed && SourceDetail.list(listing).none { file -> file.fileId in later && file.audio.any { voice -> originals().any { language(it) == language(voice) } } }
    }

    /** The one she picked for the title, now or in another play; none is Automática. */
    private var exact: ExactQuality? = null
        set(value) {
            field = value
            language.marked = value?.marked
            forgetVoices()
        }

    /** The quality of a title: the one its play asks for, and the one [kept] for the next, which the ceiling may be under. */
    private class Choice(val exact: ExactQuality?, val kept: Int?, /** The film had stopped in it. */ val fell: Boolean = false)
    private fun choice(exact: ExactQuality? = this.exact) =
        Choice(exact, localProfile?.qualities?.of(session.getString("household"), chooser, titleId), fellBelow)
    /** The height the player said it plays instead of that one. */
    private var toldQuality: Int? = null
    /** The language the player said it did not find in the quality she picked. */
    private var toldLanguage: String? = null
    /** The most Ajustes and this device let a play ask for. */
    private val ceiling get() = store.quality().limit(session.optJSONObject("playbackProfile")?.optInt("maxResolution") ?: 0)

    /** The active window before layout, then the room the controls leave for the video.
     * Android TV can compose its UI at 1080p over a UHD video layer. Use the running
     * display mode, never the largest mode advertised by a connected screen. */
    internal open fun outputSize(): Pair<Int, Int> {
        val metrics = resources.displayMetrics
        val bounds = if (Build.VERSION.SDK_INT >= 30) windowManager.currentWindowMetrics.bounds else null
        val width = if (stage.width > 0) stage.width - stage.paddingLeft - stage.paddingRight else bounds?.width() ?: metrics.widthPixels
        val height = if (stage.height > 0) stage.height - stage.paddingTop - stage.paddingBottom else bounds?.height() ?: metrics.heightPixels
        val display = stage.display ?: return width to height
        val mode = display.mode
        val longSide = if (Build.VERSION.SDK_INT >= 30) {
            val full = windowManager.maximumWindowMetrics.bounds
            maxOf(full.width(), full.height())
        } else {
            // Activity metrics can describe only the split window. Scale against the whole active display.
            val full = android.graphics.Point()
            display.getRealSize(full)
            maxOf(full.x, full.y)
        }
        val pixels = maxOf(mode.physicalWidth, mode.physicalHeight)
        if (longSide <= 0 || pixels <= 0) return width to height
        return (width.toLong() * pixels / longSide).toInt() to (height.toLong() * pixels / longSide).toInt()
    }

    private fun activeResolution(): Int? {
        val (width, height) = outputSize()
        val size = titleView?.player?.videoSize
        val aspect = if (size != null && size.width > 0 && size.height > 0)
            size.width.toDouble() * size.pixelWidthHeightRatio / size.height else 16.0 / 9
        return outputResolution(width, height, aspect)
    }

    /** The language the next automatic request is limited to: none while a quality she picked goes before it. */
    private val requestedAudio get() = language.requested.takeUnless { exact?.anyAudio == true || exact?.marked != null }

    /** The voice she picked by hand, here or in the file, and then a quality: no other plays (#4669). */
    private val heldVoice: String? get() = if (exact?.now != true || exact?.marked != null) null else media?.trackVoice ?: language.held

    /** The language this play looks for first. */
    private fun episodeVoice() = exact?.marked ?: heldVoice ?: prepared?.let(::heard) ?: language.preferred

    private val wantedAudio get() = exact?.marked ?: heldVoice ?: language.preferred

    /**
     * The language a file that names none is read for before it plays (#3778): none once any language plays.
     */
    private val readFor get() = exact?.marked ?: heldVoice ?: language.requested

    // At startup there is no film to keep a Picking alive during the automatic retry.
    private var automaticRetry = false

    private fun recallQuality(title: String) {
        automaticRetry = false
        exact = localProfile?.qualities?.of(session.getString("household"), chooser, title)?.takeIf { it <= ceiling }?.let { ExactQuality(it) }
        toldQuality = null
        toldLanguage = null
    }

    private fun askedQuality(quality: ExactQuality) = AskedQuality(quality.height,
        listOfNotNull(wantedAudio.takeIf { language.avoided == null }), anyAudio = quality.anyAudio)

    /** Whether only her languages may start by themselves (#3937). */
    private val onlyHers get() = language.onlyHers

    /** The files of [data] still to be tried, those left to the server ([beforeUnread]) too, but the ones it gave their turn. */
    private fun raceable(data: JSONObject, failed: Int?, first: String? = null) =
        raceCandidates(data, failed, leftOut() + blockedFiles, ceiling, originalVoice ?: heldVoice ?: requestedAudio, first, unread = readFor != null)
            .filter { mayStart(it) }
            .filter { leftAbove.isEmpty() || !isHigher(it) }
            .filterNot { file -> readFor != null && isUnread(file) && passedAbove?.let { file.optInt("resolution") > it } == true }
            .filter { !onlyHers || language.accepts(it) || readFor != null && isUnread(it) }

    /** The height above which the server gave its turn to every file that names no language ([readAbove]). */
    private var passedAbove: Int? = null

    /** The tap of a play that chooses its file by itself. */
    private val startTap get() = starts.tap?.takeIf { picking == null && exact?.anyAudio != true && exact?.now != true }
    private val automaticTap get() = startTap?.takeIf { prepared == null }

    private fun automaticDirect(body: JSONObject) = !body.optBoolean("manual") && !body.optBoolean("pickedQuality") &&
        !body.optBoolean("pickedFile") && !body.optBoolean("handPicked")

    private fun firstTier(files: List<JSONObject>, tap: Long?): List<JSONObject> {
        val now = raceTier(files, exact?.let(::askedQuality), tap)
        return readFor?.let { beforeUnread(now, it) } ?: if (onlyHers) language.nextOf(now) else now
    }

    /** The quality of the Download in play, offline or in place of a source. */
    private fun keptQuality(): Int? = (download ?: prepared?.takeIf { it.local }?.let {
        localProfile?.libraryIfUnlocked(chooser)?.firstOrNull { it.goesBy(playedTitle(titleId)) }
    })?.quality?.takeIf { it > 0 }

    private var pictureHeight: Int? = null

    /** What the button says: the quality playing now or, before there is one or while it changes (#3915), what she asked for. */
    private fun showQuality() {
        val told = picking?.takeIf { !it.quiet }?.takeIf { shownMedia != null || it.taking }?.let { pickTold(it.pick, PickStage.ASKED) to it.pick.kind }
        val voice = told?.takeIf { it.second == PickKind.VOICE }?.first
        val quality = told?.takeIf { it.second != PickKind.VOICE }?.first
        val height = pictureHeight ?: keptQuality() ?: playingHeight() ?: exact?.height?.takeIf { prepared == null }
        overlay.showQuality(quality?.button ?: qualityButton(height), quality != null)
        overlay.showVoice(voice?.button)
    }

    /**
     * Her pick in Qualidade, Voz or Fonte that needs another file (#3915): the film goes on until that one is ready. A
     * tap on what plays, another pick, or its end takes it away.
     */
    private class Picking(
        val pick: PlayerPick,
        /** The title's quality before the first of the picks under way. */
        val before: Choice,
        /** The file the title goes back to in its next play, while the film in play stays. */
        var last: FinderStore.LastFile?,
        /** Asked for in a phone's remote, which says it: the TV says nothing over the film. */
        val onPhone: Boolean,
        /** Not hers: the film's file is slow, and another gets ready in silence to take its place (#4999). */
        val slow: SlowSearch? = null,
        /** Not hers either: a better picture, ready beside the film, takes its place (#5442). */
        val better: Boolean = false,
    ) {
        /** The player's own change, which says nothing over the film. */
        val quiet get() = slow != null || better
        /** Apply a shortcut's subtitle only once its file has a picture. Failure leaves the old film untouched. */
        var presetCaption: String? = null
        /** The server's answer whose file the pick waits for; none while it is the server that is waited for. */
        var file: JSONObject? = null
            set(value) {
                field = value
                if (value == null) return
                earlier = tried to ending
                tried = value
                ending = null
            }
        /** The last file the pick waited for, and how it ended by itself: none while it has not. */
        var tried: JSONObject? = null
            private set
        var ending: Pair<String, Int?>? = null
        /** [tried] and [ending] as they were before the file of now. */
        private var earlier: Pair<JSONObject?, Pair<String, Int?>?> = null to null
        /** The pick passes by [id], which was never tried: it does not fail for it. */
        fun passes(id: String) {
            file = null
            if (tried?.optString("fileId") != id) return
            tried = earlier.first
            ending = earlier.second
        }
        /** The server said something in this pick, whatever it was. */
        var answered = false
            private set
        /** Since when the server is asked, while it says nothing. */
        var askedAt: Long? = null
            private set
        fun asks() { askedAt = SystemClock.elapsedRealtime() }
        fun hears(response: JSONObject?) {
            askedAt = null
            if (response != null && !response.optString("error").startsWith("network_")) answered = true
        }
        /** The file got ready beside the film. */
        @Volatile var trial: Trial? = null
        /** The file in [trial], for a change from a slow one. */
        var trying: String? = null
        /** Its picture is there already: it takes the place of the film as soon as that one is gone. */
        val shows get() = (trial as? FileBeside)?.opened == true || (trial as? FileInMemory)?.opened == true
        /** The files that get ready by their ids, after one the server did not open. */
        var beside: RaceCancel? = null
        /** What the engine holds for it. */
        var torrent: String? = null
        /** Files above the quality she picked, which this pick leaves out. */
        val skipped = mutableSetOf<String>()
        /** That file is taking the place of the film: until its picture, the film may come back. */
        var taking = false
        /** Its file got ready while a TV decides whether it takes the film (#3768): it waits for the answer. */
        var held: (() -> Unit)? = null
        /** What goes on once the film is back in its place, when the file ready beside it did not play there. */
        var back: (() -> Unit)? = null
        /** What is under way is the last of it: its [PICK_LIMIT_MS] are over, or nothing else is left ([readSilent]). */
        var late = false
        /** Those of [PICK_LIMIT_MS] that are left, or of the time a quality has in the place of a slow file: one clock for each wait. */
        var clock: PickClock? = null
        /** Its limit passed, and only what was ready by then may still take over. */
        var timeUp = false
        /** The best file whose relay by the engine showed nothing, by its own link: read only when nothing else is left. */
        var silent: Source? = null
        /** The files of the quality she asks for that were slow have their turn (#5000). */
        var slowToo = false
        /** What ended it before its last file was read ([readSilent]), said with the notice if that one fails too. */
        var why: String? = null
        /** What it found and passed by, when nothing else came (#4866). */
        var passed: PickEnding? = null
        /** The language looked for beside the film once the pick fails. */
        var seeks: String? = null
    }
    @Volatile private var picking: Picking? = null

    /** The picture is another file's from here on, or the film's again, and neither shows yet. */
    private var changingPicture = false

    /** She pauses or goes on while the picture changes: the file that shows next does so, whichever it is (#3916). */
    private fun playChange(plays: Boolean? = null): Boolean {
        val playback = media?.takeIf { (changingPicture || only != null) && controls.prepared == null } ?: return false
        val player = titleView?.player
        val now = plays ?: !(player?.wantsPlay(playback) ?: playback.playWhenReady)
        playback.restore(playback.positionMs.toInt(), now)
        player?.requestPlay(playback, now)
        overlay.shows(now)
        return true
    }

    /**
     * Whatever a pick waits for, it ends (#3916): the server's answer, the engine, a file or several, or the TV that
     * decides. A picture that changes has a limit of its own, and nothing is tried after it.
     */
    private fun endPick(now: Picking) {
        if (ended || picking !== now) return
        now.late = true
        now.timeUp = true
        if (now.taking || now.trial?.hurry() == true) return
        if (now.slow != null) return goDown(now)
        trace.note("pick", "late")
        now.askedAt?.let { trace.note("request", "unanswered", "duration" to SystemClock.elapsedRealtime() - it) }
        ++resolution
        cancelOpening()
        // The engine and the subtitles take time too, before the file is tried: the server is not who was late.
        if (now.askedAt == null) blameFile(now)
        failPick(if (now.askedAt == null) null else "network_timeout")
    }

    /** What the pick [now] fails for is its last file, which only ran out of time if it did not end by itself. */
    private fun blameFile(now: Picking) {
        lastMedia = now.ending ?: ("media_stalled" to null)
        lastFailed = now.tried
    }

    /** What the phones' remotes say of a pick, for as long as the notice over the film would stay. */
    private var pickSaid: String? = null
    private val pickOld = Runnable {
        pickSaid = null
        report()
    }

    /** Says [notice] of the pick [now], over the film and in the phones' remotes. */
    private fun tellPick(now: Picking, notice: String?, stays: Boolean = false) {
        overlay.tellPick(notice.takeUnless { now.onPhone }, stays)
        main.removeCallbacks(pickOld)
        pickSaid = notice
        if (notice != null && !stays) main.postDelayed(pickOld, PickNotice.SAID_MS)
    }

    /** [asked] is on its way, and takes the place of any other pick, with what that one goes back to. [before] is the
     * title's quality until now. With no film in play the loading screen says it. */
    private fun startPick(kind: PickKind, asked: PickedFile, before: Choice = choice()) {
        cancelBackup()
        pressed = true
        starts.picked(controls.prepared != null)
        val film = prepared?.takeIf { controls.prepared != null } ?: return dropPick()
        // A change of the player's own leaves nothing to go back to.
        val under = picking.also {
            it?.slow?.drop()
            it?.clock?.hold()
            it?.let(::endTrial)
        }?.takeIf { !it.quiet }
        under?.let {
            // The answer to the pick before this one would hold the next request.
            ++resolution
            cancelOpening()
        }
        // It is her choice now, and no longer on trial (#3251).
        endMove()
        val playing = PickedFile(keptQuality() ?: playingHeight(), heard(film), active.takeIf { it > 0 && !film.local })
        val now = Picking(PlayerPick(kind, asked, playing), if (under == null) before else under.before,
            if (under == null) localProfile?.lastFile(chooser, playedTitle(titleId)) else under.last, onPhone = fromPhone)
        picking = now
        now.clock = PickClock(main, PICK_LIMIT_MS) { endPick(now) }
        if (kind == PickKind.VOICE || under?.pick?.kind == PickKind.VOICE) refreshPresets()
        showQuality()
        tellPick(now, pickTold(now.pick, PickStage.ASKED).notice, stays = true)
        report()
    }

    /** A pick of a voice under way leaves the language as it was before it. */
    private fun undoVoice() {
        val before = beforePick?.takeIf { picksVoice } ?: return
        before.inSearch = false
        pickedAudio = before.audio
        recalledAudio = before.recalled
        pickedEarlier = before.earlier
        language = before.language
        exact = before.exact
        media?.speak(before.audio)
    }

    /** A cancelled pick restores the earlier choice. An opened file cannot set the height. */
    private fun settleQuality(now: Picking, stage: PickStage) {
        if (now.quiet) return
        val asked = choice()
        val left = choiceAfter(stage, asked, now.before)
        if (left === asked) return
        exact = left.exact
        fellBelow = fellBelow || left.fell
        localProfile?.qualities?.keep(session.getString("household"), chooser, titleId, left.kept)
        toldQuality = null
        toldLanguage = null
    }

    /** She keeps what plays: the file on its way changes nothing, nor the quality, unless she [picked] the one that plays. */
    private fun cancelPick(picked: Boolean = false) {
        val now = picking ?: return
        undoVoice()
        if (!picked) settleQuality(now, PickStage.CANCELLED)
        ++resolution
        cancelOpening()
        keepFilm(now, pickTold(now.pick, PickStage.CANCELLED).notice)
    }

    /**
     * Nothing she asked for opened, for what the server [said] or its files' own. The film goes on, and a reason the
     * button does not say comes after the notice, or [why] before it; with no film left, the player goes on to the
     * title's other files. [ending] is how it found no source (#4866).
     */
    private fun failPick(said: String? = null, status: Int? = null, ending: PickEnding = PickEnding.NOTHING_FOUND,
                         why: String? = null) {
        val now = picking ?: return
        if (now.slow != null) return endSlow(now)
        if (why != null) now.why = why
        // A server that had answered in this pick is not who failed it (#5285).
        val error = said.takeUnless { it == "network_timeout" && now.answered }
        if (error != said) blameFile(now)
        val kind = PlaybackRecovery.kind(error)
        if ((error == null || error == "no_source") && !now.late && now.pick.kind == PickKind.QUALITY && askSlowAgain()) {
            remaining = Int.MAX_VALUE
            operation = "replacement"
            return resolve(titleId, 0)
        }
        // Refused on purpose, nothing broke.
        if (error != "forbidden" && status !in ENDED_LOGIN && kind !in REFUSALS) {
            if (readSilent(now)) return
            tellFailure(if (error == null) lastMedia.first else error, lastFailed.takeIf { error == null || error == "no_source" },
                if (error == null) lastMedia.second else status, ("ending" to (now.passed?.takeIf { ending == PickEnding.NOTHING_FOUND } ?: ending).code).takeIf { error == "no_source" })
        }
        shownFailure = null
        undoVoice()
        val exhausted = now.pick.kind == PickKind.QUALITY && (error == null || error == "no_source")
        if (!exhausted) settleQuality(now, PickStage.FAILED)
        // The quality stays the one she asked for now: the play does not go back to a file she had picked before it.
        else if (now.last?.byHand == true && now.last?.file != prepared?.data?.optString("fileId")) now.last = null
        val notice = pickTold(now.pick, PickStage.FAILED).notice
        val reason = error?.takeIf { it != "no_source" }?.let { PlaybackRecovery.resolver(it, episode = episode != null).message }
        // The film on its way back still comes.
        if (controls.prepared == null && now.back == null) {
            dropPick()
            operation = "replacement"
            return resolve(titleId, 0)
        }
        keepFilm(now, when {
            kind in REFUSALS -> requireNotNull(reason)
            now.why != null -> "${now.why} $notice"
            reason == null || now.pick.kind == PickKind.QUALITY -> notice
            else -> "$notice $reason"
        })
        if (exhausted && exact?.nearest != true) offerAutomatic()
        now.seeks?.let { code -> prepared?.let { seekLanguage(it, code) } }
    }

    /** Nothing else is left to the pick, and it has time: the link of the relay that showed nothing is read, once. */
    private fun readSilent(now: Picking): Boolean {
        val source = now.silent?.takeUnless { now.late } ?: return false
        now.silent = null
        now.late = true
        endTrial(now)
        // It did not fail yet, nor stop.
        source.data.optString("fileId").let { file -> listOf(failedFiles, setAside, stoppedHere).forEach { it.remove(file) } }
        now.file = source.data
        remember()
        if (controls.prepared != null) tryBeside(titleId, source) else load(titleId, source, null)
        return true
    }

    /** The pick ended with the film as it was. */
    private fun keepFilm(now: Picking, notice: String?) {
        // An answer for the pick that ended opens nothing over the film.
        ++resolution
        dropPick(notice)
        chosenSource = false
        fellBack = false
        changed(PlaybackRecovery.SourceChange())
        now.last?.let(::keepLast)
        sourceAction(failed = false)
        report()
    }

    /** The pick is over, or its film is: the button says what plays, and [notice] is the last word on it. */
    private fun dropPick(notice: String? = null) {
        val now = picking ?: return
        picking = null
        if (now.slow?.restore != null) resizeComparison = null
        now.slow?.let {
            it.keep()
            it.drop()
        }
        // It would hold what this one had in memory until its time is over.
        now.clock?.hold()
        endTrial(now)
        // Her pick is over: the player does not try them again by itself.
        if (now.slowToo) failedFiles += slowFiles
        if (now.pick.kind == PickKind.VOICE && shownMedia != null) refreshPresets()
        showQuality()
        if (!now.quiet || notice != null) tellPick(now, notice)
    }

    /** Nothing waits for the file getting ready beside the film any more. */
    private fun endTrial(now: Picking) {
        now.trial?.cancel()
        now.trial = null
        now.held = null
        val beside = now.beside
        now.beside = null
        beside?.cancel()
        val torrent = now.torrent ?: return
        now.torrent = null
        if (loadingTorrent == torrent) loadingTorrent = null
        closeTorrent(torrent)
    }

    /** [source], the resolver's answer to her pick, gets ready beside the film, and takes its place once it may. */
    private fun tryBeside(id: String, source: Source) {
        val now = picking ?: return
        val film = prepared ?: return
        val quality = now.pick.kind == PickKind.QUALITY
        val asked = now.pick.asked.quality
        now.torrent = source.torrent
        loadingTorrent = source.torrent
        // It is there: opening it is in her minute.
        now.clock?.go()
        val file = source.data.optString("fileId")
        val same = if (file.isBlank()) source.url == film.url && source.next == film.next else file == film.data.optString("fileId")
        // Automática may find the very file in play.
        if (same && quality && asked == null) {
            keepFilm(now, pickTold(now.pick, PickStage.CANCELLED).notice)
            return keepPlaying(film)
        }
        if (same || quality && (!source.keepsQuality() || !replacesFilm(source.data))) {
            val passed = if (same) PickEnding.SAME_FILE else PickEnding.NOT_BETTER
            now.passed = passed
            if (!quality || same && asked == now.pick.playing.quality) return failPick("no_source", ending = passed)
            // One more is left out each time, or the pick ends: a file with no name, or that comes again, leaves out none.
            if (file.isBlank() || !now.skipped.add(file)) return failPick("no_source", ending = passed)
            // The film is none of the files her press may lead to.
            if (same) pressed = true
            // Every one like it at once: none may ever take the film's place.
            now.skipped += SourceDetail.list(source.data.optJSONArray("sourceDetails"))
                .filter { it.wellKnown && it.fileId != film.data.optString("fileId") && !replacesFilm(it) }.mapNotNull { it.fileId }
            // What the server had ready may come before one that goes before the film. With none of those left, the pick
            // ends.
            if (raceable(source.data, null).none { replacesFilm(it) }) return failPick("no_source", ending = passed)
            endTrial(now)
            now.passes(file)
            operation = "replacement"
            return resolve(id, source.next)
        }
        now.file = source.data
        val place = {
            controls.prepared?.media3?.let { FilmPlace(it.currentPosition.coerceAtLeast(0), it.isPlaying, it.playbackParameters.speed) }
        }
        // With no other to try, it has all that is left of the pick.
        val limit = if (source.manual && source.plain() == null) PICK_LIMIT_MS else PICK_FILE_LIMIT_MS
        val began = SystemClock.elapsedRealtime()
        fun opened(opened: Result<FileTrial.Ready>) {
            val shown = opened.getOrNull()?.player
            if (ended || replacing || picking !== now) return leave(opened)
            val tried = now.trial
            now.trial = null
            // The film whose player held it is gone: its link opens now, and nothing is read beside a film that is not there.
            if (tried is FileInMemory && tried.isLost && controls.prepared == null) {
                inPicksPlace = source.url
                return take(id, source, now, null)
            }
            // It opens as it would with one decoder, and is not blamed.
            (opened.exceptionOrNull() as? FileBeside.NoRoom)?.let { full ->
                trace.note("pick", "no_room", "origin" to (full.cause as? PlaybackException)?.let(::mediaCode))
                if (leftAlone(now)) return@let
                now.trial = afterNoRoom(tried, full, source, place, limit, done = ::opened)
                return
            }
            val voice = if (now.pick.kind == PickKind.VOICE) now.pick.asked.language
                else (if (episode != null) episodeVoice() else originalVoice ?: heldVoice).takeIf { quality }
            val missing = voice != null && opened.getOrNull()?.let { ready ->
                if (episode == null || !quality) ready.tracks.lackAudio(listOf(voice))
                else {
                    val tracks = ready.player?.takeIf { it.memory == null }?.player?.currentTracks ?: ready.tracks
                    val options = tracks.available(C.TRACK_TYPE_AUDIO)
                    val selected = options.singleOrNull { it.group.isTrackSelected(it.index) } ?: options.singleOrNull()
                    selected == null || language(selected.language) != language(voice)
                }
            } == true
            val expected = exact?.takeIf { !it.nearest }?.height.takeIf { episode != null && quality }
            val wrongPicture = expected != null && opened.isSuccess && opened.getOrNull()?.measuredHeight() != expected
            if (opened.isSuccess && !missing && !wrongPicture) {
                // The place she sent is the last this player saves, unless the film stays.
                if (toTv?.going == true) {
                    leave(shown)
                    now.held = { take(id, source, now, null) }
                } else take(id, source, now, opened.getOrThrow().at, shown)
                return
            }
            leave(opened)
            if (missing) store.setAside.add(source.data.optString("fileId"), listOfNotNull(voice))
            val error = opened.exceptionOrNull()
            // The engine could not relay the link: it is read directly, after the other files if this one had its time.
            if (error is FileBeside.Silent) now.silent = now.silent ?: source.plain()
            // By any link its first picture is as far.
            else if (!missing && !now.timeUp && error !is FileBeside.TooFar && readsDirectly(error)) source.plain()?.let { return tryBeside(id, it) }
            lastMedia = when {
                wrongPicture && error == null -> "missed_quality" to null
                missing -> "media_wrong_language" to null
                error is FileTrial.CannotResume -> "media_cannot_resume" to null
                error is FileBeside.TooFar -> "media_too_far" to null
                error is PlaybackException -> mediaCode(error) to mediaStatus(error)
                else -> "media_stalled" to null
            }
            trace.media(stalled = error is FileTrial.Stuck, cause = lastMedia.first)
            trace.note("pick", lastMedia.first, "route" to source.route)
            val had = SystemClock.elapsedRealtime() - began
            LinkSource.left(source.route, lastMedia.first, had)
            trace.left(if (missing || error == null) LeftFile.WRONG_FILE else LeftFile.by(error, came = false), source.route, had,
                lastMedia.first, lastMedia.second, audio = opened.getOrNull()?.tracks?.takeIf { missing }?.let { source.leftFor(listOfNotNull(voice), it) })
            testLink(source)
            endTrial(now)
            now.ending = lastMedia
            nextForPick(id, source)
        }
        val silent = if (!source.manual && anotherWaits(now, source.data, source.next)) PICK_SILENT_LIMIT_MS else limit
        now.trial = beside(source, place, limit, silent, done = ::opened) ?: alone(source, place, limit, done = ::opened)
    }

    /** What opens in the place of a film that is gone, for her pick: if it does not, the play goes on to the others. */
    private var inPicksPlace: String? = null

    /** Whether the film goes on and the time for [now] is up: nothing else is opened for it. */
    private fun leftAlone(now: Picking) = now.timeUp && controls.prepared != null

    /** Whether a file that may take the place of the film is left to try after the one of [data], the number [next]. */
    private fun anotherWaits(now: Picking, data: JSONObject, next: Int): Boolean {
        if (now.late) return false
        // The server is asked again, and may give this very file by another link.
        if (data.optBoolean(KEPT_LINK)) return true
        // [remaining] counts too the ones no better than the film, which end the pick. One that the debrid has to download
        // is not there to take the place: what is ready keeps its time (#4669).
        return remaining > 0 && raceable(data, next).any {
            !it.optBoolean("unplayable") && !it.optBoolean(TO_FETCH) && mayTakeOver(now, it)
        }
    }

    /** Whether [file], of the list, may take the place of the film: another one, and of a quality the pick is for. */
    private fun mayTakeOver(now: Picking, file: JSONObject) =
        file.optString("fileId") != prepared?.data?.optString("fileId") &&
            (now.pick.kind != PickKind.QUALITY || replacesFilm(file))

    private fun trial(source: Source, place: () -> FilmPlace?, limitMs: Long, slow: SlowTrial? = null, done: (Result<FileTrial.Ready>) -> Unit) =
        FileTrial(this, source.url, source.video, place,
            uncached = { trace.note("read_ahead", it.kind(), "status" to it.status()) }, limitMs = limitMs, slow = slow, done = done)

    /** [source] shows its picture beside the film, on a device with room for both (#4616). */
    private fun beside(source: Source, place: () -> FilmPlace?, limitMs: Long, silentMs: Long, slow: SlowTrial? = null,
                       done: (Result<FileTrial.Ready>) -> Unit): FileBeside? {
        val playback = media ?: return null
        if (paused || toTv?.going == true) return null
        val player = titleView?.player ?: return null
        val film = player.currentTracks.available(C.TRACK_TYPE_VIDEO).singleOrNull { it.group.isTrackSelected(it.index) }?.format ?: return null
        val large = !SecondPicture.small(film) || (playingResolution(source.data, source.next) ?: 0) > 1080
        val uhd = if (large) {
            if (slow?.compare == null) return null
            SecondPicture.uhd(this, film, playback.file?.decoder, minOf(ceiling, activeResolution() ?: 0))?.also { besideUhd = it } ?: return null
        } else null
        if (!large && !SecondPicture.fits(this, film)) return null
        val view = titleView(this, playback)
        stage.addView(view, 0, FrameLayout.LayoutParams(FileBeside.SIDE, FileBeside.SIDE))
        return FileBeside(playback, view, source.url, source.video, emptyList(), source.said, place, limitMs, silentMs, slow, uhd, done)
    }

    private var besideUhd: SecondPicture.Uhd? = null

    /** Whether this device may show a file of [height] beside the film: now, or once memory and decoders are free again. */
    private fun hasSecondDecoder(height: Int?): Boolean {
        val film = titleView?.player?.currentTracks?.available(C.TRACK_TYPE_VIDEO)?.singleOrNull { it.group.isTrackSelected(it.index) }?.format
        if (film?.let(SecondPicture::small) != false && (height ?: 0) <= 1080) return SecondPicture.has(this)
        return besideUhd?.unable != true && SecondPicture.hasUhd(this, media?.file?.decoder, minOf(ceiling, activeResolution() ?: 0))
    }

    /** A better picture needs the second decoder to prove itself. While the device has it taken, nothing is read for one. */
    private fun decoderTaken(height: Int?) = SecondPicture.taken(this) && hasSecondDecoder(height)

    /** [source] gets ready with one decoder: in memory, for the film's player to go on with (#5003), or read to the disk. */
    private fun alone(source: Source, place: () -> FilmPlace?, limitMs: Long, slow: SlowTrial? = null, done: (Result<FileTrial.Ready>) -> Unit): Trial =
        inMemory(source, place, limitMs, slow, done) ?: trial(source, place, limitMs, slow, done)

    /** The next way for [source], which [full] says did not fit: with what it holds already when only its decoder failed (#5004). */
    private fun afterNoRoom(tried: Trial?, full: FileBeside.NoRoom, source: Source, place: () -> FilmPlace?, limitMs: Long, slow: SlowTrial? = null,
                            done: (Result<FileTrial.Ready>) -> Unit): Trial {
        val held = full.held
        val playback = media
        if (held != null && playback != null && !paused && toTv?.going != true) return FileInMemory(playback, held.view, held.player,
            source.url, source.video, emptyList(), source.said, place, limitMs, slow, held, done)
        held?.close()
        return if (tried is FileInMemory) trial(source, place, limitMs, slow, done) else alone(source, place, limitMs, slow, done)
    }

    /** None on a device short of memory, with a TV about to take the film, or with no picture in play to go on from. */
    private fun inMemory(source: Source, place: () -> FilmPlace?, limitMs: Long, slow: SlowTrial?, done: (Result<FileTrial.Ready>) -> Unit): FileInMemory? {
        val view = titleView ?: return null
        val player = view.player as? androidx.media3.exoplayer.ExoPlayer ?: return null
        val playback = media?.takeIf { it.file != null } ?: return null
        val film = player.currentTracks.groups.firstOrNull { it.type == C.TRACK_TYPE_VIDEO && it.isSelected } ?: return null
        if (paused || toTv?.going == true || film.getTrackFormat(0).height <= 0 || SecondPicture.shortOfMemory(this)) return null
        return FileInMemory(playback, view, player, source.url, source.video, emptyList(), source.said, place, limitMs, slow, done = done)
    }

    /** Nothing waits for what [opened] any more. */
    private fun leave(opened: Result<FileTrial.Ready>) {
        leave(opened.getOrNull()?.player)
        (opened.exceptionOrNull() as? FileBeside.NoRoom)?.held?.close()
    }

    /** The picture of [player] is not shown any more. */
    private fun leave(player: FileBeside.Shown?) {
        if (player?.memory != null) player.memory.cancel()
        else if (player != null) leave(player.view)
    }

    private fun leave(view: PlayerView) {
        val player = view.player
        view.player = null
        player?.release()
        stage.removeView(view)
    }

    /** Check resolver answers even before the first picture, including race winners. */
    private fun Source.keepsQuality(): Boolean {
        if (manual || isChosen(data)) return true
        val asked = exact ?: return true
        // A quality remembered from another play ranks copies and announces a fallback, of a film too (#5853, #5985).
        if (!asked.now || asked.nearest && playingResolution(data, next) != asked.height) return turnOf(this) == VoiceTurn.NOW
        if (episode == null) return true
        if (!acceptsHeight(data)) return false
        val known = originals().ifEmpty { data.optJSONArray("originalAudio").strings() }
        val voice = episodeVoice() ?: known.singleOrNull()
        if (language.originalOnly && (voice == null || known.none { language(it) == language(voice) })) return false
        return voice?.let(::promises) ?: !language.originalOnly
    }

    private fun FileTrial.Ready.measuredHeight(): Int? {
        val preview = player?.takeIf { it.memory == null }?.player
        val size = preview?.videoSize
        if (size != null && size.width > 0 && size.height > 0) return pictureQuality(size.width, size.height)
        val video = tracks.available(C.TRACK_TYPE_VIDEO)
        val format = (video.singleOrNull { it.group.isTrackSelected(it.index) } ?: video.singleOrNull())?.format ?: return null
        return pictureQuality(format.width, format.height).takeIf { format.width > 0 && format.height > 0 }
    }

    /** Whether the file of [data], an answer of the server or one of its list, takes the place of the film in play. */
    private fun replacesFilm(data: JSONObject) = replacesFilm(SourceDetail(data.optInt("next"),
        resolution = data.optInt("resolution").takeIf { it > 0 } ?: playingResolution(data, data.optInt("next")),
        audio = data.optJSONArray("audio").strings(), toFetch = data.optBoolean(TO_FETCH)))

    /** The height no other may take the place of without asking her: the one she picked in this play. One remembered from
     * another ranks the files, and the nearest one plays with a notice (#5985). */
    private val pinnedHeight get() = exact?.takeIf { it.fixed }?.height

    /** The same while [playing] is in play: an inherited quality that it has is kept as well. */
    private fun heldHeight(playing: Source) = pinnedHeight ?: exact?.height?.takeIf { playingResolution(playing.data, playing.next) == it }

    private fun acceptsHeight(data: JSONObject, below: Boolean = fellBelow): Boolean {
        val pinned = pinnedHeight ?: return true
        val height = playingResolution(data, data.optInt("next"))
        return height == pinned || picking.let { it == null || it.slow != null } && (isChosen(data) || below && height != null && height < pinned)
    }

    /** The film stopped in the quality she picked: those below play too, until it goes back or she picks again (#6253). */
    private var fellBelow = false

    /** The file she picked by hand, in this play or before. Another one played for it is not her choice, and the film goes back
     * to this one (#6253). None once it is refused for good. */
    private val chosenFile: FinderStore.LastFile? get() = localProfile?.lastFile(chooser, playedTitle(titleId))
        ?.takeIf { it.byHand && it.file !in blockedFiles && (it.file !in failedFiles || it.file in slowFiles) }

    private fun isChosen(data: JSONObject) = data.optString("fileId").let { it.isNotBlank() && it == chosenFile?.file }

    /** She picked this very file, and not only its language. */
    private fun isByHand(source: Source) = source.manual || keptOf(source)?.byHand == true

    /** What a safe return goes back to: that file alone with [file], or any of that height. */
    private class WayBack(val height: Int, val file: String? = null)

    /** From [playing]: her file, and once it is refused the quality she picked, or the one that the play left by itself. */
    private fun wayBack(playing: Source, wanted: String?): WayBack? {
        chosenFile?.file?.let { file ->
            if (file == playing.data.optString("fileId")) return null
            val listed = othersThan(playing, wanted, restoring = true, below = true).find { it.optString("fileId") == file }
            if (listed != null && file !in refused) listed.optInt("resolution").takeIf { it > 0 }?.let { return WayBack(it, file) }
        }
        if (isByHand(playing)) return null
        val height = playingResolution(playing.data, playing.next)
        return (pinnedHeight?.takeIf { height != null && height < it } ?: restoreHeight)?.let(::WayBack)
    }

    /** It is what she picked, and not what the play left by itself. */
    private fun isHers(back: WayBack?) = back != null && (back.file != null || back.height == pinnedHeight)

    /** She picked a file or a quality, whatever plays meanwhile. */
    private fun picked(from: Source) = chosenFile != null || heldHeight(from) != null

    /** What is ready beside the film of [from] waits for it to stop (#6253): she picked that very file, or its quality and
     * this is of one [below]. */
    private fun waitsForStop(from: Source, below: Int?) = isByHand(from) || below != null && heldHeight(from) != null

    /** Which file of another height plays for the quality an episode inherits: one in the language the profile, or a voice
     * she picked, asks for, or in one of the [known] originals. A profile that asks for the original takes no dub. After a
     * file that stopped, the voice looked for ([voicesAfter]) may play too. The web's `mayFallBack` is the same. */
    private fun mayFallBack(known: List<String>, speaks: (String) -> Boolean) =
        (known + listOfNotNull(language.preferred, voicesKept?.takeIf { it.lost != null }?.left?.first())).any(speaks)

    /** SILENT: after the files that state the voice looked for, and before any other voice. */
    private enum class VoiceTurn { NOW, SILENT, LAST, NEVER }

    /**
     * When [file] plays after one that stopped, if it states no voice (#3778, #6061): once no file that states [wanted] is
     * left. Null when it states one, or may not play without: with "Só estes" (#3937), in another height than the one she
     * asks for (#5978), or when this device read it and [wanted] is not there. The web's `silentTurn`.
     */
    private fun silentTurn(file: JSONObject, wanted: String): VoiceTurn? {
        val id = file.optString("fileId")
        val title = playedTitle(titleId)
        if (onlyHers || !statesNone(file) || exact?.height?.let { it != playingResolution(file, file.optInt("next")) } == true ||
            id in store.setAside.of(title, wanted)) return null
        if (silentsTurn) return VoiceTurn.NOW
        val out = leftOut(above = emptySet()) + blockedFiles + store.setAside.of(title, wanted) + id +
            listOfNotNull(playingSource, behind?.source).map { it.data.optString("fileId") }
        val list = file.optJSONArray("sourceDetails") ?: listing
        val waits = (0 until (list?.length() ?: 0)).mapNotNull { list!!.optJSONObject(it) }.any {
            it.optString("fileId") !in out && !it.optBoolean("camera") && !it.optBoolean("unplayable") && acceptsHeight(it) &&
                !statesNone(it) && speaksLanguage(it.optJSONArray("audio"), wanted)
        }
        return if (waits) VoiceTurn.SILENT else VoiceTurn.NOW
    }

    /** The same for the voice that takes the place of a file that stopped, or the one the search asks for; null in any other search. */
    private fun silentTurn(file: JSONObject) =
        if (recovering || fellBack || voicesKept != null) (originalVoice ?: readFor)?.let { silentTurn(file, it) } else null

    /** Whether [source] may play for the voice that the search asks for. */
    private fun answersVoice(source: Source) = when (silentTurn(source.data)) {
        VoiceTurn.NOW -> true
        null -> originalVoice?.let(source::promises) != false
        else -> false
    }

    /** The language left by "Assistir em outro idioma": any other goes before it as the title opens, and it has a turn with
     * nothing else left. One that breaks later does not bring it back: Automática is offered. */
    private val leftVoice get() = language.avoided.takeUnless { lastTurn }

    /** Whether a file in the height an episode inherits, which [speaks] these, is a dub to leave for last (a film plays it as in Automática): the profile asks
     * for the original, and a file may still have it. After one that stopped, the voice whose turn it is ([voicesAfter]) waits for no other. */
    private fun isLateDub(known: List<String>, speaks: (String) -> Boolean) =
        episode != null && !lastTurn && language.asked == ORIGINAL && known.isNotEmpty() && known.none(speaks) &&
            voicesKept?.left?.first()?.let(speaks) != true

    /** When [source] plays for a remembered quality, by the voice it says it has. In another height only for
     * [mayFallBack]; in that height any that she lets start, a dub after the originals ([isLateDub]). The web's `turnOf`. */
    private fun turnOf(source: Source): VoiceTurn {
        silentTurn(source.data)?.let { return it }
        val fallsBack = playingResolution(source.data, source.next) != exact?.height
        val known = originals().ifEmpty { source.data.optJSONArray("originalAudio").strings() }
        leftVoice?.let {
            return when {
                source.promisesBeside(it) -> VoiceTurn.NOW
                fallsBack && (source.assumesAudio || !source.promises(it)) -> VoiceTurn.NEVER
                else -> VoiceTurn.LAST
            }
        }
        if (fallsBack) return if (mayFallBack(known, source::promises) && !source.assumesAudio && language.accepts(source.data)) VoiceTurn.NOW else VoiceTurn.NEVER
        return if (isLateDub(known, source::promises)) VoiceTurn.LAST else VoiceTurn.NOW
    }

    /** The same by the languages that the list gives [data], which may still be wrong: the race leaves out one that has no
     * turn now, for it would only take the turn of one that has. */
    private fun listedTurn(data: JSONObject, known: List<String> = originals()): VoiceTurn {
        val asked = exact?.takeIf { !it.fixed } ?: return VoiceTurn.NOW
        // Its turn is told once it opens ([turnOf]).
        if (silentTurn(data) != null) return VoiceTurn.NOW
        val audio = data.optJSONArray("audio")
        if (audio == null || audio.length() == 0) return VoiceTurn.NOW
        val speaks = { code: String -> speaksLanguage(audio, code) }
        leftVoice?.let { left -> return if (audio.strings().all { language(it) == language(left) }) VoiceTurn.LAST else VoiceTurn.NOW }
        if (playingResolution(data, data.optInt("next")) == asked.height) return if (isLateDub(known, speaks)) VoiceTurn.LAST else VoiceTurn.NOW
        return if (known.isEmpty() || mayFallBack(known, speaks)) VoiceTurn.NOW else VoiceTurn.NEVER
    }

    private fun mayStart(data: JSONObject) = acceptsHeight(data) && listedTurn(data) == VoiceTurn.NOW

    private fun replacesFilm(file: SourceDetail): Boolean {
        val asked = exact ?: return true
        if (!asked.nearest && file.resolution != asked.height) return false
        val film = prepared ?: return true
        val listed = SourceDetail.list(film.data.optJSONArray("sourceDetails")).find { it.next == film.next }
        return replacesFilm(askedQuality(asked), file, SourceDetail(film.next, resolution = picking?.pick?.playing?.quality,
            audio = listed?.audio ?: film.data.optJSONArray("audio").strings()))
    }

    /** [source] did not play: the pick goes on to the next file it may have, or fails. */
    private fun nextForPick(id: String, source: Source) {
        picking?.takeIf { it.slow != null }?.let { return dropSlowTry(it, source, lastMedia.first) }
        // A link that no longer opens says nothing of its file: the server gives another.
        if (source.data.optBoolean(KEPT_LINK)) {
            playedLinks.remove(source.data.optString("fileId"))
            if (picking?.late == true) return failPick()
            operation = "replacement"
            return resolve(id, 0)
        }
        rememberFailure(source.data)
        gaveUp(played = false)
        fellBack = true
        if (picking?.late == true || source.manual || remaining <= 0 && requestedAudio == null) return failPick()
        operation = "replacement"
        resolve(id, source.next)
    }

    /** A file this viewing opened, with the answer that brought its link (#4616). */
    private class PlayedLink(val response: JSONObject, val body: JSONObject) {
        /** Its picture came. */
        var played = false
        /** Automática chose it. */
        var automatic = false
    }

    /** By file, the one that played last at the end. */
    private val playedLinks = LinkedHashMap<String, PlayedLink>()

    private fun keepLink(response: JSONObject, body: JSONObject) {
        val file = response.optString("fileId")
        if (file.isBlank() || response.has("torrent") || response.optBoolean(KEPT_LINK)) return
        val before = playedLinks[file]
        playedLinks[file] = PlayedLink(JSONObject(response.toString()), JSONObject(body.toString())).apply {
            played = before?.played == true
            automatic = before?.automatic == true
        }
    }

    /** By link, the quality of each picture this title showed since the player opened it (#4672). */
    private val shownQualities = mutableMapOf<String, Int>()

    private fun showedQuality(source: Source) {
        (pictureHeight ?: playingResolution(source.data, source.next))?.let { shownQualities[source.url] = it }
    }

    private fun linkPlayed(source: Source) {
        val file = source.data.optString("fileId")
        val link = playedLinks.remove(file) ?: return
        link.played = true
        link.automatic = exact == null && !source.manual
        playedLinks[file] = link
    }

    /**
     * The answer that opens what she asks for in Qualidade with no search: the last file of it that played in this
     * viewing, for the same title and people ([body]), in her language. A language undone meanwhile asks again.
     */
    private fun linkFor(body: JSONObject): JSONObject? {
        val now = picking?.takeIf { it.pick.kind == PickKind.QUALITY && controls.prepared != null } ?: return null
        val asked = now.pick.asked.quality
        val wanted = wantedAudio
        val here = prepared?.data?.optString("fileId")
        return playedLinks.entries.lastOrNull { (file, link) ->
            val source = runCatching { parseSource(link.response) }.getOrNull()
            link.played && source != null && !isRecording(link.response) && file != here && file !in leftOut() + blockedFiles &&
                (if (asked == null) link.automatic else playingResolution(source.data, source.next) == asked) &&
                (wanted == null || !source.lacks(wanted)) &&
                SAME_PLAY.all { link.body.opt(it)?.toString() == body.opt(it)?.toString() }
        }?.value?.let { JSONObject(it.response.toString()).put(KEPT_LINK, true).put("more", true) }
    }

    /**
     * After a file of the quality she asked for that the server did not open, the next ones get ready by their ids, two
     * at once, and the first in the server's order that opens is tried (#4616). False when there are not two, and the
     * server's own step goes on. Torrents are left to it: they would share the network with the film.
     */
    private fun pickBeside(id: String, files: List<JSONObject>, step: () -> Unit): Boolean {
        val now = picking?.takeIf { it.pick.kind == PickKind.QUALITY && !it.late && it.slow == null } ?: return false
        val better = files.takeWhile { !it.has("torrent") }.filter { mayTakeOver(now, it) }
        if (better.size < 2) return false
        val cancel = RaceCancel()
        now.beside = cancel
        raceBeside(id, better, cancel, preparedAtOnce = PICKED_AT_ONCE) { found ->
            if (ended || picking !== now || now.beside !== cancel) return@raceBeside
            now.beside = null
            val source = found?.let { (opened, video) -> runCatching { parseSource(opened).copy(video = video) }.getOrNull() }
            when {
                source == null -> step()
                controls.prepared == null -> load(id, source, null)
                else -> {
                    remember()
                    tryBeside(id, source)
                }
            }
        }
        return true
    }

    /** [source] is ready: it goes on from where the film is, or from [at], a moment away, playing or paused as it is. */
    private fun take(id: String, source: Source, now: Picking, at: Long?, shown: FileBeside.Shown? = null) {
        if (shown?.memory != null && shown.backstage == null && controls.prepared == null) {
            // It was for the player of a film that is gone.
            shown.memory.cancel()
            return take(id, source, now, at)
        }
        besideReady = shown
        // It goes on if the search ends now: what plays reads it.
        now.slow?.entering = source.data.optString("fileId")
        stalls = 0
        if (picksVoice) restRecovery() else recovering = false
        // The engine keeps it for the player now.
        now.torrent = null
        if (controls.prepared == null) {
            // The film broke meanwhile: this file waits a little ahead of it, or where it was before she jumped.
            media?.let { if (shown?.memory == null) shown?.player?.seekTo(it.positionMs) }
            return load(id, source, null)
        }
        savePosition()
        remember()
        if (at != null) media?.run { restore(at.toInt(), playWhenReady) }
        now.taking = true
        changingPicture = true
        fileStart.because(if (now.slow != null) "slow" else "picked")
        load(id, source, prepared)
    }

    /** The film in play broke with a pick under way: what she asked for still may open, and is waited for. When it was
     * coming back from a file that did not play, nothing is on its way yet: the search goes on now. */
    private fun loseFilm(source: Source, ofTheDevice: Boolean = false) {
        if (!ofTheDevice && (source.direct == null || !readsDirectly(broke))) rememberFailure(source.data)
        if (mayReturn) leaveBehind(source)
        leftByItself(played = true)
        // Its [Picking] ends as a file of hers opens with no film to go back to.
        if (searchWaits) beforePick?.inSearch = true
        fellBack = true
        fileStart.because(lastMedia.first)
        stopSource()
        source.torrent?.let(::closeTorrent)
        showTransport()
        showQuality()
        picking?.let { tellPick(it, null) }
        loading.search(change.note)
        cancelAction()
        // One whose picture is there takes the place at once.
        picking?.takeIf { it.slow != null && it.back == null }?.let {
            // It got ready in the voice of a slow film. One that stopped may ask for another.
            val another = voicesKept?.left?.first()?.let { code -> it.slow?.wanted?.let { wanted -> language(wanted) != language(code) } } == true
            if (another || it.trial?.hurry() != true) return recoverSlow(it)
        }
        val back = picking?.back ?: return
        picking?.back = null
        back()
    }

    /** The picture of her pick is on the screen: what the notice says of it. */
    private fun pickOpened(now: Picking, source: Source, missed: String?): String {
        val details = SourceDetail.list(source.data.optJSONArray("sourceDetails"))
        val height = pictureHeight ?: playingResolution(source.data, source.next)
        val other = if (now.pick.kind == PickKind.QUALITY) qualityTold(source) else null
        val has = exact?.let { hasPicked(details, it, source) } ?: HasQuality.HERS
        return listOfNotNull(other, missed).joinToString(" ").ifEmpty {
            pickTold(now.pick, PickStage.CHANGED, OpenedPick(height, has)).notice
        }
    }

    /** Qualidade (#3653): before the title has a list, what she can ask for. */
    private fun qualitySections() = listOf(qualities(if (arriving || choices.isEmpty()) null else sources()))

    /** Every source of the title, each as a card. */
    private fun sources() = sourceSection(SourceDetail.of(prepared?.data?.optJSONArray("sourceDetails"), choices), active, listener(), ::switchSource)

    private fun qualities(sources: PanelSection?): PanelSection {
        val data = prepared?.data.takeUnless { arriving }
        val details = SourceDetail.list(data?.optJSONArray("sourceDetails"))
        // One being prepared was left aside, not refused (#4672).
        // Nor was one that was only slow: it still opens if she asks.
        val refused = failedFiles - slowFiles + blockedFiles
        val waits = details.filter { it.fileId in preparedFiles && it.fileId !in refused }.map { it.next }.toSet()
        val gone = details.filter { it.fileId in refused || it.next !in choices }.map { it.next }.toSet() - waits
        val shown = exact?.height
        val lines = if (details.isEmpty()) openingQualities(ceiling) else qualityLines(details, active, gone, ceiling,
            AskedQuality(shown, listOfNotNull(heldVoice ?: language.asked), listener().original),
            waits, shownQualities.values.toSet())
        return qualitySection(lines, shown, sources) { line ->
            pickQuality(line.quality, line.language)
        }
    }

    /** The best source of [height] from the same point, now and in the title's other episodes; without one, Automática. */
    private fun pickQuality(height: Int?, marked: String?) {
        if (casting != null && marked != null && originals().none { language(it) == language(marked) }) return
        if (ended || replacing || offline) return
        closePanels()
        dropSlow()
        val before = if (height == null) Choice(null, null) else choice()
        val film = prepared?.takeIf { controls.prepared != null }
        val source = film?.takeIf { !it.manual && height != null && playingHeight() == height }
        val under = picking?.takeIf { !it.quiet }
        // A tap on what plays, while another file is on its way.
        val stays = under != null && film != null &&
            if (height == null) under.before.exact == null && !film.manual else (keptQuality() ?: playingHeight()) == height
        if (!stays) {
            if (under?.pick?.kind == PickKind.QUALITY && under.pick.asked.quality == height) return
            // The one already marked, in play or, if Automática, being looked for. After a source of her own, or with
            // nothing on its way, Automática chooses again.
            val here = if (height != null) source != null else if (film != null) !film.manual else loading.isShown
            if (under == null && height == exact?.height && here) return
        }
        undoVoice()
        localProfile?.qualities?.keep(session.getString("household"), chooser, titleId, height)
        automaticRetry = height == null && exact != null
        slowKept = null
        restoreHeight = null
        fellBelow = false
        returns.picked()
        rises.forget()
        slowWatch.again()
        exact = height?.let { ExactQuality(it, anyAudio = casting == null, marked.takeIf { casting == null }, now = true,
            nearest = casting != null && fromPhone) }
        // A language undone after this leaves it as she picked it.
        beforePick?.exact = exact
        toldQuality = null
        toldLanguage = null
        // It is her choice now, and no longer on trial (#3251).
        endMove()
        if (stays) {
            cancelPick(picked = true)
            forgetOtherFile(requireNotNull(film))
            return keepPlaying(film)
        }
        showQuality()
        val wanted = wantedAudio
        if (source != null && (wanted == null || !source.lacks(wanted))) {
            forgetOtherFile(source)
            return keepPlaying(source)
        }
        startPick(PickKind.QUALITY, PickedFile(height), before)
        // With no film to go back to, what she asks for is all there is.
        if (picking == null) mayRise()
        // Those not tried yet come first.
        if (prepared?.data?.let { raceable(it, null).none { file -> file.optInt("resolution") == height } } != false) askSlowAgain()
        localProfile?.forgetLastFile(chooser, playedTitle(titleId))
        if (controls.prepared == null) recovering = false
        resetAttempts()
        chose()
        outcomes.search()
        resolve(titleId, 0)
    }

    /** She picked the quality of [playing]: a file she had picked before is what the play would go back to, maybe above it. One
     * that opens another file forgets it in [startPick]'s turn, which gives it back if she takes the pick back. */
    private fun forgetOtherFile(playing: Source) {
        if (chosenFile?.let { it.file != playing.data.optString("fileId") } == true) localProfile?.forgetLastFile(chooser, playedTitle(titleId))
    }

    /** The slow files of the quality she asks for have their turn in her pick, once. False when there is none. */
    private fun askSlowAgain(): Boolean {
        val now = picking?.takeUnless { it.slowToo } ?: return false
        now.slowToo = slowAgain(now.pick.asked.quality)
        return now.slowToo
    }

    /** [source] already is what she picked: only its list takes the new order, by which the resolver numbers it. */
    private fun keepPlaying(source: Source) {
        stopImproving()
        // What waits beside it was picked by the order before.
        race?.cancel()
        race = null
        releaseTorrents(keep = source.torrent)
        lateFiles.ask(titleId, again = true)
    }

    /** What the player says of a file of another quality than the one she picked, once for each quality it goes on to. */
    private fun qualityTold(source: Source): String? {
        val wanted = exact ?: return null
        if (source.manual || source.local || isPicked(source)) return null
        val details = SourceDetail.list(source.data.optJSONArray("sourceDetails"))
        val height = pictureHeight ?: (details.find { it.next == source.next } ?: return null).resolution
        if (toldQuality == (height ?: 0)) return null
        toldQuality = height ?: 0
        return qualityNotice(wanted.height, height, hasPicked(details, wanted, source))
    }

    /** What the title has of [wanted], now that [source] plays. */
    private fun hasPicked(details: List<SourceDetail>, wanted: ExactQuality, source: Source) =
        if (details.any { it.next == source.next && it.resolution == wanted.height }) HasQuality.MISLABELED
        else qualityHas(details, askedQuality(wanted))

    /** What was kept of [source] when it was the last file. */
    private fun keptOf(source: Source) =
        localProfile?.lastFile(chooser, playedTitle(titleId))?.takeIf { it.file == source.data.optString("fileId") }

    /** She chose this very file, or its language, now or in another play. */
    private fun isPicked(source: Source) = keptOf(source)?.picked == true

    private fun playbackSettings(): (() -> Unit)? = if (casting != null) null else PlaybackSettingsLink.open?.let { open -> {
        open(chooser)
        finish()
    } }

    private fun switchSource(number: Int) {
        if (ended || replacing || number == active && picking == null) return
        closePanels()
        pickSource(number)
    }

    /** Her tap on a source, here or on her phone. */
    private fun pickSource(number: Int) {
        dropSlow()
        if (number == active && controls.prepared != null) {
            cancelPick()
            return prepared?.let(::keepTemporary) ?: Unit
        }
        undoVoice()
        chose()
        val detail = SourceDetail.list(prepared?.data?.optJSONArray("sourceDetails")).find { it.next == number }
        startPick(PickKind.SOURCE, PickedFile(detail?.resolution, source = number, label = detail?.let(::sourceLabel)))
        if (picking == null) mayRise()
        // The list changed under the panel.
        if (number !in choices && picking != null) return failPick("no_source", ending = PickEnding.LEFT_LIST)
        resolve(titleId, number - 1, manual = true)
    }

    /** [playing] stood in for what she picked, and her tap makes it the file she wants. */
    private fun keepTemporary(playing: Source) {
        val file = playing.data.optString("fileId").takeIf { it.isNotBlank() } ?: return
        val before = chosenFile
        if (before?.file == file || before == null && !fellBelow) return
        keepLast(FinderStore.LastFile(file, true, true, before?.voice))
        fellBelow = false
        returns.picked()
    }

    /** Whom the cards of Fonte are for: the profile's languages, and the title's own. */
    private fun listener(): Listener {
        val original = prepared?.data?.optJSONArray("originalAudio")
        return Listener(plan?.lists?.audio.orEmpty(),
            List(original?.length() ?: 0) { original!!.optString(it) })
    }

    /** Opções (#2053), in the order the web shares (PlayerOptions, #2098). */
    private fun optionMenu(): List<MenuRow> {
        val online = download == null
        val phone = phone
        val float = if (phone != null && online && !arriving && phone.canFloat) ({
            overlay.hide()
            phone.float()
        }) else null
        val settings = if (online) playbackSettings() else null
        val tvs = toTv?.takeIf { sentTitle() != null }
        return optionRows(speedPanel(), float, settings,
            host?.let { tv -> { connectPhone(tv) } }, host?.let { tv -> remoteRow(remotes, tv::forget) },
            picture = titleView?.let { picture().section(it, overlay.panel.isOpen) }, download = playerDownload?.row(), report = ::reportProblem,
            tv = tvs?.takeIf { it.open || it.casts || it.none }?.let { it::choose })
    }

    /** What is on, for the bar, the pause screen and Detalhes: the film and its episode line. */
    private fun currentFilm(): Pair<FilmFacts, String?> {
        val local = download
        val original = titleId == session.optString("film") && local == null
        val card = (if (original) session.optJSONObject("details") else null)
            ?: listed()
        // A downloaded episode is saved as "série · código · nome": the bar names each once.
        val code = local?.takeIf { it.show != null }?.let { "T${it.season}E${it.number}" }
        val at = code?.let { local.title.indexOf(" · $it") } ?: -1
        val title = local?.title?.let { if (at > 0) it.substring(0, at) else it } ?: filmTitle ?: card?.optString("title")?.takeIf { it.isNotBlank() }
            ?: (if (original) session.optString("title") else "").ifBlank { episode?.title ?: "" }
        val subtitle = if (code != null) { if (at > 0) local.title.substring(at + 3) else code } else episode?.title?.takeUnless { it == title }
        return FilmFacts.of(title, filmDetails.takeIf { episode == null }, card) to subtitle
    }

    /** The title on screen, as the one who opened the player told it, or as the list does. */
    private fun titleCard() = session.optJSONObject("details")?.takeIf { titleId == session.optString("film") } ?: listed()

    /** The title on screen, as the list of the group knows it. */
    private fun listed() = (0 until films.length()).asSequence().map { films.getJSONObject(it) }.firstOrNull { it.optString("id") == titleId }

    private fun describeTitle() {
        if (!::overlay.isInitialized) return
        val (film, subtitle) = currentFilm()
        ageRating?.describe(playedTitle(titleId), film.brazilianRating.takeIf { episode == null })
        overlay.describe(film, subtitle)
        // A TV that got the title from a phone has it in its own list.
        val card = if (download != null) null else titleCard()
        // An episode is its code and its name, as on the site.
        val line = episode?.title ?: subtitle.takeIf { download?.show != null } ?: film.title
        fun picture(of: String) = card?.optString(of)?.takeIf { it.startsWith("https://") }
        // The logo says the title alone, and an episode's line says more. The phone's screen has none yet (#3977).
        loading.describe(line, picture("backdrop"), picture("logo").takeIf { isTelevision() && line == film.title })
    }

    /** Detalhes (#2055, #3761): the way to the title's page, the film, then what plays. */
    private fun openDetails() {
        if (ended || replacing) return
        overlay.openPanel("Detalhes", {
            listOfNotNull(titlePage()?.let { PanelSection("page", "Detalhes", way = PanelWay("Ver mais detalhes", it)) }) + detailSections()
        })
    }

    private fun detailSections(): List<PanelSection> {
        val (film, subtitle) = currentFilm()
        return detailsPanel(film, subtitle, trace.searchReasons, if (arriving) null else ::playingNow)
    }

    private fun offerSearchDetails() {
        val reasons = trace.searchReasons
        if (reasons.isEmpty()) return
        loading.search.visibility = View.VISIBLE
        loading.search.setOnClickListener { overlay.openPanel(SEARCH_DETAILS, { searchDetails(reasons) }) }
    }

    /** Ver mais detalhes (#3466): the player keeps the place and closes, and the app opens the title's page, a show's
     * on this episode. None for a download without a connection, which has no page to open. */
    private fun titlePage(conversation: Boolean = false): (() -> Unit)? {
        val open = PlaybackSettingsLink.details ?: return null
        val local = download
        if (local != null && getSystemService(ConnectivityManager::class.java)?.activeNetwork == null) return null
        val film = (if (local != null) local.show ?: local.id else titleId).ifBlank { return null }
        val code = if (local?.show != null) "T${local.season}E${local.number}" else episode?.code
        return {
            val page = JSONObject().put("film", film).put("code", code)
            if (conversation) page.put("conversation", true).put("person", local?.person ?: chooser)
            open(page.toString())
            finish()
        }
    }

    /** The source on screen, or the download, for Detalhes. */
    private fun playingNow(): NowPlaying {
        val file = download?.let { store.localFile(it.person, it.id) } ?: prepared?.takeIf { it.local }?.let { java.io.File(it.url) }
        if (download != null || file != null) {
            val detail = SourceDetail(0, keptQuality(), size = file?.length()?.takeIf { it > 0 })
            return nowPlaying(detail, Listener(emptyList()), shownMedia, media, downloaded = true)
        }
        val data = prepared?.data
        val listed = playingDetail(data?.optJSONArray("sourceDetails"), active)
        // Without a description, the server may still have read its languages.
        val spoken = data?.optJSONArray("audio")
        val detail = if (listed.audio.isNotEmpty()) listed else listed.copy(audio = List(spoken?.length() ?: 0) { spoken!!.optString(it) })
        return nowPlaying(detail, listener(), shownMedia, media, previous = previous)
    }

    private fun seekTo(value: Int) {
        if (replacing) return
        // From the end too: Media3 goes on from there, and the title counts as playing again.
        val online = controls.prepared
        if (online != null) online.seekTo(value)
        else if (only != null || download != null && localReady) {
            val player = titleView?.player
            starts.interrupted(StartInterruption.SEEK)
            val target = seekPosition(value, maxOf(player?.duration?.toInt() ?: 0, only?.length ?: 0))
            player?.seekTo(target.toLong())
            // The file may still be opened by another player.
            if (only != null) media?.run { restore(target, playWhenReady) }
        }
        // The bar goes there in the press, and not up to 500 ms later with the clock (#5053).
        refreshControls()
    }

    /** The title she took to its end with the TV's arrows (#3554) or the phone's taps (#3650): the next episode is offered there and starts only on OK. */
    private var broughtToEnd: PlayerView? = null

    /** In the credits, or so close to the end that it comes before she could tell. */
    private fun nearEnd(value: Int): Boolean {
        val length = controls.prepared?.duration?.toLong() ?: titleView?.player?.duration ?: return false
        return value >= length - PlayerControls.STEP_MS || markers()?.inCredits(value.toLong()) == true
    }

    private fun seek(delta: Int) {
        if (replacing) return
        val online = controls.prepared
        // Past the end there is nothing to skip to, and ending twice would count twice.
        val position = if (online != null) {
            if (controls.player == null && delta > 0) return
            online.currentPosition
        } else {
            if (only == null && (download == null || !localReady || (localEnded && delta > 0))) return
            (titleView?.player?.currentPosition ?: only?.let { media?.positionMs })?.toInt() ?: return
        }
        broughtToEnd = null
        seekTo(position + delta)
    }

    private fun connectPhone(tv: LiveHost) {
        overlay.panel.close()
        connecting?.close()
        connecting = ConnectPhone(this, tv::invite)
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (!::overlay.isInitialized) return super.dispatchKeyEvent(event)
        // OK starts the game, then plays it, until an arrow chooses a button or a control has the focus;
        // Back leaves.
        if (loading.startupKey(event, overlay.panel.isOpen || nextEpisode.shown)) return true
        if (loading.isShown && (loading.action.hasFocus() || loading.alternative.hasFocus() || loading.search.hasFocus() || loading.answering) &&
            event.keyCode in listOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER))
            return super.dispatchKeyEvent(event)
        if (loading.moveAnswer(event)) return true
        if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
            val ok = event.keyCode in listOf(KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER)
            // The arrows may just have left the intro, or come to it.
            if (ok && overlay.onBar) {
                overlay.settle()
                skip.update(markers(), marked()?.currentPosition?.toLong() ?: 0L)
            }
            // With the controls away or the arrows moving, OK takes the skip on screen, as on a streaming service's TV app.
            if (ok && skip.shown && (!overlay.shown || overlay.onBar)) {
                skip.button.performClick()
                return true
            }
            if (ok && languageOffer.takes && !overlay.shown && !nextEpisode.shown) {
                languageOffer.action.performClick()
                return true
            }
            // On TV, left and right move the title at once, unless a choice is on screen (#3554).
            if (event.keyCode in listOf(KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT) &&
                !overlay.shown && !nextEpisode.shown && !languageOffer.takes && !loading.isShown) {
                refreshControls()
                if (overlay.movable) {
                    overlay.move(event)
                    return true
                }
            }
            if (!nextEpisode.shown && event.keyCode in listOf(
                    KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_DPAD_LEFT,
                    KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN)) {
                val hidden = !overlay.shown
                showTransport()
                if (hidden) {
                    overlay.focusToggle()
                    return true
                }
            }
            if (event.keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || event.keyCode == KeyEvent.KEYCODE_MEDIA_PLAY ||
                event.keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                if (event.keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || playingNow == (event.keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE))
                    overlay.toggle.performClick()
                showTransport()
                return true
            }
            if (event.keyCode == KeyEvent.KEYCODE_BACK && backHandled()) {
                keyBack = true
                main.post { keyBack = false }
                return true
            }
            if (event.keyCode == KeyEvent.KEYCODE_MEDIA_NEXT && nextEpisode.offered) {
                nextEpisode.start()
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    /** Back cancels the countdown, then closes the panel or Detalhes, then hides the controls on TV. */
    private fun backHandled(): Boolean {
        if (nextEpisode.counting || nextEpisode.gapVisible) {
            nextEpisode.cancelCountdown()
            return true
        }
        if (isTelevision() && ::overlay.isInitialized && !overlay.shown && languageOffer.refused()) return true
        return ::overlay.isInitialized && overlay.back()
    }

    /** Set while the Back key that was just handled is still being dispatched. */
    private var keyBack = false

    /**
     * Android 13+ also runs this callback for the key, after [dispatchKeyEvent] handled it, and alone for the
     * back gesture. Without it the system leaves the player.
     */
    private fun listenForBack() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
        onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
            if (keyBack) keyBack = false else if (!backHandled()) finish()
        }
    }

    private var exhausted = false
    private val acceptsStart get() = generation == 0 || (isTelevision() && controls.player == null &&
        (exhausted || (controls.prepared != null && successor == null && !deciding)))

    internal fun state(): JSONObject =
        when {
            acceptsStart -> ready.state(generation).loadingTitle()
            replacing -> JSONObject().put("type", "idle").loadingTitle()
            (nextEpisode.offered || deciding) && controls.prepared != null ->
                requireNotNull(controls.prepared).state().put("playing", false).put("countdown", nextEpisode.counting)
                    .also { episode?.report(it) }
            else -> controls.state().also {
                if (controls.player != null) {
                    it.put("sources", org.json.JSONArray(choices))
                    prepared?.data?.optJSONArray("sourceDetails")?.let { details ->
                        it.put("sourceNames", sourceNames.of(details, choices))
                    }
                    episode?.report(it)
                    titleView?.player?.let { media ->
                        // It waits for its file, and goes on by itself: the phones offer to pause it (#3769).
                        val buffering = media.playWhenReady && media.playbackState == Player.STATE_BUFFERING
                        it.put("playing", media.isPlaying || buffering)
                        if (buffering) it.put("buffering", true)
                    }
                    if (successor != null) it.put("hasNext", true)
                    it.put("pick", pickSaid)
                    markers()?.skipAt(it.getLong("position"))?.let { skip ->
                        it.put("skip", JSONObject().put("label", skip.label).put("to", minOf(skip.toMs, it.getLong("duration"))))
                    }
                } else it.loadingTitle(heldFilm)
            }
        }

    /** The title on its way, for the phones' remotes to stay on it (#3769); a failure or a choice has none, but the
     * question of the language, which they answer too (#3940). [held]: they control it too, beside its buttons (#6050). An
     * older phone or site reads the title and the buttons alone, as before. */
    private fun JSONObject.loadingTitle(held: LivePlayer? = null) = apply {
        if (!arriving && !replacing && !loading.asking && held == null) return@apply
        val coming = JSONObject().put("film", titleId).also { episode?.report(it) }
        toldOffers = offersNow()
        if (toldOffers.isNotEmpty()) coming.put("choices", JSONArray(toldOffers))
        coming.put("pick", loading.asked)
        held?.state()?.let {
            if (it.getBoolean("playing")) it.put("buffering", true)
            episode?.report(it)
            coming.put("held", it)
        }
        put("loading", coming)
    }

    private fun offersNow() = loading.offers.map { it.text.toString() }
    private var toldOffers = emptyList<String>()

    /** The loading screen's buttons changed since the phones heard of them. */
    private fun tellOffers() {
        if ((arriving || loading.asking) && offersNow() != toldOffers) report()
    }

    /** A phone pressed one of them, by its words: one that left the screen meanwhile does nothing. */
    private fun choseOffer(frame: JSONObject) {
        loading.offers.find { it.text.toString() == frame.optString("value") }?.performClick()
    }

    internal open fun report() {
        val tv = host?.takeIf { it.open }
        if (ended || (tv == null && casting == null)) return
        // For the moment the picture takes to change, the remotes stay as they were, as the controls do.
        if (picking?.taking == true && controls.prepared == null && !loading.isShown) return
        tv?.report(controlled, state()) ?: casting?.channel?.report(state())
        remotePanels.follow()
    }

    /** A phone came, left or was removed. A question ends with the connection it came by. A film goes on without it, and
     * the profile it handed over leaves with "Sair do controle" (`left`) or with the phone's removal. */
    private fun phonesChanged(next: List<Remote>) {
        fun here(id: String) = next.any { it.id == id && it.connected }
        remotes = next
        remotePanels.keep(next.filter { it.connected }.map { it.id }.toSet())
        if (::overlay.isInitialized) overlay.panel.renewList(PlayerOptions.label("remote"))
        incoming?.takeIf { !here(it.controller) }?.let {
            it.cancel()
            incoming = null
            report()
            leaveUnlessCast()
        }
        if (handoff?.let { taken -> next.none { it.id == taken.controller } } == true) finish()
    }

    /** The title a phone sent with nothing playing (#3037): this player opened only for it. */
    private val sent by lazy { original.optJSONObject("cast") }

    /** Refused, or its phone left: with no title that plays or opens, there is nothing to go back to here. */
    private fun leaveUnlessCast() {
        if (sent != null && media == null && incoming == null && castTitle == null) finish()
    }

    /** The place a phone sent with the title (#3768), once, over the one the server has. */
    private var sentPlace: Int? = null

    /** The title a phone sent that has the player, for its phone to hear once another takes its place (#4921). */
    private var castTitle: JSONObject? = null
    /** One that waits for the place of what plays to be saved. */
    private var swapping: JSONObject? = null
    /** What plays was paused to save its place. */
    private var pausedToSwap = false

    private fun tellReplaced(old: JSONObject, next: JSONObject) {
        val same = listOf("controller", "film", "episodeId").all { old.optString(it) == next.optString(it) }
        if (!same) host?.replaced(old)
    }

    /** [next] has the player from here on. */
    private fun tookPlace(next: JSONObject) {
        swapping = null
        castTitle?.let { tellReplaced(it, next) }
        castTitle = next
    }

    /** The TV's question of an earlier title gives its place to [next]'s. */
    private fun callOffQuestion(next: JSONObject) {
        val asked = incoming ?: return
        asked.cancel()
        incoming = null
        tellReplaced(asked.frame, next)
        // It was accepted already, and waited for the place of what plays.
        if (swapping == null) endSwap()
    }

    /** A title that waits for the place of what plays gives up for [next], which needs nothing more to come in. */
    private fun callOffSwap(next: JSONObject) {
        swapping?.let { tellReplaced(it, next) }
        swapping = null
        endSwap()
    }

    private fun endSwap() {
        if (!replacing) return
        ++resolution
        replacing = false
        if (pausedToSwap) controls.player?.start()
        pausedToSwap = false
        // What it waited for ended with the request above.
        cancelPick()
    }

    /** Nothing plays yet: what is looked for or opened ends now, or the next title would wait for its answer. */
    private fun dropOpening() {
        ++resolution
        cancelOpening()
    }

    private fun playSent(frame: JSONObject, item: JSONObject?, place: Int?, answer: (String) -> Unit) {
        val film = frame.getString("film")
        val confirmed = frame.optBoolean("replace")
        if (confirmed) callOffSwap(frame)
        if (ended || replacing) return answer("busy")
        completedFilm = false
        // Her phone's clock is another one: it counts from when the title came.
        val asked = startedBy ?: StartIntent(StartTrigger.PLAY, SystemClock.elapsedRealtime())
        startedBy = null
        fun start() {
            startedBy = asked
            tookPlace(frame)
            beginTitle(film, item, place)
            answer("opening")
        }
        val current = controls.player
        if (current == null) {
            if (confirmed) dropOpening()
            start()
        } else {
            swapping = frame
            replace(current, film, item, { swapping = null; answer("declined") }, confirmed, ::start)
        }
        item?.let { readSentName(film, it) }
    }

    private fun cast(frame: JSONObject) {
        val id = frame.optString("controller")
        val film = frame.getString("film")
        val item = castEpisode(frame)
        val place = if (frame.has("position")) frame.getInt("position") else null
        // Its sender said yes to replacing whatever is here by now (#4921).
        val confirmed = frame.optBoolean("replace")
        // From before that, only the phone that sent a place waits for the answer, to close its own player.
        fun answer(said: String) { if (place != null || confirmed) host?.answer(id, said) }
        // Without the phone's identity it cannot switch profiles.
        if (id.isEmpty()) return playSent(frame, item, place) {}
        if (remotes.none { it.id == id && it.connected }) return
        val others = handoff != null && handoff?.controller != id
        if (confirmed) callOffQuestion(frame) else if (incoming != null || others) return answer("busy")
        // The PIN another phone gave is not this one's.
        if (frame.getString("chooser") == chooser && !others) return playSent(frame, item, place, ::answer)
        // A yes to replacing is all it takes from a profile with no PIN; what is on goes on until the PIN is right.
        if (!confirmed) answer("asking")
        // The player's own worker may be stuck on what the first title waits for.
        val offer = CastHandoff(this, requireNotNull(token), original, frame, if (confirmed) torrentWorker else worker)
        ageRating?.leave()
        incoming = offer
        val version = generation
        if (!confirmed && nextEpisode.counting) nextEpisode.cancelCountdown()
        offer.ask(chooser, confirmed, asking = { if (confirmed) answer("asking") }, decline = { incoming = null; report(); answer("declined"); leaveUnlessCast() }) {
            // The question came before the film: it counts from her answer.
            startedBy = null
            val asked = StartIntent(StartTrigger.PLAY, SystemClock.elapsedRealtime())
            if (confirmed) {
                callOffSwap(frame)
                if (nextEpisode.counting) nextEpisode.cancelCountdown()
            }
            if ((!confirmed && generation != version) || replacing) {
                incoming = null
                report()
                answer("declined")
                return@ask
            }
            fun start() {
                if (incoming !== offer || ended) return
                startedBy = asked
                incoming = null
                handoff = offer
                requests.castProof = offer.proof
                castSession = JSONObject().put("household", original.getString("household"))
                    .put("attendees", JSONArray().put(offer.person)).put("chooser", offer.person)
                    .put("playbackProfile", offer.profile.getJSONObject("playbackProfile"))
                // Her profile is the one that watches now: the others' phones hear it before what plays (#3767).
                host?.attach(controlled)
                item?.let { nameSent(film, it, offer.entry) }
                tookPlace(frame)
                beginTitle(film, item, place)
                answer("opening")
            }
            val current = controls.player
            if (current == null) {
                if (confirmed) dropOpening()
                start()
            } else replace(current, film, item, { answer("declined") }, confirmed, ::start)
        }
    }

    internal fun receive(frame: JSONObject) {
        if (ended) return
        when (frame.getString("type")) {
            "remotes" -> phonesChanged(Remote.list(frame))
            "opened" -> {
                phonesChanged(Remote.list(frame))
                // The last code ended with the connection it came by.
                connecting?.renew()
            }
            "left" -> if (frame.getString("controller") == handoff?.controller) finish()
            "invite" -> connecting?.show(frame)
            "claimed" -> if (connecting?.spent(frame.getString("code")) == true) {
                connecting?.close()
                connecting = null
                tell("${frame.getString("name")} conectado.")
            }
            "panel" -> askedPanel(frame)
            "here" -> leaveToPhone(frame)
            "choose" -> choseOffer(frame)
            // Its sender said yes to replacing what is on, opening or stuck (#4921).
            "title" -> cast(frame)
            "start" -> if (acceptsStart) ready.accept(frame, generation)?.let {
                // Nothing is on: it takes nobody's place.
                castTitle = null
                cast(frame)
            }
            "source" -> {
                val player = controls.player ?: return
                val choice = frame.optInt("value")
                if (!replacing && choice in choices && player.consume(frame)) {
                    if (choice != active || picking != null) pickSource(choice) else report()
                }
            }
            "next", "cancel", "replace" -> {
                val player = controls.prepared ?: return
                if (replacing || !player.consume(frame)) return
                when (frame.getString("type")) {
                    "replace" -> cast(frame)
                    "cancel" -> if (nextEpisode.counting || nextEpisode.gapVisible) nextEpisode.cancelCountdown()
                    "next" -> if (nextEpisode.offered) nextEpisode.start()
                        else if (controls.player != null) requestNext()
                }
            }
            else -> if (!replacing) {
                heldFilm?.let {
                    it.applyCommand(frame)
                    return report()
                }
                val plays = when (frame.getString("type")) { "play" -> true; "pause" -> false; else -> null }
                if (plays == null || !playChange(plays)) controls.receive(frame)
            }
        }
    }

    private val retries = PlaybackRetries()
    private var checkpoint: PlaybackCheckpoint? = null
    private var replacing = false
    /** Started from the beginning after the saved position could not be read (#2092): no position is read or saved. */
    private var unsaved = false
    /** Sources of this play that did not open on the device (#2092). */
    private val failedFiles = mutableSetOf<String>()
    /** The languages whose [lacking] files this play took back, with no other left. */
    private var takenBack: List<String>? = null
    /**
     * The files known since an earlier play to lack the languages this one needs (#4865). The one that played last is
     * no worse than the others once the language ran out, but it is with "Só estes" and no language to look for (#4864).
     * One she picked is hers.
     */
    private val lacking: Set<String> get() {
        val needed = language.needed
        if (needed == takenBack || language.avoided != null) return emptySet()
        // A row marked "só em" is a pick of a quality too.
        if (exact?.anyAudio == true) return emptySet()
        val files = store.setAside.ofAll(playedTitle(titleId), needed).ifEmpty { return emptySet() }
        val last = localProfile?.lastFile(chooser, playedTitle(titleId))
            ?.takeIf { language.picked == null && (it.picked || language.preferred != null && language.requested == null) }
        return files - setOfNotNull(last?.file)
    }

    /** Those left for last, for [lacking] her language or being [leftAbove], that this play did not give up itself. */
    private val untried get() = lacking + leftAbove - failedFiles - preparingFiles - setAside

    /**
     * No other file is left: those [lacking] have their turn, once for the same languages, and the title is asked again from
     * its first file. False when there is none, and the play ends.
     */
    private fun takeBack(): Boolean {
        if (rise()) return true
        if (untried.isEmpty()) return false
        takenBack = language.needed
        remaining = Int.MAX_VALUE
        return true
    }
    private var deviceTried = 0
    /** What the play says of its switches: only sources the player had count (#3721). */
    private var change = PlaybackRecovery.SourceChange()
    /** The player had a source and left it: one more tried. */
    private fun gaveUp(played: Boolean) {
        deviceTried++
        leftByItself(played)
    }
    private fun leftByItself(played: Boolean) = changed(change.leaving(played))
    private fun changed(next: PlaybackRecovery.SourceChange) {
        change = next
        if (sourceNote != PlaybackRecovery.Position.FROM_START) sourceNote = next.note
    }
    /** Which try this is, from the second on: the first one is just the step, as on the site. */
    private fun attemptNote() = if (deviceTried == 0) null else PlaybackRecovery.attemptNote(deviceTried + 1)
    private var remaining = Int.MAX_VALUE
    private var attemptedLinks = JSONArray()
    @Volatile private var opening: okhttp3.Call? = null
    private val preparingFiles = mutableSetOf<String>()
    /** Those the debrid prepared in this title, for Qualidade: a pick asks for them again, and says so until they open. */
    private val preparedFiles = mutableSetOf<String>()
    /** Files that may well open later: the debrid was slow with them, or the connection dropped. The search goes on
     * without them, and her next play or pick may have them again. */
    private val setAside = mutableSetOf<String>()
    /** The ones of them whose film stopped here. */
    private val stoppedHere = mutableSetOf<String>()
    /** Those she tries again after: another file is looked for first, and with none left they have their turn, once. */
    private var comeBack = emptySet<String>()
    /** Every file this play does not go back to by itself: the ones it left as slow are in [failedFiles]. */
    private fun leftOut(above: Set<String> = leftAbove, restoring: Boolean = false) =
        (if (restoring) failedFiles - slowFiles else failedFiles) + preparingFiles +
            (if (restoring) setAside - comesBack() else setAside) + otherVoices + lacking + above + picking?.skipped.orEmpty()
    /** A stop, or a link that did not open, does not take what she picked from her: it is tried again, ever more apart (#6253). */
    private fun comesBack(): Set<String> {
        val file = chosenFile?.file
        return if (pinnedHeight == null && file == null) emptySet() else stoppedHere + listOfNotNull(file)
    }
    private val blockedFiles = mutableSetOf<String>()
    private var terminalReason = "no_source"
    /** The audio language this play asks the resolver for (#2607). */
    private var language = PlaybackLanguage(null)
    /** The audio language she picked in the player (#2636), kept for the rest of the viewing. */
    private var pickedAudio: String? = null
    /** She picked it in a title before this one: it goes ahead of hers, and "Só estes" limits the play again (#3936). */
    private var pickedEarlier = false
    /** The one of a play before this viewing, when [pickedAudio] is still it: it is of its title and of the show's next episodes (#6156). */
    private var recalledAudio: String? = null
    /** What the play asked for before her last pick, back in place when no source has the picked language. */
    private var beforePick: BeforePick? = null
    private class BeforePick(val audio: String?, val recalled: String?, val earlier: Boolean, val language: PlaybackLanguage, var exact: ExactQuality?, val track: String?) {
        /** The film is gone, and the search after it looks for the voice she picked. */
        var inSearch = false
    }
    /** The language she took when the title had none of hers (#3940): for this title or episode, not the next. */
    private var acceptedAudio: String? = null
    /** The server was asked what the title has, once this device's files ran out. */
    private var askedServer = false
    private fun playLanguage() = PlaybackLanguage(preferences, pickedAudio, acceptedAudio, pickedEarlier)
        .also { it.marked = exact?.marked }

    private fun resetAttempts() {
        deviceTried = 0
        changed(PlaybackRecovery.SourceChange())
        remaining = Int.MAX_VALUE
        languageTried = 0
        missedLanguage = null
        keptVoices = null
        beforePick?.inSearch = false
        askedServer = false
        lostBy = null
        searched.clear()
        passedBy.clear()
        preparingFiles.clear()
        setAside.clear()
        stoppedHere.clear()
        forgetVoices()
        comeBack = emptySet()
        terminalReason = "no_source"
        failures.again()
        lastMedia = "media_error" to null
        lastFailed = null
    }

    private fun countCandidate(data: JSONObject) {
        val available = data.optInt("remaining", data.optJSONArray("sources")?.length()?.minus(1) ?: 0)
        remaining = minOf(remaining - 1, available)
    }

    private fun cancelAction() {
        val cancel = {
            ++resolution
            finish()
        }
        // While it looks for her language, she can take any other (#2703).
        val another = requestedAudio != null && controls.prepared == null
        loadingChoice = if (another) Pair(::watchInAnotherLanguage, cancel) else Pair(cancel, null)
        loading.action.text = if (another) PlaybackRecovery.OTHER_LANGUAGE else "Cancelar"
        loading.action.visibility = View.VISIBLE
        loading.alternative.text = "Cancelar"
        loading.alternative.visibility = if (another) View.VISIBLE else View.GONE
        refreshControls()
        holdLoadingFocus()
    }

    /** "Assistir em outro idioma": the files in her language stop, and any other plays. */
    private fun watchInAnotherLanguage() {
        race?.cancel()
        cancelOpening()
        pressed = true
        language.avoid()
        endVoiceSearch()
        // What was refused for not being hers may play now.
        forgetVoices()
        missedLanguage = null
        remaining = Int.MAX_VALUE
        resolve(titleId, 0)
    }

    /** The question the server wrote for a title with none of her languages (#3940), with a button for each one it has. [lost]: why the film that played ended. */
    private fun askLanguage(asks: JSONObject, lost: String?): Boolean {
        if (casting != null) return false
        val listed = asks.optJSONArray("languages") ?: return false
        val languages = List(listed.length()) { listed.getJSONObject(it) }
        val message = asks.optString("message")
        if (message.isEmpty() || languages.isEmpty()) return false
        val settings = playbackSettings()
        loadingChoice = settings?.let { Pair({}, it) }
        loading.ask(lost?.let { PlaybackRecovery.askLanguage(it, episode != null) } ?: message, languages.map { said ->
            said.getString("label") to { acceptLanguage(said.optString("code").ifEmpty { null }) }
        }, settings?.let { PlaybackRecovery.LABELS.getValue("settings") })
        focusAction()
        report()
        return true
    }

    /** She takes [code], or any language when the file names none. No setting changes. */
    private fun acceptLanguage(code: String?) {
        if (ended || revoked) return
        loadingChoice = null
        // Her own choice starts the count of files that did not open again.
        resetAttempts()
        starts.answered()
        if (code == null) return watchInAnotherLanguage()
        pressed = true
        acceptedAudio = code
        language = playLanguage()
        media?.speak(code)
        resolve(titleId, 0)
    }

    /** With "Só estes" and no file of hers left, the server says which languages the title has. False when it already did. */
    private fun asksServer(id: String): Boolean {
        if (askedServer || !onlyHers || heldVoice != null || terminalReason == "preparing") return false
        askedServer = true
        language.giveUp()
        remaining = Int.MAX_VALUE
        resolve(id, 0)
        return true
    }

    // The one move to a better picture (#3251), at the start of a play.
    private var watched = WatchedVideo()
    /** It moved once, she chose the source, or the play started from the device: the picture stays. */
    private var pictureStays = false
    private var adaptiveChange = false
    /** What is looked for or checked for it now; its cancel closes what it opened. */
    private var improving: RaceCancel? = null
    /** A candidate opened via [raceBeside] waiting to reach [UPGRADE_TORRENT_THROUGHPUT] before taking over. */
    private var improvingFound: Pair<JSONObject, VideoCache.Phone?>? = null
    /** The better file as it gets ready beside the film, which goes on: it takes over only if it keeps up (#5442). */
    private var betterTrial: Trial? = null
    /** What lets the film read before it; there from the beginning of the trial to its end. */
    private var betterFirst: FilmFirst? = null
    /** The larger ones that the log said were too large for the network. */
    private val tooLarge = mutableSetOf<String>()
    /** Files that did not serve for it. */
    private val refused = mutableSetOf<String>()
    /** The source the better one took over from, until that shows its first frame: it plays again if it does not. */
    private var cameFrom: Source? = null
    /** A move that shows its picture is on trial: what it came from, where it went and since when. */
    private class Move(val from: Source, val file: String, val at: Long)
    private var moved: Move? = null
    private var stops = Stops()
    /** Moves made because the video kept stopping, when the title began to play, and the file it plays. */
    private var stopMoves = 0
    private var startedAt = 0L
    private var startedFile = ""
    private var backupRounds = 0
    private var backupSearch: RaceCancel? = null
    private var backup: Source? = null

    /** A direct link can start without a race, even with another file in its list. */
    private fun seekBackup(source: Source) {
        if (backupSearch != null || backupRounds >= Stops.MOVES || source.local ||
            source.data.has("torrent") || replay != null || picking != null || cameFrom != null ||
            slowKept?.stays(source.data.optString("fileId"), ::listedFiles) == true) return
        val kept = voicesAfter(source)
        val voice = (if (kept != null) kept.left.listed(source)
            else (if (episode != null) episodeVoice() else originals().firstOrNull()) ?: heard(source)) ?: return
        // Under what she picked, one that sent nothing beside the film a moment ago is worse than a slow film (#6253).
        val files = othersThan(source, voice, below = true).filterNot {
            it.has("torrent") || it.optBoolean(TO_FETCH) || picked(source) && it.getString("fileId") in sentNothing
        }
        val fixed = heldHeight(source)
        val height = playingResolution(source.data, source.next)
        val links = if (fixed != null) {
            val down = if (height != null && pinnedHeight != null) nextDown(files, height, voice) else null
            ofQuality(files, fixed, voice).ifEmpty { ofQuality(files, down, voice) }.take(SLOW_FILES_TRIED)
        } else if (height == null) {
            files.filter { speaksLanguage(it.optJSONArray("audio"), voice) }.take(SLOW_FILES_TRIED)
        } else {
            val same = ofQuality(files, height, voice)
            val lower = ofQuality(files, nextDown(files, height, voice), voice)
            // Reserve the last probe for the next quality, as in web-player.ts.
            if (lower.isEmpty()) same.take(SLOW_FILES_TRIED)
            else (same.take(SLOW_FILES_TRIED - 1) + lower).take(SLOW_FILES_TRIED)
        }
        if (links.isEmpty()) return
        stopImproving()
        backupRounds++
        val search = RaceCancel()
        backupSearch = search
        raceBeside(titleId, links, search, first = true, directVoice = voice) { found ->
            if (search.cancelled || playingSource !== source) return@raceBeside
            if (found == null) {
                backupSearch = null
                keepSlow(source)
                return@raceBeside
            }
            val (data, video) = found
            backup = parseSource(data).copy(video = video)
        }
    }

    private fun cancelBackup() {
        backupSearch?.cancel()
        backupSearch = null
        backup?.torrent?.let(::closeTorrent)
        backup = null
    }

    private fun resetStops() {
        checkingPreparation = null
        cancelBackup()
        stops.resetWindow()
    }

    private fun playingHeight() = prepared?.let { playingResolution(it.data, it.next) }

    private var resizeVariants: ((Int) -> Unit)? = null
    private var pinVariant: (() -> Unit)? = null

    private val comparisons = ComparisonBudget()
    private var recoveringReserve = false
    private var resizeComparison: ((Int) -> Unit)? = null

    /** A resolver or trial can answer before the posted network callback runs. */
    private fun comparisonAllowed(): Boolean {
        if (onWifi()) return true
        stopComparisons()
        return false
    }

    private fun stopComparisons() {
        // Keep the adaptive group available for the next window check. A pending restoration still stops.
        pinVariant?.invoke() ?: stopImproving()
        val now = picking ?: return
        val slow = now.slow ?: return
        if (slow.restore != null) dropSlow() else if (!onWifi()) onlySmaller(now, slow)
    }

    /** Off Wi-Fi the search goes on, for a smaller copy alone. */
    private fun onlySmaller(now: Picking, slow: SlowSearch) {
        if (slow.below != null || now.taking || now.back != null) return
        slow.incomplete = true
        goDown(now)
    }

    private fun stopImproving() {
        checkingUpgrade = null
        comparisons.reset()
        resizeComparison = null
        val pin = pinVariant
        resizeVariants = null
        pinVariant = null
        pin?.invoke()
        improvingFound = null
        betterFirst = null
        betterTrial?.cancel()
        betterTrial = null
        rising = null
        val work = improving ?: return
        improving = null
        work.cancel()
    }

    private fun endMove() {
        val old = moved ?: return
        moved = null
        if (race?.playing != true) {
            old.from.discardReadsUnlessKeptBy(playingSource)
            old.from.torrent?.let(::closeTorrent)
        }
    }

    /** The language she hears: the track's own, else what the source says it has. */
    private fun heard(source: Source): String? {
        // Until Media3 confirms the original, neither its temporary selection nor the file tag is audible.
        if (media?.checkingOriginal != null) return null
        return shownMedia?.currentTracks?.available(C.TRACK_TYPE_AUDIO)
            ?.firstOrNull { it.group.isTrackSelected(it.index) }?.language?.takeIf { it.isNotBlank() && it != "und" }
            ?: source.audioTag ?: language.preferred?.takeIf(source::speaks)
    }

    /** The files that would give [source] a better picture now; none when the play is to stay as it is. */
    private fun betterThan(source: Source): List<JSONObject> {
        if (pictureStays || exact != null || chosenFile != null || replacing || source.manual || source.local || replay != null || !onWifi() ||
            rises.rests(playTime.ms)) return emptyList()
        val height = playingResolution(source.data, source.next) ?: return emptyList()
        val audio = heard(source) ?: return emptyList()
        val highest = upgradeCeiling(playbackContext().getString("device"), ceiling, activeResolution())
        val length = titleView?.player?.duration ?: 0
        val best = media?.arrivals?.best ?: 0
        val (turns, large) = carried(betterSources(source.data, source.next, height, highest, audio,
            failedFiles + setAside + blockedFiles + refused + deferredUpgrades + store.setAside.of(playedTitle(titleId), audio),
            capabilities.optJSONArray("video"), torrents = torrentEngine != null), length, best)
        // Said once there is enough ahead to change, when the measure is a whole one.
        if (plentyAhead() && tooLarge.addAll(large.map { it.getString("fileId") })) trace.note("better", "too_large", "route" to "debrid")
        return turns
    }

    /** Let Media3 adapt only the video of the current period. It schedules the
     * next samples on the same timeline, with the existing audio and cue streams.
     * Output changes can arrive long after the early file upgrade window. */
    private fun followVariants() {
        if (exact != null || replacing || picking != null) return
        val player = shownMedia as? androidx.media3.exoplayer.ExoPlayer ?: return
        if (!player.playWhenReady || player.playbackState != Player.STATE_READY || player.playerError != null ||
            player.currentPosition !in 1 until player.duration || player.currentTimeline.periodCount != 1) return
        val tracks = player.currentTracks
        val audio = tracks.available(C.TRACK_TYPE_AUDIO).singleOrNull { it.group.isTrackSelected(it.index) }
        if (audio == null || audio.format.audioRole != null || !namesLanguage(audio.language) ||
            originals().none { language(it) == language(audio.language) }) {
            pinVariant?.invoke()
            return
        }
        val group = tracks.groups.singleOrNull { it.type == C.TRACK_TYPE_VIDEO && it.isSelected } ?: return
        val settings = player.trackSelectionParameters
        if (!group.isAdaptiveSupported) return
        val highest = upgradeCeiling(playbackContext().getString("device"), ceiling, activeResolution())
        resizeVariants?.let { return it(highest) }
        if (settings.overrides.keys.any { it.type == C.TRACK_TYPE_VIDEO }) return
        val current = player.videoFormat ?: return
        val index = group.mediaTrackGroup.indexOf(current)
        if (index < 0 || !group.isTrackSelected(index) || current.height <= 0 || current.width <= 0) return
        val compatible = (0 until group.length).filter { i ->
            val format = group.getTrackFormat(i)
            i == index || (group.isTrackSupported(i) && format.sampleMimeType == current.sampleMimeType &&
                format.codecs == current.codecs && format.colorInfo == current.colorInfo &&
                format.width > 0 && format.height > 0 && format.bitrate > 0)
        }
        val lowest = compatible.minOf { i ->
            val format = group.getTrackFormat(i)
            pictureQuality(format.width, format.height)
        }
        val recovery = VariantRecovery()
        fun allowed(output: Int) = recovery.limit(output, lowest, player.currentPosition,
            player.totalBufferedDuration, player.duration - player.currentPosition)
        fun selection(limit: Int): TrackSelectionOverride {
            // A small output may be below every rendition. Use the lowest
            // compatible one without relaxing the profile ceiling.
            val target = minOf(ceiling, maxOf(lowest, limit))
            val eligible = compatible.filter { i ->
                val format = group.getTrackFormat(i)
                pictureQuality(format.width, format.height) <= target
            }
            // If nothing fits, keep the picture already playing.
            val indices = eligible.ifEmpty {
                val playing = player.videoFormat?.let { group.mediaTrackGroup.indexOf(it) }
                listOf(playing?.takeIf { it in compatible } ?: index)
            }
            return TrackSelectionOverride(group.mediaTrackGroup, indices)
        }
        // Even a single fitting track needs an override. Otherwise Media3
        // remains free to select an incompatible or oversized sibling.
        val initial = allowed(highest)
        var previousLimit: Int? = initial
        var adaptive = selection(initial)
        resizeVariants = { output ->
            val limit = allowed(output)
            val now = player.trackSelectionParameters
            if (limit != previousLimit && player === shownMedia && now.overrides[group.mediaTrackGroup] == adaptive) {
                previousLimit = limit
                val next = selection(limit)
                if (next != adaptive) {
                    adaptive = next
                    player.trackSelectionParameters = now.buildUpon().addOverride(next).build()
                }
            }
        }
        pinVariant = {
            if (player === shownMedia) {
                val now = player.trackSelectionParameters
                if (now.overrides[group.mediaTrackGroup] == adaptive) {
                    // Clearing the override would reopen every rendition to Media3.
                    val playing = player.videoFormat?.let { group.mediaTrackGroup.indexOf(it) }
                    val safe = playing?.takeIf { it in adaptive.trackIndices } ?: adaptive.trackIndices.first()
                    // A pause or seek keeps this override ours. Recheck even if the output stays the same.
                    recovery.interrupt()
                    previousLimit = null
                    if (adaptive.trackIndices != listOf(safe)) {
                        adaptive = TrackSelectionOverride(group.mediaTrackGroup, safe)
                        player.trackSelectionParameters = now.buildUpon().addOverride(adaptive).build()
                    }
                }
            }
        }
        player.trackSelectionParameters = settings.buildUpon().setOverrideForType(adaptive).build()
    }

    private fun plentyAhead() = (titleView?.player?.totalBufferedDuration ?: 0) >= UPGRADE_AHEAD_MS
    private var checkingUpgrade: Any? = null

    /**
     * Each second of video, once enough of it waits ahead: a better source ready beside this one takes over;
     * with none on its way in the race, they are looked for, as the language is (#2704). Nothing she asked for since [request] waits.
     */
    private fun improve(request: Int) {
        val source = prepared ?: return
        if (picking?.slow?.restore != null || recoveringReserve) return
        if (resizeVariants != null || shownMedia?.currentTracks?.groups?.any {
                it.type == C.TRACK_TYPE_VIDEO && it.isSelected && it.isAdaptiveSupported
            } == true) {
            if (request == resolution) followVariants()
            return
        }
        val better = if (request == resolution) betterThan(source) else emptyList()
        if (better.isEmpty()) return stopImproving()
        val player = titleView?.player ?: return stopImproving()
        if (!plentyAhead() || heldBy(player) < OTHER_READY_MS * player.playbackParameters.speed || !player.playWhenReady || player.playbackState == Player.STATE_BUFFERING ||
            picking != null || backupSearch != null || toTv?.going == true) return stopImproving()
        if (improving == null && betterFirst == null && (waitsForNetwork() || decoderTaken(better.first().optInt("resolution")))) return
        improvingFound?.let { waiting ->
            val work = improving
            if (work == null || work.cancelled) improvingFound = null
            else return checkUpgradeThroughput(source, waiting, request, work)
        }
        if (improving != null || betterFirst != null) return
        val files = better.map { it.getString("fileId") }
        val beside = race?.beside().orEmpty().filter { it.first.getString("fileId") in files }
        val ready = beside.filter { it.second != null }.minByOrNull { files.indexOf(it.first.getString("fileId")) }?.second
        if (ready != null) return checkUpgradeThroughput(source, ready, request, work = null)
        if (beside.isNotEmpty()) return
        val work = RaceCancel()
        improving = work
        raceBeside(titleId, better, work, first = true, optional = true, begins = { rising = it.getString("fileId") }) { found ->
            if (work.cancelled) return@raceBeside
            if (found == null) {
                refused += files
                improving = null
                return@raceBeside
            }
            improvingFound = found
            checkUpgradeThroughput(source, found, request, work)
        }
    }

    /** A 4K P2P torrent must sustain [UPGRADE_TORRENT_THROUGHPUT] before taking over (#4051). */
    private fun checkUpgradeThroughput(
        from: Source, found: Pair<JSONObject, VideoCache.Phone?>, request: Int, work: RaceCancel?,
    ) {
        val hash = found.first.optJSONObject("torrent")?.optString("infoHash")?.takeIf { it.isNotBlank() }
        if (hash == null) {
            improvingFound = null
            moveTo(from, found, request)
            return
        }
        val engine = torrentEngine ?: return
        if (checkingUpgrade != null) return
        // A torrent borrowed from the rescue race outlives this check, even across a pause or seek.
        val check = Any()
        checkingUpgrade = check
        torrentWorker.execute {
            val fast = torrentUpgradeReady(engine.observe(hash))
            main.post {
                val current = checkingUpgrade === check
                if (current) checkingUpgrade = null
                if (!current || ended || work?.cancelled == true) {
                    if (work != null) closeTorrents(found)
                    return@post
                }
                if (fast) {
                    improvingFound = null
                    if (!moveTo(from, found, request) && work != null) closeTorrents(found)
                }
            }
        }
    }

    /** [found] takes over from [from], when it still may. */
    private fun moveTo(from: Source, found: Pair<JSONObject, VideoCache.Phone?>, request: Int): Boolean {
        val file = found.first.optString("fileId")
        val source = runCatching { parseSource(found.first).copy(video = found.second) }.getOrNull()
        if (source == null) refused += file
        val still = request == resolution && prepared === from && plentyAhead() && betterThan(from).any { it.getString("fileId") == file }
        if (source == null || !still) {
            stopImproving()
            return false
        }
        tryBetter(from, source, request)
        return true
    }

    /** Tests can deliver a prepared candidate without starting a decoder. */
    internal open fun betterTrial(done: (Result<FileTrial.Ready>) -> Unit, start: () -> Trial): Trial? = start()

    private fun filmPlace() =
        controls.prepared?.media3?.let { FilmPlace(it.currentPosition.coerceAtLeast(0), it.isPlaying, it.playbackParameters.speed) }

    private var trackRevision = 0L

    /** The same two decoders and the same selected tracks must still own both surfaces at commit. */
    private fun compareFiles(from: Source, source: Source, shown: FileBeside.Shown, stop: RaceCancel) {
        val film = shownMedia ?: return
        val next = shown.player
        val playback = media ?: return
        val at = next.currentPosition
        val revision = generation
        fun snapshot(): PreviewPair? {
            if (ended || paused || replacing || prepared !== from || film !== shownMedia || next !== shown.view.player ||
                !film.isPlaying || next.playWhenReady || next.currentPosition != at || playback.volume.undecoded ||
                playback.checkingOriginal != null || playback.subtitleDelayMs != 0L ||
                playback.delayFor(source.data.optString("fileId"), source.subtitleFile?.delayMs) != 0L ||
                next.duration != film.duration || !onWifi() || toTv?.going == true) return null
            val current = film.previewTracks(from.video?.previewKey, playback.file, originals(), at) ?: return null
            val other = next.previewTracks(source.video?.previewKey, shown.backstage?.file, originals(), at) ?: return null
            if (current.captions == null && playback.subtitleChoice !in listOf(null, NO_CAPTIONS)) return null
            return PreviewPair(current, other, PreviewPlace(at, trackRevision, current.original,
                playbackContext().getString("network"), 0))
        }
        val pair = snapshot() ?: return
        val until = SystemClock.elapsedRealtime() + (at - film.currentPosition).coerceIn(0L, SLOW_WINDOW_MS)
        torrentWorker.execute {
            if (stop.cancelled) return@execute
            val result = runCatching {
                DecodedWindow(stop, until).compare(pair) { error -> main.post { trace.note("preview", error.kind()) } }
            }
            main.post {
                result.exceptionOrNull()?.let { trace.note("preview", it.kind()) }
                if (stop.cancelled || generation != revision) return@post
                val change = result.getOrNull() ?: return@post
                shown.proof = proof@{
                    val now = snapshot()?.takeIf { it == pair } ?: return@proof "stale"
                    val limit = activeResolution()?.let { minOf(it, ceiling) } ?: return@proof "output"
                    val output = Presentation(shown.view.isAttachedToWindow, shown.backstage?.ready == true,
                        SecondPicture.shortOfMemory(this), waitsForNetwork(), next.totalBufferedDuration,
                        playingResolution(from.data, from.next), playingResolution(source.data, source.next))
                    change.present(now, limit, output, film.currentPosition, next.currentPosition)
                }
            }
        }
    }

    /** A metadata-only or one-decoder trial may rescue a stopped film, never interrupt a moving one. */
    internal open fun renderedChange(ready: FileTrial.Ready): String {
        val shown = ready.player?.takeIf { it.memory == null } ?: return ONE_DECODER
        val check = shown.proof ?: return "unknown"
        shown.proof = null
        return check()
    }

    /** The live picture can change while the file waits. A memory trial has no decoder
     * of its own, so only the tracks it read belong to the replacement. */
    private sealed class HandoffRefusal(val reason: String) {
        class Voice(val missing: Boolean) : HandoffRefusal("media_wrong_language")
        /** [provable]: a later window may still prove the scene. */
        class Alignment(reason: String, val provable: Boolean = true) : HandoffRefusal(reason)
        object Position : HandoffRefusal("media_too_far")
        object Length : HandoffRefusal("wrong_length")
        object Buffering : HandoffRefusal("media_stalled")
        class Decoder(error: PlaybackException) : HandoffRefusal(mediaCode(error))
        class Trial(reason: String, val retry: Boolean) : HandoffRefusal(reason)
    }

    /** What [renderedChange] says with no second decoder. Only on a device that has none does no later window prove more. */
    private val ONE_DECODER = "one_decoder"

    private fun transientWindow(reason: String) = reason in listOf("unknown", "stale", "renderer", "network", "output",
        "media_too_far", "media_stalled")

    /** The film stopped, and not only for an instant: there is no moving picture to interrupt. */
    private fun filmStopped(): Boolean {
        val player = controls.prepared?.media3 ?: return false
        return player.playWhenReady && player.playbackState == Player.STATE_BUFFERING &&
            stallWatch.stood(SystemClock.elapsedRealtime(), player.currentPosition) >= StallWatch.STOPPED_MS
    }

    /** The scene decides only while the film moves, and what came of it says nothing of the file itself. With [rescues], a film
     * that stopped needs the voice, the length and the place. */
    private fun Result<FileTrial.Ready>.refusal(source: Source, length: Long?, voice: String?, rescues: Boolean = false): HandoffRefusal? {
        val ready = getOrElse { error ->
            val reason = when (error) {
                is SlowTrial.TooSlow -> "slow"
                is SlowTrial.WrongLength -> return HandoffRefusal.Length
                is FileBeside.TooFar -> return HandoffRefusal.Position
                is PlaybackException -> mediaCode(error)
                else -> "media_stalled"
            }
            return HandoffRefusal.Trial(reason, error !is FileTrial.Stuck && readsDirectly(error))
        }
        val preview = ready.player?.takeIf { it.memory == null }?.player
        if (preview != null) {
            preview.playerError?.let { return HandoffRefusal.Decoder(it) }
            if (preview.playbackState != Player.STATE_READY) return HandoffRefusal.Buffering
            if (isOther(source, preview.duration, length)) return HandoffRefusal.Length
        }
        val tracks = preview?.currentTracks ?: ready.tracks
        val plays = if (preview == null) media?.voiceBeside(tracks, source.said) else null
        if (!tracks.mayReplace(voice, originals(), selected = preview != null, plays)) {
            // The voice may be present but not selected.
            val missing = voice != null && tracks.lackAudio(listOf(voice)) && ready.tracks.lackAudio(listOf(voice))
            return HandoffRefusal.Voice(missing)
        }
        val scene = filmPlace()?.at ?: media?.positionMs ?: return HandoffRefusal.Position
        val position = preview?.currentPosition ?: ready.at
        if (position != null && position !in (scene - 500L)..(scene + 100L)) return HandoffRefusal.Position
        if (controls.prepared == null || rescues && filmStopped()) return null
        if (tracks.available(C.TRACK_TYPE_AUDIO).none { namesLanguage(it.language) })
            return HandoffRefusal.Alignment("audio")
        if (voice != null && originals().isNotEmpty() && originals().none { language(it) == language(voice) })
            return HandoffRefusal.Alignment("audio")
        return when (val scene = renderedChange(ready)) {
            "aligned" -> null
            ONE_DECODER -> HandoffRefusal.Alignment("unknown", hasSecondDecoder(playingResolution(source.data, source.next)))
            else -> HandoffRefusal.Alignment(scene)
        }
    }

    /** [source] takes the place of [from] once it keeps up, and the film goes on until then (#5442). */
    private fun tryBetter(from: Source, source: Source, request: Int) {
        val file = source.data.optString("fileId")
        rising = file
        val first = FilmFirst(slowWatch.rate)
        val length = titleView?.player?.duration?.takeIf { it > 0 }
        val timed = SlowTrial(first, { isOther(source, it, length) }) { media?.speed ?: 1f }
        timed.compare = { shown, stop -> compareFiles(from, source, shown, stop) }
        betterFirst = first
        fun opened(opened: Result<FileTrial.Ready>) {
            if (ended || replacing || betterFirst !== first || !comparisonAllowed()) return leave(opened)
            val tried = betterTrial
            betterTrial = null
            val error = opened.exceptionOrNull()
            if (error is FileBeside.NoRoom && tried is FileInMemory) {
                trace.note("better", "no_room", "origin" to (error.cause as? PlaybackException)?.let(::mediaCode))
                betterTrial = afterNoRoom(tried, error, source, ::filmPlace, PICK_FILE_LIMIT_MS, timed, ::opened)
                return
            }
            val voice = heard(from)
            val ready = opened.getOrNull()
            val refusal = opened.refusal(source, length, voice)
            if (ready != null && refusal == null) {
                val still = request == resolution && prepared === from && controls.prepared != null && toTv?.going != true &&
                    betterThan(from).any { it.getString("fileId") == file }
                if (still) return takeBetter(from, source, ready)
                leave(opened)
                return stopImproving()
            }
            leave(opened)
            val missing = refusal is HandoffRefusal.Voice && refusal.missing
            if (missing) store.setAside.add(file, listOfNotNull(voice))
            else if (refusal is HandoffRefusal.Trial && refusal.retry)
                source.plain()?.let { return tryBetter(from, it, request) }
            trace.note("better", checkNotNull(refusal).reason, "route" to source.route)
            if (error is SlowTrial.TooSlow || transientWindow(refusal.reason)) {
                failedRise(file, refusal)
                deferredUpgrades += file
                slowWatch.delayedReturn()
            } else refused += file
            stopImproving()
            race?.drop { it.getString("fileId") == file }
            source.torrent?.let(::closeTorrent)
        }
        val trial = betterTrial(::opened) {
            beside(source, ::filmPlace, PICK_FILE_LIMIT_MS, PICK_FILE_LIMIT_MS, timed, ::opened)
                ?: alone(source, ::filmPlace, PICK_FILE_LIMIT_MS, timed, ::opened)
        }
        if (betterFirst === first) betterTrial = trial
    }

    /** The better file is ready: its picture comes in a moment, with no loading screen over the film. */
    private fun takeBetter(from: Source, source: Source, ready: FileTrial.Ready) {
        comparisons.reset()
        resizeComparison = null
        betterFirst = null
        improving = null
        pictureStays = true
        rises.rose(source.data.optString("fileId"))
        rising = null
        cameFrom = from
        adaptiveChange = true
        val playing = PickedFile(playingResolution(from.data, from.next))
        dropPick()
        picking = Picking(PlayerPick(PickKind.QUALITY, playing, playing), choice(), null, onPhone = false, better = true).also { it.taking = true }
        besideReady = ready.player
        changingPicture = true
        savePosition()
        remember()
        stalls = 0
        chose()
        ready.at?.let { at -> media?.run { restore(at.toInt(), playWhenReady) } }
        fileStart.because("better_picture")
        load(titleId, source, from)
    }

    /** The better source shows its picture: the one it took over from waits beside it during the trial window. */
    private fun improved(source: Source) {
        val from = cameFrom ?: return
        cameFrom = null
        val file = source.data.optString("fileId")
        val waits = race?.swap { it.getString("fileId") == file } == true
        moved = Move(from, file, android.os.SystemClock.elapsedRealtime())
        if (waits) return
        race?.cancel()
        race = null
        releaseTorrents(keep = source.torrent)
    }

    /** The better source did not start: [from] plays again where it was, with nothing said. */
    private fun giveBack(source: Source, from: Source, why: String) {
        fileStart.because(why)
        cameFrom = null
        // The film comes back as it left: in a moment, with nothing over it.
        picking?.takeIf { it.better }?.let {
            it.taking = false
            it.back = { dropPick() }
        }
        chosenSource = false
        stopSource()
        race?.drop { it.getString("fileId") == source.data.optString("fileId") }
        source.torrent?.let(::closeTorrent)
        load(titleId, from, null)
    }

    private fun closeTorrents(found: Pair<JSONObject, VideoCache.Phone?>) {
        Source(found.first, "", 0, emptyList()).torrent?.let(::closeTorrent)
    }

    /** [source] begins: the title's first, or one the play went on from by itself unless it is [hers]. */
    private fun countSource(source: Source, hers: Boolean) {
        val now = android.os.SystemClock.elapsedRealtime()
        val file = source.data.optString("fileId")
        if (startedAt == 0L) startedAt = now
        else if (file != startedFile && !hers && !source.manual && !source.local) stages.switched(now - startedAt)
        startedFile = file
    }

    /** The better source stops in its first minute: the network does not carry it, and the one before comes back. */
    private fun moveBack(source: Source, now: Long, stopped: Boolean): Boolean {
        val move = moved ?: return false
        if (move.file != source.data.optString("fileId") || now - move.at > UPGRADE_TRIAL_MS) endMove()
        else if (stopped || stops.lately() >= UPGRADE_STOPPED_MS) {
            moved = null
            remember()
            rememberFailure(source.data, "media_stalled")
            val from = move.from.data.optString("fileId")
            race?.swap { it.getString("fileId") == from }
            leftByItself(played = true)
            giveBack(source, move.from, "network_slow")
            return true
        }
        return false
    }

    /** The language no file opened in, until the play says which one took its place (#2703). */
    private var missedLanguage: String? = null
    /** Files in the wanted language that did not open, for the count the loading screen shows. */
    private var languageTried = 0
    private var stalls = 0
    private var stallWatch = StallWatch()
    private var openingPosition = 0
    private var playingSource: Source? = null
        set(value) {
            field = value
            value?.video?.opening?.let { filmBytes = it }
        }
    /** The first bytes of the last film shown, which may be on their way still as she leaves (#6017). */
    private var filmBytes: OpeningBytes? = null

    private var recovering = false
        set(value) {
            field = value
            if (!value) stallVoices = emptyList()
        }

    /** The search is hers now: she picked a voice. Those of the stall wait, and it goes on with them if hers is not found (#6164). */
    private fun restRecovery() {
        val voices = stallVoices
        recovering = false
        stallVoices = voices
    }

    /** The voices that the search after a stall may end in, in their turn, with no quality remembered. They are set as it
     * starts and count until a picture comes: a file refused or broken on the way does not lose them. After them the film
     * comes back; with none to come back, there are none, and any language may play (#2703). */
    private var stallVoices = emptyList<String>()
    /** The voices a play may still go on in, in their turn, and the one that was heard when its loss is told. */
    private class KeptVoices(val language: PlaybackLanguage, val left: List<String>, val lost: String?)
    /** Where the search after a file that stopped is, until a picture comes. */
    private var keptVoices: KeptVoices? = null
    /** The same while they still count: she picked neither a voice nor a quality since. */
    private val voicesKept get() = keptVoices?.takeIf { it.language === language && exact?.fixed == false }

    /** The voices that may take over from [playing] when it stops, in their turn, with a quality remembered from another
     * play. Every way of going on asks here. For a profile that asks for the original, the originals and then what it heard;
     * for any other, what was heard and then the originals. Never one she left. The web's `voicesAfter` is the same. */
    private fun voicesAfter(playing: Source): KeptVoices? {
        // A pick under way has rules of its own. These wait for it to find nothing.
        if ((picking?.before ?: choice()).exact?.fixed != false) return null
        val before = beforePick?.takeIf { picksVoice }
        val language = before?.language ?: language
        val heard = heard(playing)
        // A track she turned to is the voice she asks for.
        val turned = if (before != null) before.track else turnedVoice()
        val asksOriginal = language.originalOnly || language.asked == ORIGINAL && turned == null
        val known = originals().ifEmpty { playing.data.optJSONArray("originalAudio").strings() }
        val hers = (known + listOfNotNull(heard)).filter(language::acceptsVoice)
        val turns = (if (asksOriginal) hers else listOfNotNull(heard) + hers).distinctBy(::language)
            .filter { code -> language.avoided?.let { language(it) == language(code) } != true }
        return turns.takeIf { it.isNotEmpty() }?.let { KeptVoices(language, it, heard.takeUnless { asksOriginal }) }
    }

    /** The voice of the track she turned to, up to now. */
    private fun turnedVoice(): String? {
        shownMedia?.let { media?.rememberChoices(it) }
        return media?.trackVoice
    }

    /** [source] stopped. One that showed no picture leaves the turns of the one before it. */
    private fun keepVoices(source: Source) {
        if (prepared === source || voicesKept == null && !(picksVoice && keptVoices != null)) keptVoices = voicesAfter(source)
    }

    /**
     * An episode keeps the voice it had. A film looks for the one she picked, for the original and for the
     * profile's: the one that played may be a dub of the last resort.
     */
    private fun voicesOfStall(): List<String> {
        // One she is picking has its own search. These are for when it finds nothing.
        val before = beforePick?.takeIf { picksVoice }
        val language = before?.language ?: language
        val turned = if (before != null) before.track else turnedVoice()
        if (episode != null) return listOfNotNull(
            if (before != null) before.exact?.marked ?: turned ?: prepared?.let(::heard) ?: language.preferred else episodeVoice())
        val original = originals().firstOrNull() ?: return emptyList()
        return listOfNotNull(language.picked ?: turned, original, language.preferred).distinctBy(::language)
    }

    /** The voices that the search under way may still end in. */
    private val voicesLeft get() = voicesKept?.left ?: stallVoices.takeUnless { picksVoice }.orEmpty()

    /** A voice she picked is looked for, in place of those of the search. */
    private val picksVoice get() = picking?.pick?.kind == PickKind.VOICE || beforePick?.inSearch == true

    /** It took the place of a search after a file that stopped, which goes on if it finds nothing. */
    private val searchWaits get() = picksVoice && (keptVoices != null || stallVoices.isNotEmpty()) &&
        (controls.prepared != null || behind != null || only != null)

    private fun endVoiceSearch() {
        keptVoices = null
        stallVoices = emptyList()
        beforePick?.inSearch = false
    }

    /** The first of these voices that a listed file still has. */
    private fun List<String>.listed(playing: Source) =
        firstOrNull { code -> othersThan(playing, code).any { !it.optBoolean("assumedAudio") } }

    /** No file opened in the voice looked for: the next one that may take over has its turn. False when there is none. */
    private fun nextVoice(): Boolean {
        if (voicesLeft.size < 2) return false
        voicesKept?.let { keptVoices = KeptVoices(it.language, it.left.drop(1), it.lost) } ?: run { stallVoices = stallVoices.drop(1) }
        forgetVoices()
        remaining = Int.MAX_VALUE
        return true
    }
    /** The original voice a file must have to take the film's place: an episode's own rules ([keepsQuality]) say
     * the rest, and only a stall asks for one here. */
    private val originalVoice: String? get() {
        voicesKept?.let { return it.left.first() }
        // A voice she picks takes its place.
        if (only == null && !picksVoice) stallVoices.firstOrNull()?.let { return it }
        return if (episode == null && (pinnedHeight != null || automaticRetry || picking?.pick?.kind == PickKind.QUALITY)) originals().firstOrNull() else null
    }

    private fun cancelOpening() {
        opening?.cancel()
        requests.cancelResolution()
    }

    /** Every step of the search takes the buttons away (#4064): what she may do while it goes on comes back with it. */
    private fun waitActions() = if (recovering) recoveryActions() else cancelAction()

    private fun recoveryActions() {
        if (!recovering) return
        loadingChoice = Pair({
            // The film keeps its place under the list, and what she asks for goes first.
            if (only != null && controls.prepared != null && choices.size > 1) {
                recoveryActions()
                return@Pair openSources()
            }
            ++resolution
            cancelOpening()
            fileStart.leave(LeftFile.CLOSED)
            stages.left()
            slowStart.left()
            recovering = false
            // Nothing looks for the file she picked any more: she may ask for the same again.
            undoVoice()
            picking?.let { settleQuality(it, PickStage.CANCELLED) }
            dropPick()
            remember()
            only?.let {
                rememberFailure(it.source.data, it.reason.first)
                leaveBehind(it.source)
            }
            fileStart.because("closed")
            stopSource()
            loading.done()
            chooseSource()
        }, {
            ++resolution
            recovering = false
            finish()
        })
        loading.offer(if (choices.size > 1) "Escolher fonte" else "Tentar novamente", "Cancelar")
        holdLoadingFocus()
    }

    /** Every half second of a play from the device: the engine starts by itself when no frame starts it. */
    private fun followReplay(self: Replay) {
        self.ticks++
        val waited = self.address?.waited ?: true
        if (waited || self.ticks > 4) self.open()
        if (!waited || controls.prepared != null) self.waits = 0
        else if (++self.waits > if (self.address == null) LINK_WAITS else REPLAY_WAITS) {
            fileStart.stalled()
            leaveReplay(titleId, dead = false)
        }
    }

    /** Looks whether the file in play shows a picture, and leaves it if it does not ([PictureWatch]). */
    private var lookForPicture: (Long) -> Unit = {}

    private fun missingPicture(watch: PictureWatch, player: Player, promised: Boolean, now: Long): PlaybackException? {
        // Out of sight there is no surface to show it on.
        if (ended || replacing || paused || titleView?.player !== player) return null
        if (!promised && !player.currentTracks.containsType(C.TRACK_TYPE_VIDEO)) return null
        return watch.missing(now, playing = player.isPlaying, held = player.playWhenReady &&
            player.playbackState == Player.STATE_BUFFERING && player.totalBufferedDuration >= PictureWatch.AHEAD_MS)
    }

    /** The frames [player] put on the screen, while it plays a film that should have more than a few a second. */
    private fun drawnBy(player: androidx.media3.exoplayer.ExoPlayer): Int? {
        if (ended || replacing || paused || titleView?.player !== player || !player.isPlaying) return null
        val own = player.videoFormat?.frameRate ?: return null
        if (own > 0 && own < PictureWatch.FEWEST_A_SECOND * 2) return null
        return player.videoDecoderCounters?.apply { ensureUpdated() }?.renderedOutputBufferCount
    }

    private fun checkStall() {
        only?.let { if (followPlace(it, SystemClock.elapsedRealtime())) return }
        val source = playingSource ?: return
        val player = titleView?.player ?: return
        val now = android.os.SystemClock.elapsedRealtime()
        // A manual change still needs its timeout while paused (#3916). An automatic episode waits for resume.
        val wanted = player.wantsPlay(media) || (controls.prepared == null && race?.opening != true)
        val waiting = !replacing && wanted && player.playbackState == Player.STATE_BUFFERING
        if (waiting) seeArriving(source, now)
        // Media3 can be ready without advancing. Observe motion before deciding the tap deadline.
        val readyOpening = race?.observePlayer(player, media, replacing, controls.prepared, openingPosition) == true
        val opening = waiting || readyOpening
        // A slow file's search alone asks for the others and closes them: once it is over, the race may.
        val searching = picking?.slow != null
        var ready = race?.ready == true
        // A ready dub must neither shorten the wait nor win the handoff.
        if ((opening || stops.trouble()) && (controls.prepared != null || (episode != null || race?.opening == true) && language.originalOnly) && ready) {
            val kept = voicesAfter(source)
            (if (kept != null) kept.left.listed(source) ?: kept.left.first()
                else if (episode != null) episodeVoice() else originals().firstOrNull())?.let { original ->
                val going = race ?: return@let
                val dubs = going.beside().filter { (_, prepared) ->
                    val replacement = runCatching { parseSource(prepared?.first ?: return@filter false) }
                        .onFailure { android.util.Log.w("Finder", "invalid replacement: ${it.kind()}") }.getOrNull()
                    replacement?.promises(original) != true && replacement?.data?.let { silentTurn(it, original) } != VoiceTurn.NOW
                }.map { it.first.optString("fileId") }
                if (!searching) going.drop { it.optString("fileId") in dubs }
                ready = going.beside().any { (file, prepared) -> prepared != null && file.optString("fileId") !in dubs }
            }
        }
        val others = ready || cameFrom != null || backup != null
        media?.arrivals?.let {
            it.look(now)
            fileStart.look(it.total)
        }
        // Before a slow file gives way: it is the one that teaches what the network brings (#5448).
        measureNetwork(source, player, now)
        if (takeRescue(source)) return
        followSlow(source, player, now, waiting)
        // With no other ready a link waits as before: only a torrent's engine buys it time.
        val arrived = if (others) maxOf(arrivedAt, media?.arrivals?.at ?: 0) else arrivedAt
        val carries = source.torrent != null && torrentPace.carries
        val stood = stallWatch.still(now)
        val stuck = stallWatch.stalled(now, player.currentPosition, player.bufferedPosition, waiting, others, arrived, carries)
        // Read after this look at the player. Bytes that come before it counts any film are data too.
        val silent = minOf(stallWatch.still(now), now - (media?.arrivals?.at ?: 0))
        val openingReady = opening && race?.mayReplaceOpening(silent) == true
        val spared = !stuck && !openingReady && stallWatch.spares(now, arrived, others)
        if (stuck) whole.failed()
        if (controls.prepared != null && cameFrom == null) {
            val before = stops.ms
            if (!player.playWhenReady || paused || replacing) resetStops()
            else stops.look(now, player.currentPosition, waiting)
            stages.stopped(stops.ms - before)
            // It does not carry even this one: nothing heavier is tried.
            if (stops.ms > 0) pictureStays = true
            if (!spared && moveBack(source, now, stuck)) return
        }
        val repeated = !spared && controls.prepared != null && cameFrom == null && stopMoves < Stops.MOVES && stops.trouble()
        if (repeated && race?.playing != true) seekBackup(source)
        val stutters = !stuck && repeated && (ready || backup != null) &&
            stops.lately() >= if (carries) StallWatch.CARRIED_MS else Stops.TOO_MUCH_MS
        if (stutters) {
            stopMoves++
            whole.failed()
        }
        val stopped = stuck || stutters || openingReady
        if (!stopped) {
            // A search may have begun in this very look.
            if (picking?.slow == null && (repeated || waiting && silent >= StallWatch.TROUBLE_MS || (race?.frozen ?: 0) >= StallWatch.TROUBLE_MS)) race?.takeIf { it.playing }?.let {
                stopImproving()
                raceRequest = resolution
                it.hurry()
            }
            return
        }
        remember()
        cameFrom?.let { from ->
            fileStart.stalled("media_stalled")
            outcomes.failed("media_stalled" to null)
            rememberFailure(source.data, "media_stalled")
            return giveBack(source, from, "media_stalled")
        }
        val hadPicture = controls.prepared != null
        if (picking?.taking == true) {
            lastMedia = "media_stalled" to null
            return openingFailed()
        }
        recovering = true
        keepVoices(source)
        if (stallVoices.isEmpty() && (hadPicture || only != null || behind != null)) stallVoices = voicesOfStall()
        active = source.next
        lastMedia = "media_stalled" to null
        // One she chose gives way as well, to any other file of the list (#3607).
        val goesOn = !source.manual && voicesLeft.listed(source) != null
        val last = if (source.manual) othersThan(source, null).isEmpty()
            else !goesOn && remaining <= 0 && deviceTried > 0 && requestedAudio == null && race?.playing != true
        trace.media(stalled = true, cause = if (stallWatch.afterJump) "after_jump" else "no_jump")
        if ((controls.prepared != null || only != null) && replay == null && !ready && backup == null && picking == null && !mayGoOn(source)) {
            tell(PlaybackRecovery.SAME_PLACE)
            return keepPlace(source, broke = false, stood = stood)
        }
        // When no backup source is ready yet, retry the active source in place once without closing
        // its torrent or emitting a failure report; unrecovered or repeated stalls report below (#4051).
        if (replay == null && !ready && backup == null && stalls == 0) {
            stalls++
            loading.connect("Sem progresso. Tentando a mesma fonte novamente.")
            recoveryActions()
            tell("Sem progresso. Tentando a mesma fonte novamente.")
            reopen(player)
            return
        }
        tellDelivery(source, "stalled")
        fileStart.stalled("media_stalled")
        stutterWatch?.stalled()
        testLink(source)
        tellFailure("media_stalled")
        // It stopped in what she picked: the ones below are better than no film, and none above comes in.
        if (hadPicture && pinnedHeight != null) fellBelow = true
        else if (hadPicture && isByHand(source)) playingResolution(source.data, source.next)?.let {
            lowered = it
            seeHigher(source.data)
        }
        // Read directly after its relay broke, the film has no picture yet.
        if (hadPicture || only != null) leaveBehind(source)
        if (replay != null) return leaveReplay(titleId, dead = true)
        backup?.let { next ->
            backup = null
            afterSlow = next.data.optString("fileId") to player.duration.takeIf { it > 0 }
            val before = playingResolution(source.data, source.next)
            val height = playingResolution(next.data, next.next)
            if (height != null && before != null && height < before) {
                if (exact?.height == before) restoreHeight = before
                lowered = height
                seeHigher(next.data)
            }
            outcomes.failed(lastMedia)
            rememberFailure(source.data)
            gaveUp(hadPicture)
            fellBack = true
            operation = "replacement"
            trace.note("recovery", "next_file")
            countCandidate(next.data)
            stalls = 0
            load(titleId, next, null)
            return
        }
        val received = player.bufferedPosition > player.currentPosition || (media?.arrivals?.at ?: 0) > 0
        if (goOnWithOthers(source, hadPicture, mayReturn = openingReady && received)) return
        if (losesSlow()) handSlow()
        if (picking != null && stalls > 0) {
            outcomes.failed(lastMedia)
            if (picksVoice) restRecovery() else recovering = false
            return loseFilm(source)
        }
        // The ones left for last are still to be tried (#4865).
        val back = !source.manual && !goesOn && remaining <= 0 && requestedAudio == null && run {
            rememberFailure(source.data)
            takeBack()
        }
        if (last && !back && handed.isEmpty()) {
            savePosition()
            rememberFailure(source.data)
            if (returnsToFilm(null)) return
            fileStart.because(lastMedia.first)
            stopSource()
            fileActions("A reprodução parou de avançar.", "As tentativas automáticas terminaram.")
            return
        }
        outcomes.failed(lastMedia)
        fileStart.because(lastMedia.first)
        stopSource()
        if (goesOn) remaining = Int.MAX_VALUE
        if (remaining > 0 || requestedAudio != null || handed.isNotEmpty()) {
            fellBack = true
            gaveUp(hadPicture)
            rememberFailure(source.data)
            operation = "replacement"
            // Those above the one she chose in the list count too: the search starts from the top.
            val from = if (source.manual || back) 0 else source.next
            // A remembered height still needs the resolver to try the original voice before a dub.
            raceFiles(titleId, source.data, source.next, { resolve(titleId, from) }, recoveryHeight = pinnedHeight)
            recoveryActions()
        } else {
            stages.failed()
            slowStart.failed()
            starts.failed(StartFailure.MEDIA)
            rememberFailure(source.data)
            active = source.next
            loading.message("A reprodução parou de avançar.")
            recoveryActions()
        }
    }

    /** A film whose file stopped or broke with no other allowed, and why it last did (#6036). */
    private class OnlyFile(var source: Source, val length: Int) {
        val place = SamePlace()
        var reason: Pair<String, Int?> = "media_error" to null
        /** What the phones control while it has no picture, by the generation it says. */
        var held: Pair<Int, LivePlayer>? = null
        /** Its file is being opened again, from the start: the search let go of it. */
        var opening = false
        /** The search that found nothing had a question for her: it is asked if the film does not come back. */
        var asks: JSONObject? = null
    }
    private fun onlyFile(source: Source) = OnlyFile(source, controls.prepared?.duration ?: 0)
    /** The film while its file opens again: the phones pause it and jump in it, as she does here (#6050). */
    private val heldFilm: LivePlayer? get() {
        val film = only?.takeIf { controls.prepared == null } ?: return null
        film.held?.takeIf { it.first == generation }?.let { return it.second }
        return LivePlayer(titleId, generation, film.source.next, LiveTracks { emptyList() }, SystemClock::elapsedRealtime,
            { titleView?.player?.wantsPlay(media) ?: (media?.playWhenReady != false) },
            { (titleView?.player?.currentPosition ?: media?.positionMs ?: 0).toInt() },
            { film.length }, { playChange(true) }, { playChange(false) }, ::seekTo).also { film.held = generation to it }
    }
    /** Why the film ended, for the screen that comes after its last offers. */
    private var lostBy: String? = null
    /** The one that is tried at the same place, or that went on after it. */
    private var only: OnlyFile? = null
    /** The film a search took down: it comes back if the search finds nothing. */
    private var behind: OnlyFile? = null
    /** The files that a search was made for already, and the ones listed then, which it did not take: until the film goes on for a while. */
    private val searched = mutableSetOf<String>()
    private val passedBy = mutableSetOf<String>()

    /** Whether another file may take the place of [source], or a search may still find one. Asks after [lastMedia]. */
    private fun mayGoOn(source: Source): Boolean {
        if (race?.playing == true || handed.isNotEmpty()) return true
        val hers = source.manual && source.url != inPicksPlace
        val voices = if (hers) listOf(null) else listOf(originalVoice ?: requestedAudio) + voicesLeft
        if (voices.any { voice -> othersThan(source, voice).any { it.optString("fileId") !in passedBy } }) return true
        return !hers && (remaining > 0 || requestedAudio != null || untried.isNotEmpty()) &&
            source.data.optString("fileId") !in searched
    }

    /** No other file: [source] is tried again where it is. [stood]: for how long the film had stopped by now. */
    private fun keepPlace(source: Source, broke: Boolean, stood: Long = 0) {
        val film = only ?: onlyFile(source).also { only = it }
        film.reason = lastMedia
        film.opening = false
        film.place.stopped(SystemClock.elapsedRealtime(), broke, stood)
        recovering = true
        sayPlace()
    }

    private fun sayPlace() {
        loading.connect(PlaybackRecovery.SAME_PLACE)
        recoveryActions()
    }

    /** [source] gives its place to a search, which goes back to it if it finds nothing. */
    private fun leaveBehind(source: Source) {
        behind = only ?: onlyFile(source)
        // While it is tried, only what its file did counts.
        behind?.run { if (!place.trying) reason = lastMedia }
        only = null
        searched += source.data.optString("fileId")
    }

    /** Every look at the film. True while its file is tried again: nothing else is to be done for it. */
    private fun followPlace(film: OnlyFile, now: Long): Boolean {
        val player = titleView?.player
        // Not [paused]: in the floating window the film goes on after it.
        val held = !(player?.wantsPlay(media) ?: (media?.playWhenReady != false))
        film.place.look(now, held, player?.currentPosition)
        if (film.place.enough) {
            searched.clear()
            passedBy.clear()
        }
        if (!film.place.trying) return false
        if (picking != null) {
            // What she asks for goes first, and the film comes back if it does not open.
            if (controls.prepared != null && picking?.taking == false) {
                remember()
                lastMedia = film.reason
                loseFilm(film.source)
            }
            return true
        }
        if (film.place.over) endPlace(film)
        else if (!film.opening && film.place.due(player?.playbackState == Player.STATE_IDLE)) {
            if (player != null) reopen(player) else openAgain(film)
        }
        return true
    }

    /** The same file again, in the player it has. */
    private fun reopen(player: Player) {
        val at = player.currentPosition
        stallWatch = StallWatch()
        trace.note("recovery", "same_file")
        starts.reopened()
        player.stop()
        player.seekTo(at)
        player.prepare()
    }

    /** The search closed the player and what the engine held for it: the file opens as from a new answer. */
    private fun openAgain(film: OnlyFile) {
        film.opening = true
        trace.note("recovery", "same_file")
        val source = film.source
        val data = asAnswered(source)
        val body = resolverBody(titleId, 0, null, false, emptySet())
        val request = ++resolution
        fun current() = !ended && request == resolution && only === film
        fun open(answer: JSONObject) = prepare(answer, body, ::current, { opened, video ->
            film.opening = false
            film.source = parseSource(opened).copy(video = video, manual = source.manual)
            load(titleId, film.source, null)
            sayPlace()
        })
        val torrent = data.optJSONObject("torrent") ?: return open(data)
        openTorrent(data, torrent, null) { opened ->
            if (!current()) return@openTorrent false
            if (opened is JSONObject) open(opened) else {
                film.opening = false
                trace.note("recovery", "same_file_unopened", "origin" to (opened as Throwable).kind())
            }
            opened is JSONObject
        }
        sayPlace()
    }

    /** The search ended with [response] and nothing to play: the film that still had a file goes back to it. */
    private fun returnsToFilm(response: JSONObject?): Boolean {
        val film = behind ?: return false
        val error = response?.optString("error").orEmpty()
        if (error !in FILE_FAILURES && (error == "forbidden" || (response?.optInt("status") ?: 0) in ENDED_LOGIN || PlaybackRecovery.kind(error) in REFUSALS)) return false
        // With no answer there is no other file either, or each break would ask again.
        for (list in listOf(film.source.data.optJSONArray("sourceDetails"), listing))
            passedBy += SourceDetail.list(list).mapNotNull { it.fileId }
        film.asks = response?.takeIf { it.has("asks") }
        behind = null
        only = film
        keptVoices = null
        fellBack = false
        changed(PlaybackRecovery.SourceChange())
        stopSource()
        recovering = true
        film.place.back(SystemClock.elapsedRealtime())
        openAgain(film)
        return true
    }

    /** The time is over: the play ends by what the film's file did, and not by what a search said. */
    private fun endPlace(film: OnlyFile) {
        only = null
        ++resolution
        lastMedia = film.reason
        val (code, status) = film.reason
        val playing = playingSource
        remember()
        savePosition()
        if (code == "media_stalled") {
            tellDelivery(film.source, "stalled")
            fileStart.stalled(code)
        }
        outcomes.failed(lastMedia)
        fileStart.because(code)
        rememberFailure(film.source.data)
        tellFailure(code, film.source.data, status)
        stopSource()
        (playing ?: film.source).torrent?.let(::closeTorrent)
        lostBy = PlaybackRecovery.lostFilm(code, status)
        // The offers of any play that ends come now: another language (#3940), a recording (#4331).
        if (film.asks == null && !film.source.manual && recordingsLeft().isEmpty() && asksServer(titleId)) return
        sourceFailure(film.asks ?: JSONObject().put("error", "no_source"), 0, null)
        showTransport()
    }

    private var slowWatch = SlowFileWatch()
    /** A file as slow as the film whose place none could take: it is not looked at again in this play. */
    private var slowKept: KeptFile? = null
    private var checkedPreparation = false
    private var checkingPreparation: KeptFile? = null

    /** What the film's file was as another was looked for: [from], with a picture of [height], heard in [voice]; another has to have [wanted] and be as long as the film, of [length]. */
    private class SlowSearch(val from: Source, val height: Int?, val voice: String?, val wanted: String?, val length: Long?,
                             pace: Double, val back: WayBack? = null) {
        val restore = back?.height
        val first = FilmFirst(pace)
        val started = SystemClock.elapsedRealtime()
        val turn = Turn(first)
        var incomplete = false
        /** The file on trial has sent nothing for [SLOW_SILENT_MS]. */
        var mute = false
        /** A copy was ready and nothing proved its scene. [provable]: a later comparison still may. */
        var unproven = false
        var provable = false
        /** A restoration can expire before the link reaches trySlow. */
        var openingRestore: String? = null
        /** The files of the quality that had their turn: on trial, or with no link to open. */
        val tried = mutableSetOf<String>()
        /** Those that did not keep up, in any quality. */
        val behind = mutableSetOf<String>()
        /** The next opening waits for the film's own reading. */
        var rests = false
        /** The quality below that is looked at, as none of its own kept up (#5000). */
        var below: Int? = null
        /** What gets ready for it, by file. The search alone stops them: as it ends, as it leaves their quality, or once one
         * had its trial. The one [entering] in the film's place is no longer its own to stop, unless it does not play. */
        val ways = linkedMapOf<String, OnItsWay>()
        /** How long the film lasts meanwhile (#5304). */
        val time = FilmTime(pace)
        /** How many links of the quality below were asked for before its turn. */
        var askedBelow = 0
        var entering: String? = null
        fun drop(which: (String) -> Boolean = { true }) = ways.filterKeys { it != entering && which(it) }.values.forEach { it.stop.cancel() }
        /** The search ends with a copy on trial that is fit for the stop: it is kept for that. */
        var keep: () -> Unit = {}
        /** The file on trial gives way to another. */
        var giveWay: () -> Unit = {}
        /** The file on trial, by its own reading, and since when its turn runs. */
        var timed: SlowTrial? = null
        var since = 0L
        /** Since when no file is on trial, and how another one is asked for beside those whose links do not come. */
        var waits = 0L
        var widen: (((JSONObject) -> Boolean) -> Boolean)? = null
        /** Those that had one more asked for beside them: another try of theirs comes after the others'. */
        val silent = mutableSetOf<String>()
        fun way(file: String) = ways[file]?.takeUnless { it.stop.cancelled } ?: OnItsWay(length).also { ways[file] = it }
    }

    /** Which [file] has the turn beside a film that reads [first] (#5304): the others open no torrent, and their first bytes
     * wait while the film needs the network. With null there is no film to wait for. */
    private class Turn(private val first: FilmFirst) {
        @Volatile var file: String? = ""
        fun isOf(other: String) = file.let { it == null || it == other }
        fun waits(other: String) = !isOf(other) && first.waits
    }

    /**
     * A file on its way beside a slow film of [length] (#4998). It is of whichever search waits for it: one that takes
     * it over goes on with what was asked already, and it closes with the last one it was [taken] by.
     */
    private class OnItsWay(val length: Long?) {
        val stop = RaceCancel()
        /** What the engine holds for it. */
        var torrent: String? = null
        private var owner: RaceCancel? = null
        private var checked: Result<Unit>? = null
        private var ready: Result<Pair<JSONObject, VideoCache.Phone?>>? = null
        private var onChecked: (Result<Unit>) -> Unit = {}
        private var onReady: (Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit = {}
        /** Others share it: its engine cannot be held back, so it closes with the race it is in, and not only with the search. */
        var shared = false
        /** Its link was asked for, at [since]. */
        var asked = false
            private set
        var since = 0L
            private set
        val going get() = asked && !failed && !stop.cancelled
        val failed get() = checked?.isFailure == true || error != null
        /** Why it did not get ready. */
        val error get() = ready?.exceptionOrNull()
        val opened get() = ready?.getOrNull()?.first
        val video get() = ready?.getOrNull()?.second
        fun taken(by: RaceCancel, onlyShared: Boolean = false) {
            if (owner === by) return
            owner = by
            by.onCancel { if (owner === by && (shared || !onlyShared)) stop.cancel() }
        }
        /** No search waits for it for now. */
        fun handOver() {
            owner = null
            onChecked = {}
            onReady = {}
        }
        fun check(done: (Result<Unit>) -> Unit, start: ((Result<Unit>) -> Unit) -> Unit) {
            onChecked = done
            // One that opens already is shared.
            if (asked) return done(Result.success(Unit))
            checked?.let { return done(it) }
            start { result ->
                checked = result
                onChecked(result)
            }
        }
        fun prepare(done: (Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit, start: ((Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit) -> Unit) {
            onReady = done
            ready?.let { return done(it) }
            if (asked) return
            asked = true
            since = SystemClock.elapsedRealtime()
            start { result ->
                ready = result
                onReady(result)
            }
        }
    }

    /** What was on its way for a slow film that is gone, until the search after it takes it or finds another. */
    private val handed = linkedMapOf<String, OnItsWay>()

    private fun dropHanded() {
        val left = handed.values.toList()
        handed.clear()
        left.forEach { it.stop.cancel() }
    }

    /**
     * The film of a slow change is gone, and the change with it (#4998): the play goes on as after any other film, from
     * this moment. What was getting ready beside is one of the files it finds.
     */
    private fun handSlow() {
        val now = picking ?: return
        val slow = now.slow ?: return
        val tried = now.trial?.let { now.trying }
        val torrent = now.torrent
        slow.turn.file = null
        slow.ways.filterValues { !it.stop.cancelled && !it.failed }.forEach { (file, way) ->
            // One that opened and is not in trial any more gave way already.
            if (way.opened != null && file != tried && file in slow.tried) return@forEach
            slow.ways -= file
            way.handOver()
            handed[file] = way
            if (way.opened != null && file == tried && torrent != null) {
                now.torrent = null
                way.stop.onCancel { closeTorrent(torrent) }
            }
        }
        dropPick()
    }

    /** The slow film is gone with nothing on its way: the ordinary search goes on from it. */
    private fun recoverSlow(now: Picking) {
        val from = now.slow?.from ?: return
        handSlow()
        fellBack = true
        operation = "replacement"
        raceFiles(titleId, from.data, from.next, { resolve(titleId, from.next) })
    }

    /** The film of the change under way is gone, and no file is about to take its place: it is over. */
    private fun losesSlow() = picking?.let { it.slow != null && !it.taking && it.back == null && !it.shows } == true

    /** The file that opens in the place of a slow one that broke, whose link was on its way, and how long that one was. */
    private var afterSlow: Pair<String, Long?>? = null

    /** Whether [source], which lasts [ms], is not the film of [length] in play until now. */
    private fun isOther(source: Source, ms: Long, length: Long?) =
        lastsOther(ms, length, controls.prepared?.media3?.currentPosition ?: media?.positionMs ?: 0) ||
            length == null && notAsLongAs(filmDuration(source), ms)

    /** The quality a slow file took this play down to: nothing goes above it by itself, unless nothing else plays (#5000). */
    private var lowered: Int? = null
    private var restoreHeight: Int? = null
    private var triedRestore = false
    private val playTime = PlayTime()
    private var rises = RiseRetries()
    /** The better file that gets ready beside the film. */
    private var rising: String? = null
    private var returns = SlowReturns()
    private var comparisonWait: ComparisonWait? = null
    /** After a search under what she picked that found nothing to go on in. */
    private var fallWait: ComparisonWait? = null
    /** The files whose last turn beside the film ended with nothing of them. */
    private val sentNothing = mutableSetOf<String>()
    private var arrival = FilmArrival()
    private val deferredUpgrades = mutableSetOf<String>()
    /** The files known to be above it. */
    private val higherFiles = mutableSetOf<String>()
    /** Those of [failedFiles] that only arrived too slowly: she may still ask for them. */
    private val slowFiles = mutableSetOf<String>()

    private fun isHigher(file: JSONObject) = lowered?.let { file.optInt("resolution") > it } == true

    /** What the title has, as the server listed it in [data]. */
    private fun listed(id: String, data: JSONObject) {
        store.setAside.listed(playedTitle(id), data)
        seeHigher(data)
    }

    private fun seeHigher(data: JSONObject) {
        val details = data.optJSONArray("sourceDetails") ?: return
        for (i in 0 until details.length()) details.optJSONObject(i)?.takeIf(::isHigher)?.let { higherFiles += it.optString("fileId") }
    }

    /** The files above [lowered], left out of a play that goes on by itself: not of the quality or source she asks for. */
    private val leftAbove: Set<String> get() =
        if (picking?.let { it.slow == null && it.pick.kind != PickKind.VOICE } == true) emptySet() else higherFiles

    private fun mayRise() {
        lowered = null
        restoreHeight = null
        fellBelow = false
        higherFiles.clear()
    }

    /** Nothing plays in the quality it went down to, nor below: the ones above are better than no film, or than another language. */
    private fun rise(): Boolean {
        val left = leftAbove.any { it !in failedFiles && it !in preparingFiles && it !in setAside }
        if (!left) return false
        mayRise()
        remaining = Int.MAX_VALUE
        return true
    }

    /** The slow files of the [height] she asks for may be tried once more. */
    private fun slowAgain(height: Int?): Boolean {
        if (height == null) return false
        val details = SourceDetail.list(prepared?.data?.optJSONArray("sourceDetails"))
        val again = slowFiles.filter { file -> details.none { it.fileId == file && it.resolution != height } }
        return failedFiles.removeAll(again.toSet())
    }

    /** Each look at the film: a file that arrives slower than it plays gives way before the film stops (#4999). */
    private fun followSlow(source: Source, player: Player, now: Long, stands: Boolean) {
        val held = heldBy(player)
        val played = playTime.look(now, player.isPlaying)
        if (onWifi()) rises.on(networkNow(now))
        if (recoveringReserve || improving != null || betterFirst != null || picking?.slow?.restore != null) {
            val slots = comparisons.look(now, player.currentPosition, held, player.playbackParameters.speed, mayRest = isHers(picking?.slow?.back))
            when {
                !player.playWhenReady || !onWifi() -> stopComparisons()
                stands -> {
                    tookTheNetwork()
                    stopComparisons()
                }
                recoveringReserve -> if (slots == 2) recoveringReserve = false
                slots == 0 -> {
                    tookTheNetwork()
                    recoveringReserve = improving != null || betterFirst != null
                    stopComparisons()
                }
                else -> resizeComparison?.invoke(slots)
            }
        }
        betterFirst?.look(now, player.currentPosition, held, stands)
        arrival.look(now, player.currentPosition, held, player.playbackParameters.speed,
            reads = player.playWhenReady && (player.isLoading || media?.ahead?.more == true))
        val spared = stallWatch.spares(now, 0, others = false)
        picking?.let { change ->
            slowWatch.again()
            val slow = change.slow ?: return
            // She paused: it is looked at anew from there.
            val unsafe = slow.restore != null && (stands || held < CANDIDATE_HELD_MS * player.playbackParameters.speed)
            if (unsafe) tookTheNetwork()
            // One that arrived well before the stop and goes on again needs no other: the copy waits for the next stop.
            val recovered = slow.timed?.proven == true && !stands && arrival.well
            if (!player.playWhenReady || unsafe || recovered) dropSlow()
            else if (!onWifi() && slow.below == null) stopComparisons()
            else if (!change.taking && change.back == null) {
                slow.first.look(now, player.currentPosition, held, stands, slow.timed?.needsProof == true)
                slow.time.look(now, player.currentPosition, held, player.playbackParameters.speed, stands)
                if (slow.first.waits) {
                    // One that is behind does not get better held back, and the film may not last for another after it (#5886).
                    if (slow.timed?.behind == true && !change.late && below(slow) != null && !slow.time.lasts(OTHER_OPENS_MS)) goDown(change)
                    else restSlow(change, slow)
                } else {
                    goOnSlow(change)
                    if (picking === change && !slow.rests) followTrial(change, slow, now)
                }
            }
            return
        }
        val file = source.data.optString("fileId")
        val follows = backupSearch == null && controls.prepared != null && !replacing && player.playWhenReady && !spared && !source.local && replay == null && file.isNotBlank() &&
            // Two are enough for a play that chooses by itself. What she picked is gone back to where a second decoder can prove
            // it, and the returns wait ever longer.
            (stopMoves < Stops.MOVES || picked(source) && hasSecondDecoder(playingHeight())) && toTv?.going != true && slowKept?.stays(file, ::listedFiles) != true
        val counts = follows && (player.isLoading || media?.ahead?.more == true)
        val left = player.duration.takeIf { it > 0 }?.minus(player.currentPosition)
        // A player that holds all it may rests, and its pace says nothing.
        val full = follows && slowWatch.full(now, held, left, player.playbackParameters.speed)
        val warning = slowWatch.slow(now, player.currentPosition, held, left, player.playbackParameters.speed, counts,
            // Once it stops, what was opened beside it needs no proof.
            defer = speedWatch.almost(now, held) || waitsToFall(source, now) || !filmStopped() && !mayPrepare(source, now))
        if (returns.look(played, playingResolution(source.data, source.next), file)) slowWatch.returned()
        if (!counts && !full || isPicked(source) && !isByHand(source)) return
        if (warning) return leaveSlow(source, player.duration.takeIf { it > 0 })
        if (!onWifi() || stands) return
        val spare = counts && slowWatch.headroom(now, held, left, player.playbackParameters.speed)
        if (!spare && !full || waitsForNetwork() || returns.waits(played)) return
        val restore = wayBack(source, heard(source)?.takeIf(::namesLanguage) ?: wantedAudio)
        if (!spare && !isHers(restore) || restore?.height?.let(::decoderTaken) == true) return
        deferredUpgrades.removeAll { !rises.waits(it, played) }
        if (restore == null) {
            if (exact == null && moved == null && (adaptiveChange || slowFiles.isNotEmpty())) pictureStays = false
        } else if (!triedRestore && mayRestore(source, restore)) {
            triedRestore = true
            leaveSlow(source, player.duration.takeIf { it > 0 }, restore)
        }
    }

    /** The picture that gets ready beside the film left it with too little, which its next turn would do again. */
    private fun tookTheNetwork() {
        val slow = picking?.slow
        val file = if (slow?.restore != null) picking?.trying ?: slow.openingRestore else rising
        rises.failed(file ?: return, playTime.ms)
    }

    private fun failedRise(file: String, refusal: HandoffRefusal) {
        rises.failed(file, playTime.ms)
        if (refusal is HandoffRefusal.Alignment && !refusal.provable) rises.neverProves()
    }

    /** Whether a copy of the [height] the play left has its turn now. */
    private fun mayRestore(source: Source, back: WayBack): Boolean {
        val wanted = heard(source)?.takeIf(::namesLanguage) ?: wantedAudio
        return ofQuality(othersThan(source, wanted, restoring = true, below = true), back.height, wanted)
            .any { (back.file == null || it.getString("fileId") == back.file) && mayRise(it.getString("fileId")) }
    }

    private fun mayRise(file: String) = file !in refused && !rises.waits(file, playTime.ms)

    private fun listedFiles() = SourceDetail.list(prepared?.data?.optJSONArray("sourceDetails"))

    /** With little held the film reads first: torrents on their way close, for the engine has no way to hold one back. */
    private fun restSlow(now: Picking, slow: SlowSearch) {
        if (now.beside == null || slow.rests || slowOnes(slow).none { it.has("torrent") }) return
        slow.rests = true
        // Nobody has the turn: a link that comes meanwhile waits too.
        slow.turn.file = ""
        endTrial(now)
    }

    /** The files that waited for the film have their turn. */
    private fun goOnSlow(now: Picking) {
        val slow = now.slow?.takeIf { it.rests } ?: return
        slow.rests = false
        nextSlow(now)
    }

    /** The file on trial of a slow change, at each look (#5304): the film that stands does not wait for one that is no help, and
     * the next one is asked for while this one falls behind. */
    private fun followTrial(now: Picking, slow: SlowSearch, at: Long) {
        if (now.late || slow.restore != null) return
        val timed = slow.timed ?: return followLinks(now, slow, at)
        // One that arrives well is there sooner than any other.
        if (timed.fast) return
        val silent = timed.silent && at - slow.since >= SLOW_SILENT_MS
        val behind = timed.behind || timed.silent && at - slow.since >= SLOW_WINDOW_MS
        slow.mute = silent
        // It arrived well before, and now its link is gone; or it has sent nothing since the film stands.
        if (timed.proven || silent && slow.below != null && slow.time.stands) {
            if ((silent || behind) && (slowOnes(slow).isNotEmpty() || below(slow) != null)) slow.giveWay()
            return
        }
        if (below(slow) != null && (slow.time.stands && (slow.time.stopped || behind) || behind && !slow.time.lasts(OTHER_OPENS_MS)))
            return goDown(now)
        if ((silent || behind) && answersMore(now, slow)) return slow.giveWay()
        if (silent || behind)
            askAhead(slow, lower = goesDown(slow, timed.left) || slowOnes(slow).isEmpty())
        askBelow(slow)
    }

    /** Whether the host of another file that may have its turn sent more than the one of the file on trial. */
    private fun answersMore(now: Picking, slow: SlowSearch): Boolean {
        val had = now.trying?.let { arrived(slow, it) } ?: 0
        return slowOnes(slow).any { arrived(slow, it.getString("fileId")) > had }
    }

    /** What came of the start of [file], whose link is there. */
    private fun arrived(slow: SlowSearch, file: String) = slow.ways[file]?.let { way -> way.opened?.let { arrived(it, way.video) } } ?: 0

    /** With no time for two whole tries, the quality below gets its links and first bytes from now on: a host may take most of
     * a try to begin, or never answer (#5304). */
    private fun askBelow(slow: SlowSearch) {
        if (!slow.time.fits(OTHER_READY_MS)) askAhead(slow, lower = true)
    }

    /** No link came yet (#5304): one that is silent keeps no other of its quality waiting, and the quality below has its turn
     * while the film lasts for a file of it to open. */
    private fun followLinks(now: Picking, slow: SlowSearch, at: Long) {
        val mayGoDown = below(slow) != null
        val silent = at - slow.waits >= SLOW_WINDOW_MS
        if (mayGoDown && (slow.time.stopped || silent && !slow.time.lasts(OTHER_OPENS_MS))) return goDown(now)
        askBelow(slow)
        if (!mayGoDown || slow.time.fits()) {
            if (at - slow.since < SLOW_WINDOW_MS) return
            val pending = slowOnes(slow).map { it.getString("fileId") }.filter { asked(slow, it) }
            if (slow.widen?.invoke { true } == true) {
                slow.silent += pending
                trace.note("slow", "next_asked", "route" to slow.from.route)
                return logSlow(slow, "next asked beside")
            }
        }
        if (silent) askAhead(slow, lower = true)
    }

    /** Whether the quality below has the turn that comes [after] that many ms: the film stopped, or holds too little for another
     * whole try at its own. Its first file has its turn whatever is held. */
    private fun goesDown(slow: SlowSearch, after: Long = 0) = below(slow) != null &&
        if (slow.tried.isEmpty()) slow.time.stopped else !slow.time.fits(after)

    /**
     * Asks for the links of the files whose turn is next, and opens nothing (#5304): one of its own quality, or
     * [SLOW_BELOW_READY] of the one below when [lower], and none when one waits open already. One that has no link leaves its
     * place to another. A torrent's own is no wait, and its engine would read beside the film.
     */
    private fun askAhead(slow: SlowSearch, lower: Boolean) {
        val height = if (lower) below(slow) ?: return else inTurn(slow)
        val files = if (lower) ofQuality(besides(slow), height, slow.wanted) else slowOnes(slow)
        val open = waitingBeside()
        if (files.any { it.getString("fileId") in open }) return
        val now = SystemClock.elapsedRealtime()
        val (asked, others) = files.partition { slow.ways[it.getString("fileId")]?.going == true }
        val going = asked.map { it.getString("fileId") }.count { now - slow.ways.getValue(it).since < SLOW_WINDOW_MS || arrived(slow, it) > 0 }
        val more = if (lower) minOf(SLOW_BELOW_READY - going, SLOW_BELOW_ASKED - slow.askedBelow) else 1 - going
        if (more <= 0) return
        val next = others.filter { !it.has("torrent") }.take(more)
        if (lower) slow.askedBelow += next.size
        next.forEach { askAhead(slow, it, height, lower) }
    }

    private fun askAhead(slow: SlowSearch, next: JSONObject, height: Int?, lower: Boolean) {
        val file = next.getString("fileId")
        trace.note("slow", "next_asked", "route" to slow.from.route)
        logSlow(slow, if (lower) "next asked, one quality down" else "next asked")
        val way = slow.way(file)
        way.prepare({ ready ->
            val error = ready.exceptionOrNull() ?: return@prepare
            // What fails them all says nothing of this one: no other is asked for ([besides]).
            if (failsAll(error)) return@prepare onlyThoseAsked(slow)
            if (height == inTurn(slow)) slow.tried += file
            failedBeside(file, error)
        }) { askBeside(next, way, slow.turn, it) }
    }

    /** Asks for the link of [next], and for its first bytes. They hold on to the [turn] and not to the search, which has what
     * came of the other files. */
    private fun askBeside(next: JSONObject, way: OnItsWay, turn: Turn, done: (Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit,
                          optional: Boolean = false) {
        val file = next.getString("fileId")
        val listed = next.has("torrent")
        fun wanted() = !ended && !way.stop.cancelled && (!optional || comparisonAllowed())
        prepareAlternative(titleId, next, way.stop, ::wanted, emptySet(), peers = {
            (listed || turn.isOf(file)).also { if (it) way.shared = true }
        }, done = { ready ->
            // The engine relays it from here on, until somebody plays it.
            ready.getOrNull()?.first?.optString("relay")?.takeIf { it.isNotEmpty() }?.let { relay -> way.stop.onCancel { closeTorrent(relay) } }
            done(ready)
        }, filmFirst = { turn.waits(file) })
    }

    /** The race under way would ask for more once the account is refused: another goes on with what was asked. */
    private fun onlyThoseAsked(slow: SlowSearch) {
        val now = picking?.takeIf { it.slow === slow && it.beside != null } ?: return
        endTrial(now)
        nextSlow(now)
    }

    /** The files that got ready beside the film before it was slow. */
    private fun waitingBeside() = race?.beside().orEmpty().mapNotNull { (file, ready) -> ready?.let { file.getString("fileId") to it } }.toMap()

    /** The steps of a slow change for whoever measures it, with no name in them. */
    private fun logSlow(slow: SlowSearch, what: String) {
        android.util.Log.i("FinderChange", "slow: $what, ${slow.time.held ?: 0} ms held")
    }

    /** The files of the title that may still be tried, best first: once the provider or the account failed, those asked for before. */
    private fun besides(slow: SlowSearch) =
        // Nothing is downloaded beside the film (#4669).
        othersThan(prepared ?: slow.from, slow.wanted, slow.restore != null, below = true).filter { !it.optBoolean(TO_FETCH) && mayOpenBeside(it) }
            .filter { !refused(slow) || asked(slow, it.getString("fileId")) }

    /** [file] is on its way, or ready beside the film. */
    private fun asked(slow: SlowSearch, file: String) = slow.ways[file]?.going == true || file in waitingBeside()

    /** The provider or the account failed. */
    private fun refused(slow: SlowSearch) = slow.ways.values.any { it.error?.let(::failsAll) == true }

    /** The quality whose files have their turn. */
    private fun inTurn(slow: SlowSearch) = slow.restore ?: slow.below ?: playingResolution(slow.from.data, slow.from.next)

    /** Those whose hosts answered before the others, by how much they sent, and then those whose links are there. */
    private fun ofItsQuality(slow: SlowSearch) = ofQuality(besides(slow), inTurn(slow), slow.wanted)
        .filterNot { slow.restore != null && it.getString("fileId") in refused }
        .filter { slow.back?.file == null || it.getString("fileId") == slow.back.file }
        .sortedWith(compareByDescending<JSONObject> { arrived(slow, it.getString("fileId")) }
            .thenBy { slow.ways[it.getString("fileId")]?.opened == null })

    /** Those that may have the next turn, of [SLOW_FILES_TRIED] in a quality, as on the site: the first one of those asked for
     * to come, and others while there are fewer of them than turns. */
    private fun slowOnes(slow: SlowSearch): List<JSONObject> {
        if (slow.restore != null) {
            // One comparison per recovery window. Break ties in delivery order.
            if (slow.tried.isNotEmpty()) return emptyList()
            return listOfNotNull(ofItsQuality(slow).filter { mayRise(it.getString("fileId")) }.minByOrNull { rises.turns(it.getString("fileId")) })
        }
        val turns = SLOW_FILES_TRIED - slow.tried.size
        if (turns <= 0) return emptyList()
        // A later turn is for the one compared least.
        val files = ofItsQuality(slow).filter { it.getString("fileId") !in slow.tried }.sortedBy { comparedBefore(slow)?.times(it.getString("fileId")) ?: 0 }
        var left = turns - files.count { asked(slow, it.getString("fileId")) }
        return files.filter { asked(slow, it.getString("fileId")) || left-- > 0 }
    }

    /** What came of the searches before this one, while the same film goes on. */
    private fun comparedBefore(slow: SlowSearch) = comparisonWait?.takeIf { it.from === slow.from }

    /** The next quality down, once: from there on it is that one that is looked at. While the film stands and the last copy of
     * that one sends nothing, the one after it has its turn too. So it has under what she picked, once none of it keeps up (#6253). */
    private fun below(slow: SlowSearch) = when {
        slow.restore != null -> null
        slow.below == null -> nextDown(besides(slow), playingResolution(slow.from.data, slow.from.next), slow.wanted)
        (slow.mute || picked(slow.from)) && slow.time.stands && slowOnes(slow).isEmpty() -> nextDown(besides(slow), slow.below, slow.wanted)
        else -> null
    }

    /** [source] does not keep up: another file gets ready while the film goes on. */
    private fun leaveSlow(source: Source, length: Long?, restore: WayBack? = null) {
        // Off Wi-Fi only a smaller copy may open, and nothing is compared (#6240).
        val smaller = if (onWifi()) null else smallerThan(source) ?: return
        val now = slowChange(source, length, restore)
        picking = now
        now.slow?.below = smaller
        race?.rest()
        timeSlow(now)
        nextSlow(now)
    }

    private fun smallerThan(source: Source): Int? {
        val wanted = heard(source)?.takeIf(::namesLanguage) ?: wantedAudio
        return nextDown(othersThan(source, wanted, below = true).filter(::mayOpenBeside), playingResolution(source.data, source.next), wanted)
    }

    /** The engine has no way to hold a torrent back, and it cannot be kept: on mobile data it waits for the stop. */
    private fun mayOpenBeside(file: JSONObject) = !file.has("torrent") || torrentEngine != null && (onWifi() || filmStopped())

    /** Whether a copy may get ready beside the film of [source]: on mobile data one of a smaller picture, once, and elsewhere
     * as often as a comparison may have its turn. */
    private fun mayPrepare(source: Source, now: Long): Boolean {
        val kept = rescue?.takeIf { it.from === source }
        // With another voice on, the one kept for the last is of no use. While nobody knows the voice, it stays, unless it was
        // kept on Wi-Fi with a picture as large, which may not open here.
        if (!onWifi()) return (kept?.below == null || heard(source) != null && !fits(kept, source)) && smallerThan(source) != null
        // One that waits for the stop has nothing to prove before it.
        if (kept != null && !kept.old && waitsForStop(source, kept.below) && fits(kept, source)) return false
        return kept?.old == true || comparisonWait?.let { it.from === source && it.waits(now) } != true
    }

    private fun slowChange(source: Source, length: Long?, restore: WayBack? = null): Picking {
        stopImproving()
        pictureStays = true
        val playing = PickedFile(playingResolution(source.data, source.next))
        return Picking(PlayerPick(PickKind.QUALITY, playing, playing), choice(), null, onPhone = false,
            slow = heard(source).let { voice ->
                // With nobody knowing what she hears, it is what she asked for.
                SlowSearch(source, pictureHeight ?: playing.quality, voice, voice?.takeIf(::namesLanguage) ?: wantedAudio,
                    length, slowWatch.rate, restore)
            })
    }

    /** Each quality has the time of a pick. */
    private fun timeSlow(now: Picking) {
        now.clock?.hold()
        now.clock = PickClock(main, SLOW_LIMIT_MS) { endPick(now) }
    }

    /** None of its quality keeps up: the next one down is looked at, once (#5000). */
    private fun goDown(now: Picking) {
        val slow = now.slow ?: return
        if (controls.prepared == null && now.back == null) return recoverSlow(now)
        val height = if (controls.prepared == null) null else below(slow)
        if (height == null) return endSlow(now)
        trace.note("slow", "down", "route" to slow.from.route)
        logSlow(slow, "down")
        endTrial(now)
        val stay = ofQuality(besides(slow), height, slow.wanted).map { it.getString("fileId") }
        slow.drop { it !in stay }
        slow.below = height
        slow.mute = false
        slow.first.again()
        slow.tried.clear()
        slow.silent.clear()
        slow.rests = false
        now.late = false
        now.timeUp = false
        timeSlow(now)
        nextSlow(now)
    }

    /** The next file gets ready, one that waits beside the film already before the others. */
    private fun nextSlow(now: Picking) {
        val slow = now.slow ?: return
        if (controls.prepared == null && now.back == null) return recoverSlow(now)
        if (!now.late && goesDown(slow)) return goDown(now)
        slow.timed = null
        slow.since = SystemClock.elapsedRealtime()
        slow.waits = slow.since
        slow.widen = null
        // A failure or a deadline can ask for the next file during a hold.
        if (slow.first.waits) {
            slow.rests = true
            return
        }
        val turn = if (now.late) emptyList() else slowOnes(slow)
        if (slow.restore != null && turn.isNotEmpty()) slow.openingRestore = turn.single().getString("fileId")
        val waiting = waitingBeside()
        // It opened already, which the best one of the list still has to.
        turn.firstNotNullOfOrNull { waiting[it.getString("fileId")] }?.let { (opened, video) ->
            runCatching { parseSource(opened).copy(video = video) }.getOrNull()?.let { return trySlow(now, slow, it, raced = true) }
        }
        val others = turn.filter { it.getString("fileId") !in waiting }.sortedBy { it.getString("fileId") in slow.silent }
        if (others.isEmpty()) return goDown(now)
        val cancel = RaceCancel()
        now.beside = cancel
        // The first link on its way has the turn, until it fails.
        fun turns(file: String?) {
            if (slow.ways[slow.turn.file]?.going != true || slow.turn.file in slow.tried) slow.turn.file = file ?: return
        }
        fun begins(file: JSONObject) {
            if (file.has("torrent")) return
            slow.since = SystemClock.elapsedRealtime()
            turns(file.getString("fileId"))
        }
        fun failed(file: String) {
            if (picking !== now || now.beside !== cancel || now.late) return
            if (refused(slow)) return onlyThoseAsked(slow)
            slow.tried += file
            turns(slowOnes(slow).map { it.getString("fileId") }.find { slow.ways[it]?.going == true })
            if (goesDown(slow) || slow.tried.size >= SLOW_FILES_TRIED) goDown(now)
        }
        val widen = raceBeside(titleId, others, cancel, begins = ::begins, search = slow, failed = ::failed, optional = slow.restore != null) { found ->
            if (ended || picking !== now || now.beside !== cancel) return@raceBeside
            now.beside = null
            slow.widen = null
            val source = found?.let { (opened, video) -> runCatching { parseSource(opened).copy(video = video) }.getOrNull() }
            if (source == null) goDown(now) else trySlow(now, slow, source, raced = false)
        }
        // Those asked for are all in it: the first that comes has the turn. It may be over already, and another one begun.
        turn.map { it.getString("fileId") }.filter { slow.ways[it]?.going == true }
            .forEach { file -> if (now.beside === cancel) widen { it.getString("fileId") == file } }
        if (now.beside === cancel) slow.widen = widen
    }

    /** Tells [what] and lets go of it: the player that a trial leaves holds on to the trial, and [what] to the whole search. */
    private fun <T> once(what: (T) -> Unit): (T) -> Unit {
        var left: ((T) -> Unit)? = what
        return { value -> left.also { left = null }?.invoke(value) }
    }

    /** [source] gets ready beside the film, and takes over if it keeps up. One the race holds stays the race's. */
    private fun trySlow(now: Picking, slow: SlowSearch, source: Source, raced: Boolean, kept: Boolean = false) {
        if (slow.below == null && !comparisonAllowed()) return
        val file = source.data.optString("fileId")
        slow.openingRestore = null
        slow.tried += file
        now.trying = file
        slow.turn.file = file
        if (!raced) {
            now.torrent = source.torrent
            loadingTorrent = source.torrent
        }
        val place = {
            controls.prepared?.media3?.let { FilmPlace(it.currentPosition.coerceAtLeast(0), it.isPlaying, it.playbackParameters.speed) }
        }
        // Its player holds this for as long as it plays: the length alone, and not the search with the other files.
        val length = slow.length
        val timed = SlowTrial(slow.first, { isOther(source, it, length) }, restoring = slow.restore != null, proven = kept,
            brief = !onWifi() && !kept && !filmStopped()) { media?.speed ?: 1f }
        val from = slow.from
        timed.compare = { shown, stop -> compareFiles(from, source, shown, stop) }
        slow.timed = timed
        // What it took to open counts for nothing in how it arrives.
        slow.since = SystemClock.elapsedRealtime()
        logSlow(slow, if (slow.below == null) "try ${slow.tried.size}" else "try ${slow.tried.size} below")
        val began = SystemClock.elapsedRealtime()
        // The player of a trial that gave way keeps what it would have told.
        var tells: (Result<FileTrial.Ready>) -> Unit = {}
        fun opened(opened: Result<FileTrial.Ready>) {
            val shown = opened.getOrNull()?.player
            if (ended || replacing || picking !== now || slow.timed !== timed || slow.below == null && !comparisonAllowed()) return leave(opened)
            val tried = now.trial
            now.trial = null
            val error = opened.exceptionOrNull()
            if (error is FileBeside.NoRoom) trace.note("slow", "no_room", "origin" to (error.cause as? PlaybackException)?.let(::mediaCode))
            if (error is FileBeside.NoRoom && !leftAlone(now)) {
                now.trial = afterNoRoom(tried, error, source, place, PICK_FILE_LIMIT_MS, timed, once(::opened).also { tells = it })
                return
            }
            if (timed.silent) sentNothing += file else sentNothing -= file
            val voice = slow.wanted
            // She turned to another voice meanwhile: this file was chosen by the one before.
            if (prepared?.let { heard(it) != slow.voice } == true) {
                leave(shown)
                return dropSlow()
            }
            val ready = opened.getOrNull()
            val rescues = slow.restore == null
            val refusal = opened.refusal(source, slow.length, voice, rescues)
            val waits = rescues && ready != null && controls.prepared != null && !filmStopped() && waitsForStop(from, slow.below)
            if (waits && (refusal == null || refusal is HandoffRefusal.Alignment || refusal is HandoffRefusal.Position)) {
                keepRescue(slow, source, raced, second = shown != null && shown.memory == null)
                leave(opened)
                // A torrent cannot be kept, and is looked at again like one that proved nothing.
                slow.incomplete = true
                slow.unproven = true
                slow.provable = true
                trace.note("slow", "waits_for_stop", "route" to source.route)
                return endSlow(now)
            }
            if (ready != null && refusal == null) {
                if (toTv?.going == true || controls.prepared?.media3?.playWhenReady == false) {
                    if (rescues) keepRescue(slow, source, raced, second = shown != null && shown.memory == null)
                    leave(shown)
                    return dropSlow()
                }
                if (slow.below != null && pinnedHeight != null) fellBelow = true
                take(titleId, source, now, ready.at, shown)
                return
            }
            // It is what the film would go on in if it stopped now, whatever the comparison said.
            if (!rescues && refusal is HandoffRefusal.Alignment && !refusal.provable) rises.neverProves()
            val unproven = rescues && ready != null && (refusal is HandoffRefusal.Alignment || refusal is HandoffRefusal.Position)
            if (unproven) {
                slow.unproven = true
                val second = ready?.player?.memory == null && ready?.player != null
                if (transientWindow(checkNotNull(refusal).reason) && (second || refusal !is HandoffRefusal.Alignment || refusal.provable)) slow.provable = true
                keepRescue(slow, source, raced, second)
            }
            leave(opened)
            val missing = refusal is HandoffRefusal.Voice && refusal.missing
            if (missing) store.setAside.add(source.data.optString("fileId"), listOfNotNull(voice))
            else if (!now.timeUp && refusal is HandoffRefusal.Trial && refusal.retry)
                source.plain()?.let { return trySlow(now, slow, it, raced, kept) }
            val reason = checkNotNull(refusal).reason
            trace.note("slow", reason, "route" to source.route)
            // The link of the only copy may have aged while it was kept: a new one is asked for, once.
            if (kept && !now.timeUp && mediaStatus(error) in 400..499 && slowOnes(slow).isEmpty() && below(slow) == null) {
                endTrial(now)
                slow.ways.remove(file)?.stop?.cancel()
                race?.drop { it.getString("fileId") == file }
                slow.tried -= file
                return nextSlow(now)
            }
            val had = SystemClock.elapsedRealtime() - began
            LinkSource.left(source.route, reason, had)
            // One that only did not keep up says so in the step above: nothing kept its picture from her (#5013).
            if (error is SlowTrial.TooSlow || unproven || transientWindow(reason)) {
                if (error is SlowTrial.TooSlow) slowFiles.add(file)
            } else trace.left(if (missing || error == null) LeftFile.WRONG_FILE else LeftFile.by(error, came = false), source.route, had, reason,
                mediaStatus(error), audio = opened.getOrNull()?.tracks?.takeIf { missing }?.let { source.leftFor(listOfNotNull(voice), it) })
            dropSlowTry(now, source, reason, refusal is HandoffRefusal.Alignment || unproven, mediaStatus(error))
        }
        slow.keep = {
            if (slow.restore == null && slow.timed === timed && now.trial != null && (kept || timed.keeps == true))
                keepRescue(slow, source, raced, second = now.trial is FileBeside)
        }
        slow.giveWay = {
            now.trial?.cancel()
            tells(Result.failure(if (timed.silent) FileBeside.Silent() else SlowTrial.TooSlow()))
        }
        val silent = if (slowOnes(slow).isNotEmpty() || below(slow) != null) PICK_SILENT_LIMIT_MS
            else PICK_FILE_LIMIT_MS
        tells = once(::opened)
        now.trial = beside(source, place, PICK_FILE_LIMIT_MS, silent, timed, tells) ?: alone(source, place, PICK_FILE_LIMIT_MS, timed, tells)
    }

    /**
     * A copy that kept up beside [from], in her voice and as long as the film, for when the film stops. Of the quality [below],
     * if it is of one. Its player is gone and its link stays.
     *
     * It leaves for good only once it broke, once what was learned of the file rules it out, or once another took its place. All
     * the rest (a pause, a jump, another network, little memory, a comparison that proved nothing) only ends its reading.
     */
    private class Rescue(val from: Source, val source: Source, val voice: String?, val wanted: String?, val below: Int?,
                         /** It had a second decoder, as the next one may have. */ val second: Boolean,
                         /** What holds its link open. */ val way: OnItsWay?) {
        private val since = SystemClock.elapsedRealtime()
        /** Its link may be refused by now: a new one takes its place if the film is slow again. */
        val old get() = SystemClock.elapsedRealtime() - since >= KEPT_LINK_MS
    }
    private var rescue: Rescue? = null

    private fun dropRescue() {
        val left = rescue ?: return
        rescue = null
        left.way?.stop?.cancel()
    }

    /** Whether the film of [source] may go on in [kept] as things are. Off Wi-Fi only a smaller copy may open. */
    private fun fits(kept: Rescue, source: Source) = (kept.below != null || onWifi()) && heard(source) == kept.voice

    private fun keepRescue(slow: SlowSearch, source: Source, raced: Boolean, second: Boolean) {
        // The engine has no way to hold a torrent back, and would take the network from the film.
        if (source.torrent != null) return
        val file = source.data.optString("fileId")
        rescue?.let { if (it.from === slow.from && !it.old && fits(it, slow.from) && it.source.data.optString("fileId") != file) return }
        dropRescue()
        // The link of one that the race holds stays the race's.
        val way = if (raced) null else slow.ways.remove(file)?.also { it.handOver() }
        rescue = Rescue(slow.from, source, slow.voice, slow.wanted, slow.below, second, way)
    }

    /** The film of [source] stopped, where it was or where she jumped to: the copy kept for that has the first turn, and no proof
     * to give. Another one follows if it does not open any more, or is silent there. Whether it began. */
    private fun takeRescue(source: Source): Boolean {
        val kept = rescue ?: return false
        if (kept.from !== source) {
            if (!replacing) dropRescue()
            return false
        }
        val change = picking
        if (replacing || prepared !== source || !filmStopped() || !fits(kept, source) || isPicked(source) && !isByHand(source) || toTv?.going == true ||
            change != null && (change.slow == null || change.taking || change.back != null || change.shows)) return false
        // A film that arrived well has a moment to fill again where she jumped.
        if (arrival.well && stallWatch.justJumped(SystemClock.elapsedRealtime(), CANDIDATE_HELD_MS)) return false
        val file = kept.source.data.optString("fileId")
        if (othersThan(source, kept.wanted, below = true).none { it.getString("fileId") == file }) {
            dropRescue()
            return false
        }
        // It is open already.
        if (change?.trial != null && change.slow?.restore == null && change.trying == file) return false
        rescue = null
        if (change?.slow?.restore != null) dropPick()
        val now = picking ?: slowChange(source, titleView?.player?.duration?.takeIf { it > 0 }).also { picking = it }
        race?.rest()
        val slow = checkNotNull(now.slow)
        // The one that gives its turn to this may have it back.
        if (now.trial != null) slow.tried -= now.trying.orEmpty()
        endTrial(now)
        slow.below = kept.below
        slow.rests = false
        // The time of the search was for a film that went on.
        now.late = false
        now.timeUp = false
        timeSlow(now)
        kept.way?.let { slow.ways[file] = it }
        trace.note("slow", "rescued", "route" to source.route)
        logSlow(slow, "the film stopped, a copy was kept")
        trySlow(now, slow, kept.source, raced = kept.way == null, kept = true)
        return true
    }

    /** A comparison excludes the candidate only for this search, or for this descent when it was to go back up and the
     * scene is another: the recovery of a film that stopped may still take it. */
    private fun dropSlowTry(now: Picking, source: Source, reason: String, scene: Boolean = false, status: Int? = null) {
        val file = source.data.optString("fileId")
        val slow = now.slow ?: return
        // One whose time was over, or whose connection dropped, did not fail (#4669).
        // What she picked is only tried again later when its host is the one that failed.
        if (transientWindow(reason) || slow.back?.file != null && (status == 429 || status in 500..599)) slow.incomplete = true
        else if (scene) {
            if (slow.restore != null) refused += file
            else slow.incomplete = true
        } else {
            if (slow.restore != null && reason != "slow") slowFiles.remove(file)
            if (reason == "slow") slow.behind += file
            (if (lostMedia(reason)) setAside else failedFiles).add(file)
        }
        endTrial(now)
        slow.ways.remove(file)?.stop?.cancel()
        val kept = rescue?.takeIf { it.source.data.optString("fileId") == file }
        if (kept != null && !scene && !transientWindow(reason)) dropRescue()
        if (kept == null || rescue == null) race?.drop { it.getString("fileId") == file }
        // With one decoder no other copy can prove more than this one did.
        if (slow.restore == null && rescue?.second == false) return endSlow(now)
        // The first search compares them all. From then on each turn opens one.
        if (scene && slow.restore == null) {
            val before = comparedBefore(slow)
            (before ?: ComparisonWait(slow.from).also { comparisonWait = it }).saw(file)
            if (before != null && before.turns > 0) return endSlow(now)
        }
        nextSlow(now)
    }

    /** No file keeps up better: the film stays on its own, and the rules for one that stands go on. */
    private fun endSlow(now: Picking) {
        val slow = now.slow ?: return
        val from = slow.from
        trace.note("slow", "kept", "route" to from.route)
        dropPick()
        if (slow.restore == null) {
            if (slow.unproven) (comparedBefore(slow) ?: ComparisonWait(from).also { comparisonWait = it })
                .failed(SystemClock.elapsedRealtime(), slow.provable)
            if (slow.incomplete) return
            // The network may carry them later: what she picked is not left to stand on one look at each.
            if (picked(from)) failedFiles.removeAll(slowFiles.intersect(slow.behind))
            return keepSlow(from)
        }
        // A link that did not open waits as any other failure: it may be on its way to the service, or nobody answered. One
        // refused for good is out by its file. What the viewer does goes through dropSlow.
        if (slow.openingRestore != null && now.timeUp) trace.note("slow", "network_timeout", "route" to from.route)
        // No answer came for this link, which says nothing of the next copy. A refused account still stops them all.
        slow.ways.values.removeAll { isUnanswered((it.error as? AlternativeFailure)?.code) }
        if (slow.tried.isEmpty() && slow.openingRestore == null) return
        for (file in slow.tried + listOfNotNull(slow.openingRestore)) rises.failed(file, playTime.ms)
        // Once her file is refused for good, her quality has its turn.
        if (ofItsQuality(slow).isNotEmpty() || slow.back?.file != null && wayBack(from, slow.wanted) != null) {
            triedRestore = false
            slowWatch.delayedReturn()
        }
    }

    private fun waitsToFall(from: Source, now: Long) = fallWait?.let { it.from === from && it.waits(now) } == true

    /** One list-only check per play. Only an alternative already in this list can become eligible.
     * The next slow window still has to prove the file beside the film (#5588). What she picked is looked at again later (#6253). */
    private fun keepSlow(source: Source) {
        val file = source.data.optString("fileId")
        val listed = listedFiles()
        val kept = KeptFile(file, listed)
        if (picked(source))
            (fallWait?.takeIf { it.from === source } ?: ComparisonWait(source).also { fallWait = it }).failed(SystemClock.elapsedRealtime())
        else slowKept = kept
        if (checkedPreparation || prepared !== source) return
        val waiting = listed.filter { it.fileId != file && (it.toFetch || it.fileId in preparedFiles) }.mapNotNull { it.fileId }.toSet()
        if (waiting.isEmpty()) return
        checkedPreparation = true
        checkingPreparation = kept
        val version = resolution
        requestAlternative(resolverBody(titleId, 0, null, false, emptySet()).put("list", true)) { response ->
            if (ended || version != resolution || checkingPreparation !== kept || prepared !== source ||
                slowKept?.let { it !== kept } == true || picking != null || replacing || toTv?.going == true) return@requestAlternative
            checkingPreparation = null
            val voices = voicesAfter(source)?.left ?: listOfNotNull(originals().firstOrNull() ?: heard(source))
            val ready = voices.flatMap { raceCandidates(response, null, blockedFiles, ceiling, it) }
                .filter { it.optString("fileId") in waiting && !it.optBoolean(TO_FETCH) && !it.optBoolean("assumedAudio") }
                .associateBy { it.getString("fileId") }
            val details = source.data.optJSONArray("sourceDetails") ?: return@requestAlternative
            for (i in 0 until details.length()) {
                val old = details.optJSONObject(i) ?: continue
                val id = old.optString("fileId")
                val fresh = ready[id] ?: continue
                details.put(i, JSONObject(fresh.toString()).put("next", old.optInt("next")))
                preparingFiles.remove(id)
                preparedFiles.remove(id)
                laterFiles.remove(id)
                slowKept = null
                fallWait = null
                slowWatch.again()
            }
        }
    }

    /** [source] is not gone back to, and is not one that failed. */
    private fun leftAsSlow(source: Source) {
        val file = source.data.optString("fileId")
        failedFiles.add(file)
        slowFiles.add(file)
    }

    /** What she does comes before a change of the player's own, until the picture changes. */
    private fun dropSlow() {
        checkingPreparation = null
        val now = picking ?: return
        val slow = now.slow ?: return
        if (now.taking || now.back != null) return
        if (slow.restore != null && triedRestore) {
            triedRestore = false
            slowWatch.delayedReturn()
        }
        dropPick()
    }

    /** [source] plays in the place of a slow one, which is not tried again in this play and did not fail. */
    private fun leftSlow(now: Picking, slow: SlowSearch, source: Source) {
        slowWatch.prepared(SystemClock.elapsedRealtime() - slow.started)
        val from = slow.from.data.optString("fileId")
        val file = source.data.optString("fileId")
        if (slow.restore != null) {
            // Returns are rare, so this does not let the play change all the time, and it may always go down.
            stopMoves = 0
            toldQuality = slow.restore
            returns.rose(playTime.ms, slow.restore, hers = file.takeIf { isHers(slow.back) })
            rises.rose(file)
            mayRise()
            slowFiles.remove(file)
            failedFiles.remove(file)
        } else {
            stopMoves++
            triedRestore = false
            leftAsSlow(slow.from)
        }
        if (race?.swap { it.getString("fileId") == file } == true) race?.drop { it.getString("fileId") == from }
        else {
            race?.cancel()
            race = null
        }
        trace.note("slow", "changed", "route" to slow.from.route)
        tellDelivery(slow.from, "stalled")
        stages.slow(SystemClock.elapsedRealtime() - startedAt, slow.from.route.takeIf { it != "link" } ?: "none")
        previous = PlaybackRecovery.LeftSource.SLOW
        chosenSource = false
        fellBack = false
        val height = pictureHeight ?: playingResolution(source.data, source.next)
        if (slow.below != null) {
            restoreHeight = slow.height
            lowered = slow.below
            seeHigher(source.data)
            racing = racing.filterNot(::isHigher)
            race?.drop(::isHigher)
            // It is told here, and not again by the next file of this quality.
            toldQuality = height
        }
        if (slow.height != null && height != null && height < slow.height) return dropPick(switchNotice(Switch.SlowQuality(slow.height, height)))
        val label = sourceLabel(source.data.optJSONArray("sourceDetails"), source.next) ?: sourceNumber(source.next)
        dropPick(switchNotice(Switch.Source(label, PlaybackRecovery.LeftSource.SLOW)))
    }

    /** When the torrent the player waits for last had bytes on their way, and when the engine was last asked. */
    @Volatile private var arrivedAt = 0L
    private var arrivalAskedAt = 0L

    private val torrentPace = TorrentPace()

    /** Asks the engine of the torrent in play and says in the device's log what the film needs and gets (#5531). [then] runs off the main thread. */
    private fun observeInPlay(source: Source, then: (TorrentObservation) -> Unit) {
        val engine = torrentEngine ?: return
        val hash = source.data.optJSONObject("torrent")?.optString("infoHash")?.takeIf { it.isNotBlank() } ?: return
        val now = titleView?.player?.let { player ->
            val state = if (!player.playWhenReady) "paused" else if (player.playbackState == Player.STATE_BUFFERING) "waits" else "plays"
            PlayerPace(player.duration, heldBy(player), media?.arrivals?.total ?: 0, state, asksForMore(player))
        }
        torrentWorker.execute {
            val seen = engine.observe(hash)
            if (seen == null) {
                android.util.Log.i("FinderOpening", "torrent engine did not say how the torrent goes")
                return@execute
            }
            now?.let { torrentPace.look(source.url, android.os.SystemClock.elapsedRealtime(), seen, it) }
                ?.let { android.util.Log.i("FinderOpening", it) }
            then(seen)
        }
    }

    /** Whether the player reads more of the film now, for itself or for what it keeps ahead. */
    private fun asksForMore(player: Player) =
        if ((media?.ahead?.heldMs(player.duration) ?: 0) > 0) media?.ahead?.more == true else player.isLoading

    private fun seeArriving(source: Source, now: Long) {
        if (now - arrivalAskedAt < ARRIVAL_EVERY_MS) return
        arrivalAskedAt = now
        observeInPlay(source) { if (it.throughput >= ARRIVING) arrivedAt = now }
    }

    /** [source] stopped while others the race got ready wait beside it: the next one takes over (#2780). One that opens and
     * [mayReturn] only gives its place: it did not fail. */
    private fun goOnWithOthers(source: Source, hadPicture: Boolean, mayReturn: Boolean = false): Boolean {
        val going = race?.takeIf { it.playing } ?: return false
        originalVoice?.let { original ->
            going.drop { !speaksLanguage(it.optJSONArray("audio"), original) && silentTurn(it, original) != VoiceTurn.NOW }
        }
        // A film left with nothing beside it: its torrents take part too in the race that looks for the next.
        if (episode == null && going.opening && going.beside().isEmpty()) {
            going.cancel()
            return false
        }
        dropSlow()
        leftByItself(hadPicture)
        outcomes.failed(lastMedia)
        // One that played goes to the end of the line; it is not given up.
        val played = source.data.optString("fileId") == settledFile
        if (!played && !mayReturn) rememberFailure(source.data)
        settledFile = null
        nextEpisode.clear()
        showTransport()
        fileStart.because(lastMedia.first)
        stopSource()
        source.torrent?.let(::closeTorrent)
        fellBack = true
        operation = "replacement"
        raceRequest = ++resolution
        loading.search(PlaybackRecovery.attemptNote(deviceTried + 2))
        waitActions()
        return going.lost(TorrentUnavailable("stopped"), played, mayReturn)
    }

    /** The files left before their picture, for another language than they were said to have or for not being the film. */
    private var passedOver = 0

    /** The files of [source]'s list, [wanted] in a language or in any, that may still take its place. */
    private fun othersThan(source: Source, wanted: String?, restoring: Boolean = false, below: Boolean = fellBelow) = raceCandidates(source.data, null,
        leftOut(above = emptySet(), restoring = restoring) + blockedFiles + source.data.optString("fileId") +
            wanted?.let { store.setAside.of(playedTitle(titleId), it) }.orEmpty(), ceiling, wanted)
        .filter { acceptsHeight(it, below) && !isUnshown(it) && (!onlyHers || language.accepts(it)) }

    /**
     * [source] plays with no sound, and another file takes its place, as on the site. One she chose stays, and so does
     * the last one left; a film that never had sound stops at the same limit as the others passed over.
     */
    private fun givesWayInSilence(source: Source) = !source.manual && !source.local &&
        passedOver < MOST_PASSED_OVER && othersThan(source, null).isNotEmpty()

    /** The film's duration, from the answer that gave [source] or from what the play already knew. */
    private fun filmDuration(source: Source) = if (episode != null) null
        else FilmFacts.of("", source.data.optJSONObject("details"), null).duration ?: currentFilm().first.duration

    /**
     * [source] gives way before the picture: its video is not as long as the film (#3607), or it was to have the
     * language this play looks for and its [tracks] do not, and another file is said to have it (#3245). One she
     * chose stays, and so does the last one left, but not one that has none of hers with "Só estes" on (#3937).
     */
    private fun passOver(source: Source, tracks: Tracks, length: Long, unverified: Boolean): Boolean {
        // It played already, and there is no other.
        if (only != null) return false
        val slow = afterSlow?.takeIf { it.first == source.data.optString("fileId") }
        val duration = filmDuration(source)
        val catalogMismatch = notAsLongAs(duration, length)
        val another = catalogMismatch || slow != null && isOther(source, length, slow.second)
        // With a search to go on with, a file that has none of the voice she picked is no answer to her.
        val held = originalVoice ?: heldVoice ?: language.picked.takeIf { searchWaits }
        val wanted = held ?: requestedAudio
        val hers = source.manual || source.local || replay != null || slow == null && !searchWaits && (chosenSource || isPicked(source))
        if (!unverified && (hers || controls.prepared != null)) return false
        val refused = unverified || slow != null && another || if (held != null) tracks.lackAudio(listOf(held)) else onlyHers && tracks.lackAudio(language.order)
        val lacks = wanted != null && source.speaks(wanted) && tracks.lackAudio(listOf(wanted))
        val file = source.data.optString("fileId")
        // One of another length says nothing of the film's languages.
        if (!another && file.isNotBlank() && (refused || lacks))
            store.setAside.add(file, if (refused && held == null) language.order else listOfNotNull(wanted))
        if (!refused && passedOver >= MOST_PASSED_OVER) return false
        if (!refused && !another && !lacks) return false
        if (file.isBlank() && !unverified || !refused && othersThan(source, wanted.takeUnless { another }).isEmpty()) return false
        passedOver++
        val reason = if (another) "wrong_length" else "wrong_language"
        lastMedia = "media_$reason" to null
        // The reason is of this file, not of one that broke before it.
        if (lastFailed != null) lastFailed = source.data
        // Temporary evidence for failure 164, before the replacement changes the playing file.
        if (another) {
            trace.note("recovery", reason,
                "resolution" to playingResolution(source.data, source.next),
                "videoMs" to length,
                "catalogMs" to labelMinutes(duration)?.times(60_000L),
                "previousMs" to slow?.second?.takeUnless { catalogMismatch })
        } else trace.note("recovery", reason)
        fileStart.leave(LeftFile.WRONG_FILE, reason, audio = if (another) null
            else source.leftFor(if (refused && held == null) language.order else listOfNotNull(wanted), tracks))
        titleView?.player?.playWhenReady = false
        val version = generation
        main.post {
            if (ended || version != generation || goOnWithOthers(source, hadPicture = false)) return@post
            outcomes.failed(lastMedia)
            rememberFailure(source.data)
            stopSource()
            gaveUp(played = false)
            fellBack = true
            operation = "replacement"
            raceFiles(titleId, source.data, source.next, { resolve(titleId, source.next) })
        }
        return true
    }

    /** The file in play once it played for [SETTLED_MS], and how far into it she is, as a share. */
    private var settledFile: String? = null
    @Volatile private var playedShare: Double? = null

    /** What the loading screen says in the place of its step: the switch the play made on its own, or the start over. */
    private var sourceNote: String? = null
    /** The callbacks for a pair of choices on the loading screen. */
    private var loadingChoice: Pair<() -> Unit, (() -> Unit)?>? = null

    private fun savePosition(completed: Boolean = false) = checkpointPosition(completed, null)

    private fun checkpointPosition(completed: Boolean, after: ((Boolean) -> Unit)?) {
        if (revoked || elsewhere || !::stage.isInitialized) return
        if (offline) return saveDownload(completed)
        if (monitoring == null) return
        val current = controls.player ?: return
        val body = episode?.sample(current.currentPosition) ?: current.positionFor(session.getJSONArray("attendees"))
        if (current.duration > 0) body.put("duration", current.duration)
        val saving = checkpoint ?: return
        body.put("chooser", chooser)
        val done = completed || reachedCredits()
        val place = place()
        val key = replayKey
        worker.execute {
            if (revoked) return@execute
            val saved = saving.save(body, done, ::postPosition)
            // A finished title starts over: it plays as a new one.
            if (done) key?.let(lastPlays::forget) else place?.invoke()
            if (!saved || after != null) main.post {
                if (!ended) after?.invoke(saved)
                if (!saved && !ended) Toast.makeText(this, "Não foi possível salvar a posição.", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun reachedCredits(): Boolean {
        val current = controls.player ?: return false
        return episode != null && current.duration > 0 && current.currentPosition * 10L >= current.duration * 9L
    }

    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            main.post {
                if (ended) return@post
                if (!replacing && episode != null && controls.player != null) savePosition()
                worker.execute { retryPositions() }
            }
        }

        override fun onCapabilitiesChanged(network: Network, capabilities: android.net.NetworkCapabilities) = connectionChanged()

        override fun onLost(network: Network) = connectionChanged()
    }

    /** Off Wi-Fi, a search that runs by itself stops (#2704). */
    private fun connectionChanged() {
        main.post {
            if (!onWifi()) {
                if (languageSearch?.automatic == true) stopLanguageSearch()
                stopComparisons()
            }
            race?.networkChanged()
        }
    }

    private fun postPosition(sample: JSONObject) =
        runCatching { requests.position(requireNotNull(token), sample) }
            .onFailure { trace.note("place", it.kind(), "status" to it.status()) }.getOrThrow()

    private fun retryPositions() {
        if (!revoked) retries.retry(history = {
            !revoked && requests.save("episodio-visto", requireNotNull(token), it)
        }) {
            check(!revoked && !elsewhere)
            postPosition(it)
        }
    }

    /** [kept]: the title on the screen stays there. [confirmed]: a phone's title over whatever is on (#4921). */
    private fun replace(
        current: LivePlayer, film: String, item: JSONObject?, kept: () -> Unit = {}, confirmed: Boolean = false,
        start: () -> Unit = { beginTitle(film, item) },
    ) {
        val offer = incoming
        if (replacing) return kept()
        // A play that saves nothing has nothing to save before the next title.
        if (checkpoint == null && (confirmed || unsaved || coming != null)) return start()
        if (checkpoint == null) {
            incoming = null
            report()
            return kept()
        }
        val request = ++resolution
        replacing = true
        // The save waits behind what the worker looks for, which nobody wants by now.
        if (confirmed) cancelOpening()
        val resume = current.isPlaying
        pausedToSwap = resume
        if (resume) current.pause()
        report()
        checkpointPosition(false) { saved ->
            if (request != resolution || controls.player !== current) return@checkpointPosition
            replacing = false
            pausedToSwap = false
            // She already said yes: a place that did not save keeps its reason, and holds nothing.
            if ((saved || confirmed) && (offer == null || incoming === offer)) start()
            else {
                if (offer != null) incoming = null
                if (resume) current.start()
                // What it waited for ended with the request above.
                cancelPick()
                report()
                kept()
            }
        }
    }

    private fun castEpisode(frame: JSONObject): JSONObject? {
        if (!frame.has("episodeId")) return null
        val season = frame.getInt("season")
        val number = frame.getInt("episode")
        return JSONObject().put("episode", frame.getString("episodeId")).put("season", season)
            .put("number", number).put("title", "").put("code", "T${season}E$number")
    }

    /** The series of the last episode a phone sent, by its id: the phone sends no names (ADR 0014). */
    private var sentShow: Pair<String, String>? = null

    /** [entry]: what the server calls the episode [item] of [film]. */
    private fun nameSent(film: String, item: JSONObject, entry: JSONObject) {
        val name = entry.getString("title")
        sentShow = film to name
        entry.optJSONObject("item")?.let { item.put("title", it.optString("title")) }
        if (ended || titleId != film || episode?.id != item.getString("episode")) return
        filmTitle = name
        describeTitle()
    }

    /** Apart from the play, which does not wait for a name. */
    private fun readSentName(film: String, item: JSONObject) {
        val asked = JSONObject().put("household", original.getString("household"))
            .put("attendees", original.getJSONArray("attendees")).put("film", film).put("episodeId", item.getString("episode"))
        torrentWorker.execute {
            val entry = runCatching { requests.castTitle(requireNotNull(token), asked, null) }.getOrNull() ?: return@execute
            main.post { nameSent(film, item, entry) }
        }
    }

    private fun play(id: String, item: JSONObject? = session.optJSONObject("episode")?.takeIf { id == session.optString("film") }) {
        if (ended || replacing) return
        completedFilm = false
        val asked = startedBy ?: StartIntent(nextEpisode.trigger, SystemClock.elapsedRealtime())
        startedBy = null
        fun start() {
            startedBy = asked
            beginTitle(id, item)
        }
        val current = controls.player
        if (current != null) return replace(current, id, item, start = ::start)
        start()
    }

    private fun beginTitle(id: String, item: JSONObject?, place: Int? = null) {
        replacing = false
        dropPick()
        dropHanded()
        dropRescue()
        sentPlace = place
        pressed = if (countedIn) null else true
        countedIn = false
        uploadHeard()
        stopReading()
        stopImproving()
        watched = WatchedVideo()
        whole = WholePlay()
        toldMissed = false
        toldUnknown = false
        pictureStays = false
        refused.clear()
        tooLarge.clear()
        networkSpeed = null
        speedPlay = java.util.UUID.randomUUID().toString()
        cameFrom = null
        endMove()
        only = null
        behind = null
        stopMoves = 0
        backupRounds = 0
        startedAt = 0
        slowWatch = SlowFileWatch(hasLittleMemory())
        arrival = FilmArrival()
        slowKept = null
        returns = SlowReturns()
        comparisonWait = null
        fallWait = null
        sentNothing.clear()
        checkingPreparation = null
        checkedPreparation = false
        triedRestore = false
        afterSlow = null
        checkpoint?.let { previous ->
            worker.execute {
                if (revoked) return@execute
                previous.flush(::postPosition)
                retries.retire(previous)
            }
        }
        closePanels()
        trace = PlaybackTrace()
        operation = "start"
        if (id != titleId && (anime != null || pickedAudio == recalledAudio)) pickedAudio = null
        titleId = id
        prepareAudio(id, item)
        // A play the browser hands over comes with the voice she chose there.
        if (pickedAudio == null && session.optJSONObject("resume") == null) {
            recalledAudio = voiceKept(localProfile?.lastFile(chooser, item?.getString("episode") ?: id)?.voice)
            pickedAudio = recalledAudio
        }
        filmDetails = null
        playerDownload?.close()
        localFailed = false
        overlay.reset()
        filmTitle = if (item == null && isTelevision()) {
            (0 until films.length()).asSequence().map { films.getJSONObject(it) }
                .firstOrNull { it.getString("id") == id }?.getString("title")
        } else sentShow?.takeIf { item != null && it.first == id }?.second
        controls.prepared = null
        checkpoint = null
        coming = if (cameOnce) null else original.optJSONObject("fromTv")
        cameOnce = true
        unsaved = false
        settledFile = null
        playedShare = null
        failedFiles.clear()
        slowFiles.clear()
        adaptiveChange = false
        rises = RiseRetries()
        deferredUpgrades.clear()
        originalPlayed = false
        mayRise()
        listing = null
        takenBack = null
        blockedFiles.clear()
        shownQualities.clear()
        preparedFiles.clear()
        attemptedLinks = JSONArray()
        observations.clear()
        external = null
        resetAttempts()
        acceptedAudio = null
        pickedEarlier = pickedAudio != null
        language = playLanguage()
        stalls = 0
        recovering = false
        sourceNote = null
        loadingChoice = null
        played = null
        active = 0
        chosenSource = false
        fellBack = false
        choices = emptyList()
        recallQuality(id)
        episode = item?.let {
            EpisodePlayback(JSONObject(session.toString()).put("film", id).put("episode", it))
        }
        val captions = media?.askedCaption
        // [releaseTitle] sees the new title only: what looks for the time of a subtitle of this one ends here (#5457).
        media?.speechSync = null
        media = TitlePlayback(plan).also { playback ->
            ageRating?.let { card -> playback.captioned = { card.keepOff(it, playback.appearance) } }
            playback.volume = volumeOf(chooser, id)
            playback.yields = { picking?.trial != null || betterTrial != null }
            localProfile?.appearance(chooser)?.let { playback.appearance = it }
            captions?.let(playback::askCaptions)
            pickedAudio?.let(playback::speak)
        }
        showVolume()
        showQuality()
        describeTitle()
        outcomes.search()
        stages.start()
        slowStart.start()
        starts.begin(playedTitle(id), startedBy ?: StartIntent(StartTrigger.PLAY, SystemClock.elapsedRealtime()))
        startedBy = null
        endReplay()
        replayKey = keyOfPlay(id)
        // Continuar asks for the height that played, unless she keeps another for the title.
        val wanted = if (exact != null) 0 else session.optInt("resolution")
        if (!startReplay(id, wanted)) {
            keepEngine()
            resolve(id, 0, wanted.takeIf { it > 0 })
        } else {
            // The bytes it kept are the video ahead: they do not say that the network carries a heavier file.
            pictureStays = true
            // What comes after it, the play goes on to by itself.
            pressed = null
        }
        report()
        if (phone != null) playerDownload = downloads?.let { queue ->
            PlayerDownload(overlay, queue, worker, requireNotNull(token), session, id, item)
        }
    }

    private fun sourceFailure(response: JSONObject?, from: Int, choice: Int?) {
        recovering = false
        shownFailure = null
        val error = response?.optString("error")?.takeIf { it.isNotEmpty() }
        val status = response?.optInt("status") ?: 0
        val tried = deviceTried + (response?.optInt("tried") ?: 0)
        val recovery = PlaybackRecovery.resolver(
            error, episode = episode != null, from = from,
            tried = tried, others = choices.size > 1,
            onlyHers = onlyHers,
        )
        val broken = lastFailed.takeIf { error == "no_source" }
        val asks = response?.optJSONObject("asks")
        val notAired = response?.optJSONObject("notAired")?.takeIf { asks == null && deviceTried == 0 && choices.isEmpty() }
        val recordings = if (asks == null && notAired == null && error in FILE_FAILURES) recordingsLeft() else emptyList()
        val lost = lostBy
        lostBy = null
        // What the film did was told as it ended.
        if (lost != null) stages.drop()
        else if (broken != null) tellFailure(lastMedia.first, broken, lastMedia.second)
        // Refused on purpose, or a question: nothing broke.
        else if (asks == null && notAired == null && (recordings.isEmpty() || tried > 0) && error != "forbidden" && status !in ENDED_LOGIN && PlaybackRecovery.kind(error) !in REFUSALS)
            tellFailure(error ?: "app_error", null, status.takeIf { it > 0 })
        else stages.drop()
        stages.failed()
        slowStart.failed()
        if (asks != null && askLanguage(asks, lost)) return starts.asked()
        if (recordings.isNotEmpty()) {
            starts.failed(StartFailure.NO_SOURCE)
            return offerRecordings(recordings, tried, why = lost, retry = { retrySource(from, choice) })
        }
        if (lost != null) return fileActions(lost, "As tentativas automáticas terminaram.")
        if (notAired != null) starts.asked() else starts.failed(startFailure(error, broke = broken != null))
        if (notAired != null) return offerLastAired(notAired) { retrySource(from, choice) }
        if (error == "no_source") {
            if (choices.isNotEmpty()) return fileActions(recovery.message)
            offerAutomatic()
        }
        loading.message(when (error) {
            // The torrent engine is this app's: the web has its own torrent hand-off.
            "torrent_only" -> "Sem debrid na Casa, este título toca por torrent, e esta versão do app não reproduz torrents."
            "engine_unavailable" -> "Não foi possível iniciar o torrent neste aparelho."
            else -> recovery.message
        })
        offerSearchDetails()
        if (error == "file_restricted") {
            external = null
            sourceAction(failed = true)
            loading.action.text = "Voltar"
            loadingChoice = Pair({ finish() }, null)
            return
        }
        if (recovery.actions == listOf("retry")) {
            sourceAction(failed = true)
            loading.action.text = PlaybackRecovery.LABELS.getValue("retry")
            loadingChoice = Pair({ retrySource(from, choice) }, null)
            return
        }
        // The step that leaves the player comes first, then the same request again, as the web offers it (#2171).
        val step = recovery.actions.firstOrNull { it in LEAVING } ?: return sourceAction(failed = true)
        val leave = leaving(step) ?: return sourceAction(failed = true)
        loadingChoice = Pair(leave, ::retrySource)
        loading.offer(PlaybackRecovery.LABELS.getValue(step), PlaybackRecovery.LABELS.getValue("retry"))
        focusAction()
    }

    /** What the server last said of the title's files, with or without one to play. */
    private var listing: JSONArray? = null

    /** The gravações de cinema she may pick, once no copy is left to try (#4331). */
    private fun recordingsLeft(): List<SourceDetail> {
        val failed = failedFiles + blockedFiles + preparingFiles + laterFiles
        // A copy that stopped here is none to go on with either.
        return recordingsLeft(SourceDetail.list(listing).filter { it.fileId !in failed && (it.camera || it.fileId !in stoppedHere) })
    }

    /** Only [recordings] are left: none plays by itself, and each has its button. */
    private fun offerRecordings(recordings: List<SourceDetail>, tried: Int, why: String? = null, retry: () -> Unit) {
        active = 0
        val message = why?.let(PlaybackRecovery::onlyRecordings) ?: PlaybackRecovery.resolver("camera_only", episode = episode != null, tried = tried).message
        loadingChoice = Pair({}, retry)
        loading.ask(message, recordings.take(MOST_RECORDINGS).map { sourceSummary(it) to { playRecording(it.next) } },
            PlaybackRecovery.LABELS.getValue("retry"))
        focusAction()
        report()
    }

    private fun playRecording(number: Int) {
        if (ended || revoked) return
        loadingChoice = null
        starts.again(StartTrigger.FILE_CONFIRMED)
        chose()
        resolve(titleId, number - 1, manual = true)
    }

    /** The Episódio has not aired (#4920): the server says so, and names the last one that did. */
    private fun offerLastAired(notAired: JSONObject, retry: () -> Unit) {
        val message = notAired.getString("message")
        val again = PlaybackRecovery.LABELS.getValue("retry")
        val last = notAired.optJSONObject("last")
        if (last == null) {
            loading.message(message)
            sourceAction(failed = true)
            loading.action.text = again
            loadingChoice = Pair(retry, null)
            return
        }
        loadingChoice = Pair({}, retry)
        loading.ask(message, listOf(last.getString("label") to { play(titleId, last) }), again)
        focusAction()
        report()
    }

    /** A next step the app carries out: the profile's playback settings, the Casa, the login or the Termos de
     * reprodução of who played (#2611), which the app asks with the play's Casa and attendees. */
    private fun leaving(step: String): (() -> Unit)? =
        if (casting != null) null else if (step == "settings") playbackSettings()
        else PlaybackSettingsLink.recover?.let { recover -> {
            recover(if (step == "terms") "terms " + playedBy() else step)
            finish()
        } }

    private fun playedBy() = JSONObject().put("household", session.getString("household"))
        .put("attendees", session.getJSONArray("attendees")).toString()

    private fun retrySource() = retrySource(0, null)

    private fun retrySource(from: Int, choice: Int?) {
        operation = "retry"
        pressed = true
        val stopped = stoppedHere.toSet()
        resetAttempts()
        setAside += stopped
        // The slow ones play too, when nothing else does.
        comeBack = stopped + slowFiles
        language = playLanguage()
        stalls = 0
        outcomes.search()
        stages.start()
        slowStart.start()
        starts.again(StartTrigger.PLAY)
        resolve(titleId, from, choice)
    }

    private val lastPlays by lazy { LastPlays(LastPlays.folder(cacheDir)) }
    /** What the title in play is kept under in [lastPlays]; none in a play for another household. */
    private var replayKey: String? = null

    private fun keyOfPlay(id: String): String? = if (handoff != null || casting != null) null else LastPlays.key(
        token, chooser, session.getString("household"), session.getJSONArray("attendees"), id, episode?.id,
        preferences, ceiling)

    /**
     * A play that started from what the device kept (#2846), until both the server and the engine
     * answered: from then on it is a play like any other.
     */
    private inner class Replay(
        val key: String, val last: LastPlays.Play,
        /** None for a link: the player waits on the network, as in any play of one. */
        val address: EngineAddress?,
        /** The engine's own address of the file, once it opened it, and what waits for it; a link is its own. */
        var url: String? = null,
    ) {
        val waiting = mutableListOf<(String) -> Unit>()
        var confirmed = false
        var ticks = 0
        val since = SystemClock.elapsedRealtime()
        /** Half seconds it has waited, before the first frame, for a byte the device lacks. */
        var waits = 0
        /** The player went back to the whole frame before the saved place. */
        var aligned = false
        /** Opens the torrent, once: starting the engine beside the first frame would hold that back. */
        var connect: (() -> Unit)? = null

        fun open() {
            val run = connect ?: return
            connect = null
            run()
        }

        fun settle() {
            if (confirmed && url != null && replay === this) replay = null
        }
    }
    @Volatile private var replay: Replay? = null

    /** What the player on screen reads through, for as long as it lives. */
    private var replayAddress: EngineAddress? = null

    private fun endReplay() {
        // Closed for good, or another way in: the engine may no longer wait for a frame.
        if (replay?.connect != null) keepEngine()
        replay = null
    }

    /**
     * Starts the title [id] from the bytes its last play left on the device, at the place it stopped,
     * with the server and the engine asked meanwhile, as Stremio opens the stream it stored. False when
     * nothing kept serves this play: another quality or file was chosen, or the bytes are gone. [alone]: the server
     * does not answer.
     */
    private fun startReplay(id: String, wanted: Int, alone: Boolean = false): Boolean {
        withoutHers = false
        val key = replayKey ?: return false
        if (handedOver != null || sentPlace != null) return false
        val last = lastPlays.of(key) ?: return false
        val data = last.source
        val file = data.getString("fileId")
        val before = localProfile?.lastFile(chooser, playedTitle(id))
        if (before?.file != file || pickedAudio != null && !before.playedIn(pickedAudio) || !language.accepts(data)) return false
        // Only the one she picked itself plays again: not one that played by itself before #4331, nor for its language.
        if (!before.byHand && isRecording(data)) return false
        if (!acceptsHeight(data) || !before.picked && !answersQuality(data)) return false
        // In another language, or set aside for hers, the files in hers go first (#2705, #5256): the server is asked, and
        // only without its answer does this one start.
        withoutHers = !before.picked && !alone && othersMayHaveHers(data)
        if (withoutHers) return false
        if (wanted > 0 && playingResolution(data, data.getInt("next")) != wanted) return false
        if (availableCopy(resolverBody(id, 0, null, false, emptySet())) != null) return false
        val torrent = data.optJSONObject("torrent") ?: return startLink(id, key, last)
        val engine = torrentEngine ?: return false
        val hash = torrent.getString("infoHash").lowercase()
        val index = data.getInt("engineFile")
        val kept = data.optString("keptUnder").takeIf { it.isNotBlank() }
        if (kept == null && phone != null) return false
        if (!VideoCache.keeps(this, kept ?: "$hash/$index")) return false
        val address = EngineAddress(hash, index)
        val self = Replay(key, last, address)
        clearFor(last)
        val video = if (phone == null) null else
            VideoCache.phone(this, address.url, "", torrent = true, keptUnder = kept)
        val source = parseSource(data.put("url", address.url)).copy(video = video)
        replay = self
        replayAddress = address
        load(id, source, null)
        fun gone() = ended || replayAddress !== address
        self.connect = {
            keepEngine()
            openInEngine(engine, data, torrent, ::gone, { opening = it }) { opened ->
                if (gone()) return@openInEngine false
                opened.onSuccess {
                    val url = it.getString("url")
                    address.give(url)
                    self.url = url
                    self.waiting.forEach { run -> run(url) }
                    self.settle()
                }.onFailure {
                    address.fail(it)
                    if (replay === self) leaveReplay(id, dead = true)
                }
                opened.isSuccess
            }
        }
        confirmReplay(id, self)
        return true
    }

    /** What the device kept of the title waits for the server's answer: it is in another language than hers. */
    private var withoutHers = false

    /**
     * Whether the file kept lacks hers, by what it says or by what an earlier play read of it ([SetAsideFiles]), and
     * another file of the title may have it. Only the list kept with it can say that none does: a file to download, or
     * one that names no language, still may. With "Só estes", one that has none of hers never starts by itself.
     */
    private fun othersMayHaveHers(data: JSONObject): Boolean {
        val originals = data.optJSONArray("originalAudio").strings()
        val wanted = language.preferred ?: originals.firstOrNull { language.spokenBy(data.optJSONArray("sourceDetails"), it) }
            ?: originals.firstOrNull()
        val hers = language.orderWith(originals)
        val needed = wanted?.let(::listOf) ?: if (onlyHers) hers else return false
        val kept = runCatching { parseSource(data) }.getOrNull() ?: return false
        val title = playedTitle(titleId)
        store.setAside.listed(title, data)
        val aside = if (exact?.anyAudio == true) emptySet() else store.setAside.ofAll(title, needed)
        val file = data.optString("fileId")
        if (file in aside) {
            val may = onlyHers && file in store.setAside.ofAll(title, hers) || othersMayHave(data, needed, aside)
            // The first request says which language it looks for, and leaves this file out.
            if (may) learnLanguage(data, told = false)
            return may
        }
        return wanted != null && !kept.guessedAudio && kept.lacks(wanted) && othersMayHave(data, needed, aside)
    }

    /** Whether a file of the list kept with [data], but it and those [aside], may have one of the languages [needed]. */
    private fun othersMayHave(data: JSONObject, needed: List<String>, aside: Set<String>): Boolean {
        val listed = SourceDetail.list(data.optJSONArray("sourceDetails"))
        // An addon had still to answer.
        return listed.isEmpty() || data.optBoolean("more") || listed.any {
            it.fileId != data.optString("fileId") && it.fileId !in aside && !it.unplayable && (it.resolution ?: 0) <= ceiling &&
                (it.audio.none(::namesLanguage) || it.ambiguousAudio || it.assumedAudio || needed.any { code -> speaksLanguage(JSONArray(it.audio), code) })
        }
    }

    /** Whether the file kept is of the quality she picked, in her language: a play that ended in another one starts from it no more. */
    private fun answersQuality(data: JSONObject): Boolean {
        val asked = exact ?: return true
        val audio = data.optJSONArray("audio")
        return playingResolution(data, data.getInt("next")) == asked.height &&
            (audio == null || language.preferred?.let { speaksLanguage(audio, it) } != false)
    }

    /**
     * The same from a Real-Debrid link (#2889): it answers for days, so the player opens it at the
     * saved place while the server is asked. One that no longer does is searched for as before. What the
     * device kept of the file (#3612) plays without waiting for it.
     */
    private fun startLink(id: String, key: String, last: LastPlays.Play): Boolean {
        val kept = runCatching { parseSource(last.source) }.getOrNull() ?: return false
        val reads = beginReads(last.source)
        val headers = linkHeaders(last.source, token)
        val under = last.source.optString("keptUnder").takeIf { it.isNotBlank() && VideoCache.keeps(this, it) }
        val video = if (headers != null) VideoCache.linked(this, headers)
            else if (under != null) VideoCache.phone(this, kept.url, "", keptUnder = under, trace = trace, reads = reads)
            else openingBytes(kept.url, last.source, reads)?.let {
                VideoCache.phone(this, kept.url, key, opening = it, fileId = last.source.getString("fileId"), trace = trace)
            }
        val source = kept.copy(video = video)
        val self = Replay(key, last, null, source.url)
        self.connect = ::keepEngine
        clearFor(last)
        replay = self
        load(id, source, null)
        confirmReplay(id, self)
        return true
    }

    /** Leaves the stage to [last], at the place it stopped. */
    private fun clearFor(last: LastPlays.Play) {
        // Its tracks may be read before the server answers.
        learnLanguage(last.source, told = false)
        last.delay?.let { last.source.optJSONObject("subtitleFile")?.put("delay", it) }
        race?.cancel()
        stopLanguageSearch()
        ++resolution
        showTransport()
        stopSource()
        if (coming != null) handOver() else media?.restore(last.position)
    }

    /** The server says whether this play may go on, and what the player shows around it. */
    private fun confirmReplay(id: String, self: Replay) {
        val body = describing(resolverBody(id, 0, null, false, emptySet()))
        requestSource(body) { response ->
            if (replay !== self) return@requestSource
            if ((response?.optInt("status") ?: 0) in REFUSED) {
                lastPlays.forget(self.key)
                endReplay()
                stopSource()
                releaseTorrents(keep = null)
                exhausted = true
                report()
                return@requestSource sourceFailure(response, 0, null)
            }
            val playing = playingSource ?: return@requestSource
            val same = response != null && (response.has("torrent") || response.has("url")) &&
                response.has("torrent") == playing.data.has("torrent") &&
                response.optString("fileId") == playing.data.optString("fileId")
            if (response == null || checkpoint == null || response.optString("error").startsWith("network_")) {
                // Without the server the film goes on; its position waits on the device.
                main.postDelayed({ if (!ended && replay === self) confirmReplay(id, self) }, CONFIRM_AGAIN_MS)
                return@requestSource
            }
            // From here on its tracks are looked at as those of any other file.
            learnLanguage(response, told = false)
            self.confirmed = true
            if (same) {
                val fresh = JSONObject(response.toString())
                // What the device still lacks comes from the new link, and so does the next play.
                if (response.has("url")) playing.video?.link = response.getString("url")
                for (name in OF_THE_FILE) fresh.put(name, playing.data.opt(name))
                // Not asked again once the player knows them; the next play starts without them.
                for (name in OF_THE_TITLE) if (!fresh.has(name)) fresh.put(name, playing.data.opt(name))
                val source = runCatching { parseSource(fresh) }.getOrNull()?.copy(video = playing.video, lookup = playing.lookup)
                if (source != null) {
                    choices = source.choices
                    playingSource = source
                    if (controls.prepared != null) show(id, source)
                    keepReplay(source)
                    refreshSubtitles(self.key, source, body)
                    // The saved link is already in Media3. Adopt it only after the server confirms the file.
                    // A film that has its picture keeps it. The answer may bring another link of a file she picked.
                    val picked = isPicked(source) || isByHand(source)
                    if (!picked && self.address == null && automaticDirect(body) && startTap != null &&
                        (if (episode == null) controls.prepared == null
                            else (controls.prepared?.currentPosition ?: openingPosition) <= openingPosition)) {
                        self.settle()
                        // While buffering, show() has not asked for the remaining files yet.
                        if (controls.prepared == null && fresh.optBoolean("more")) lateFiles.ask(id)
                        raceFiles(id, fresh, null, { resolve(id, source.next) }, {}, first = fresh.getString("fileId"),
                            direct = DirectOpening.Playing(source, self.since))
                    }
                }
            // The server would play another file now: the next play asks it first.
            } else lastPlays.forget(self.key)
            self.settle()
        }
    }

    /** What the device kept did not play, or its torrent is gone: the title plays as on a first time. */
    private fun leaveReplay(id: String, dead: Boolean) {
        val self = replay ?: return
        lastPlays.forget(self.key)
        playingSource?.let {
            testLink(it)
            if (dead) rememberFailure(it.data)
        }
        if (dead && controls.prepared != null) leftByItself(played = true)
        trace.note("recovery", "new_search")
        remember()
        pictureStays = stops.ms > 0
        endReplay()
        fileStart.because("new_search")
        stopSource()
        outcomes.search()
        resolve(id, 0)
    }

    /** The place the server has is followed when another device left it there. */
    private fun followPosition(self: Replay, server: Int) {
        val player = titleView?.player ?: return
        if (kotlin.math.abs(server - self.last.synced) <= 1000 || kotlin.math.abs(server - player.currentPosition) <= 15_000) return
        media?.restore(server)
        player.seekTo(server.toLong())
    }

    /** The answer that [source] was opened from. The link itself: the engine's relay of it ends with its player. */
    private fun asAnswered(source: Source) = JSONObject(source.data.toString()).apply {
        if (!has("torrent")) put("url", source.video?.link ?: source.direct ?: source.url)
        ASKED_KEYS.forEach(::remove)
        remove("direct")
        remove("relay")
    }

    /** Keeps [source] for the title's next play: a torrent the server chose for this one, or a link. */
    private fun keepReplay(source: Source) {
        val key = replayKey ?: return
        if (source.local || source.data.optString("fileId").isBlank()) return
        if (source.data.optJSONObject("torrent") == null) {
            val link = asAnswered(source).put("keptUnder", source.video?.key)
            return torrentWorker.execute { lastPlays.save(key, link) }
        }
        val index = source.url.toHttpUrlOrNull()?.pathSegments?.lastOrNull()?.toIntOrNull() ?: return
        val data = JSONObject(source.data.toString()).put("engineFile", index).put("keptUnder", source.video?.key)
        ASKED_KEYS.forEach(data::remove)
        torrentWorker.execute { lastPlays.save(key, data) }
    }

    /** Writes where the title is, for its next play; read now, written when called. */
    private fun place(): (() -> Unit)? {
        val key = replayKey ?: return null
        val at = controls.player?.currentPosition ?: return null
        val saving = checkpoint
        val delay = media?.subtitleDelayMs
        val before = replay?.last?.synced
        return { lastPlays.moved(key, at, saving?.position ?: before ?: -1, delay) }
    }

    /** The next play begins with the times that this one confirmed (#5463). */
    private fun keepTimes(playback: TitlePlayback, source: Source) {
        val playing = playingSource?.takeIf { it.data === source.data || it.data.optString("fileId") == source.data.optString("fileId") } ?: return
        if (ended || media !== playback || playing.local) return
        val list = ExternalSubtitle.list(playing.data.optJSONArray("subtitles"))
        playing.data.put("subtitles", JSONArray(playback.timed(list).map { it.json() }))
        // Until it plays, it is kept as it starts.
        if (controls.prepared != null) keepReplay(playing)
    }

    /** The subtitles may be newer than the ones kept: they are looked up again, for the next play and the times this one lacks. */
    private fun refreshSubtitles(key: String, source: Source, body: JSONObject) {
        val profile = session.optJSONObject("playbackProfile")
        val wanted = profile?.optString("subtitleLanguage").orEmpty()
        val device = token ?: return
        if (wanted.isBlank()) return
        val reads = sourceReads[source.lookup]
        val asking = subtitleRequest(body, profile, source.data).put("liveSpeech", true)
        whenOpen { url ->
            torrentWorker.execute {
                val found = lookUpSubtitles(device, asking, url, wanted, source.video, reads)
                if (found.subtitles.isEmpty()) return@execute
                main.post {
                    val playback = media
                    val playing = playingSource
                    if (ended || reads?.cancelled == true || replayKey != key || playback == null || playing == null ||
                        playing.data.optString("fileId") != source.data.optString("fileId")) return@post
                    val without = playback.subtitles.none { !it.asked }
                    playing.data.put("subtitles", JSONArray(playback.timed(found.subtitles).map { it.json() }))
                    found.file?.let { playing.data.put("subtitleFile", it.json()) }
                    keepReplay(playing)
                    val player = titleView?.player
                    // It was kept before they had come.
                    if (without && player != null) {
                        playback.attachSubtitles(player, playing.subtitles + playback.subtitles, main, torrentWorker, requests::webVtt, playing.said)
                        return@post refreshPanels()
                    }
                    playback.takeTimes(found.subtitles) { if (picking == null) overlay.tellPick(switchNotice(Switch.Synced)) }
                }
            }
        }
    }

    /** Runs [run] with the address the engine serves the file in play at: now, or once it opened it. */
    private fun whenOpen(run: (String) -> Unit) {
        val self = replay
        val url = if (self == null) playingSource?.url else self.url
        if (url != null) run(url) else self?.waiting?.add(run)
    }

    /** The play goes on without the file of [data], which the player left for [reason]. */
    private fun rememberFailure(data: JSONObject, reason: String = lastMedia.first) {
        val fileId = data.optString("fileId")
        if (fileId.isNotBlank()) (if (lostMedia(reason)) setAside else failedFiles).add(fileId)
        // It is more than slow by now.
        if (!lostMedia(reason)) slowFiles.remove(fileId)
        if (fileId in setAside) stoppedHere.add(fileId)
        playedLinks.remove(fileId)
        data.optJSONObject("torrent")?.optString("infoHash")?.lowercase()?.takeIf { it == playedWell }?.let { hash ->
            playedWell = null
            torrentEngine?.forget(hash)
        }
        val link = data.optString("linkId")
        if (link.isNotBlank() && (0 until attemptedLinks.length()).none { attemptedLinks.optString(it) == link })
            attemptedLinks.put(link)
    }

    /** The server did not open [file], for [reason]: one it still prepares, or was slow with, is only left for later, as
     * on the web. */
    private fun learnFile(file: String, reason: String) {
        when (reason) {
            "preparing" -> {
                preparingFiles.add(file)
                preparedFiles.add(file)
            }
            "file_stalled" -> setAside.add(file)
            else -> failedFiles.add(file)
        }
        if (reason == "file_restricted") blockedFiles.add(file)
    }

    /** The same of a file that got ready beside others: one that the debrid downloads is left out of nothing, as the
     * server's own step waits for it (#4669). Whether it is one. */
    private fun learnRaced(file: String, error: Throwable): Boolean {
        val code = (error as? AlternativeFailure)?.code.orEmpty()
        if (code != "preparing") learnFile(file, code) else preparedFiles.add(file)
        return code == "preparing"
    }

    /** The file her press covers: `true` until the first answer names one, and then its id, for as long as it is waited
     * for (#4669). The files the play goes on to by itself are none that she pressed for. */
    private var pressed: Any? = null
    /** The title on its way is the next episode, which the countdown started. */
    private var countedIn = false

    /** What comes after the film in play is not worth a download (#4669): this pick leaves it out. */
    private fun skipDownloads() {
        val now = picking?.takeIf { it.pick.kind == PickKind.QUALITY } ?: return
        val film = prepared?.takeIf { controls.prepared != null } ?: return
        now.skipped += SourceDetail.list(film.data.optJSONArray("sourceDetails"))
            .filter { it.toFetch && it.wellKnown && !replacesFilm(it) }.mapNotNull { it.fileId }
    }

    /**
     * The debrid downloads the file that comes next, as [look] says: [again] looks once more in a moment, for as long as
     * it takes. Once nobody can tell how that goes, a film stays, and with none on the screen she says whether it looks
     * [again] or asks for what comes [after] (#4669). [holds]: the screen stays on meanwhile.
     */
    private fun waitFor(look: Preparing, first: Boolean, holds: Boolean, again: () -> Unit, after: () -> Unit) {
        // From here the wait is the debrid's.
        stages.drop()
        slowStart.drop()
        look.file?.let(preparedFiles::add)
        if (look.unsure) picking?.clock?.go() else picking?.clock?.hold()
        val now = picking?.takeIf { controls.prepared != null }
        if (now != null && look.unknown) return failPick("preparing", why = UNKNOWN_PREPARATION)
        if (now == null && look.unknown) return askPreparation(again, after)
        if (now != null) {
            val note = preparingNote(if (playingNow) WaitsOver.PLAYING else WaitsOver.PAUSED, episode != null)
            if (pickSaid != note) {
                tellPick(now, note, stays = true)
                report()
            }
        } else if (first) sayWait()
        else loading.note(preparingNote(WaitsOver.STARTS, episode != null))
        // Nobody touches the device meanwhile, and the title is to start on a screen that is on.
        if (now != null) overlay.holdScreen(holds) else loading.keepScreenOn = holds
        main.postDelayed(again, LOOK_MS)
    }

    /** Nothing that is prepared is shown any more: the screen turns off when the device says so (#4669). */
    private fun letScreenGo() {
        loading.keepScreenOn = false
        overlay.holdScreen(false)
    }

    private fun sayWait() {
        loading.search(preparingNote(WaitsOver.STARTS, episode != null))
        waitActions()
    }

    /** Nobody can tell how the download goes: she looks again, cancels, or asks for what comes after it, in any language
     * that may play (#4669). */
    private fun askPreparation(again: () -> Unit, after: () -> Unit) {
        starts.asked()
        fun answer(then: () -> Unit) = {
            starts.answered()
            loadingChoice = null
            pressed = true
            then()
        }
        loadingChoice = Pair({}, {
            ++resolution
            finish()
        })
        loading.ask(UNKNOWN_PREPARATION, listOf(
            PREPARATION_AGAIN to answer { sayWait(); again() },
            PREPARATION_NEXT to answer(after),
        ), "Cancelar")
        focusAction()
        report()
    }

    private fun resolve(id: String, from: Int, choice: Int? = null, manual: Boolean = false) {
        qualityOffer?.dismiss()
        qualityOffer = null
        // The one she tapped, by its id: her quality and language number the files, and they may have changed since the
        // list on screen (#3653).
        val tapped = if (!manual) null
            else SourceDetail.list(prepared?.data?.optJSONArray("sourceDetails") ?: listing).find { it.next == from + 1 }?.fileId
        endReplay()
        letScreenGo()
        race?.cancel()
        dropSlow()
        dropHanded()
        picking?.let {
            endTrial(it)
            it.file = null
        }
        stopLanguageSearch()
        stopImproving()
        cameFrom = null
        if (manual) pictureStays = true
        if (ended) return
        shownFailure = null
        if (manual) {
            resetAttempts()
            outcomes.search()
            inPicksPlace = null
        }
        if (manual && controls.prepared == null) {
            stages.pick()
            slowStart.pick()
        }
        nextEpisode.clear()
        val request = ++resolution
        val phone = phone
        // Searched for once already, it only comes back if she asked for this one: else a file that fails each time it opens
        // would be searched for without end. What gets here so is a film back from a search whose decoder breaks while a file
        // in the place of a slow one is open beside it: [ofTheDevice] keeps it, as that says nothing of its file. A pick of
        // hers clears [searched], and only the player's own change with two real decoders does it, so no test runs it.
        if (controls.prepared == null) only?.let {
            if (manual || it.source.data.optString("fileId") !in searched) leaveBehind(it.source) else only = null
        }
        loading.action.visibility = View.GONE
        if (controls.prepared == null) {
            showTransport()
            stopSource()
            loading.search(attemptNote())
            cancelAction()
        }
        skipDownloads()
        // What the last list says is refused is not asked for: the debrid would download it first.
        if (!manual) listing?.let { leavesVoices(JSONObject().put("sourceDetails", it)) }
        var excluded = if (manual) emptySet() else leftOut()
        val body = describing(resolverBody(id, from, choice, manual, excluded))
        if (tapped != null) body.put("expectedFile", tapped)
        /**
         * Her language ran out: the list is refreshed once for it, or any language plays (#2607). Then the files left
         * out for lacking it have their turn (#4865).
         */
        fun ranOut(): Boolean {
            if (manual) return false
            // In the same language still.
            if (rise()) {
                resolve(id, 0, choice)
                return true
            }
            if (picking == null && silent.isNotEmpty()) {
                otherVoices -= silent
                silent.clear()
                silentsTurn = true
                remaining = Int.MAX_VALUE
                resolve(id, 0, choice)
                return true
            }
            if (picking == null && nextVoice()) {
                resolve(id, 0, choice)
                return true
            }
            // The voice she picked before a quality is the only one.
            if ((originalVoice != null || heldVoice != null || pinnedHeight != null) && !picksVoice) return false
            if (body.has("requestedAudio")) {
                if (language.ranOut()) refreshLanguage(id, from, choice) else otherLanguage(id, from, choice)
                return true
            }
            if (!takeBack()) return false
            resolve(id, 0, choice)
            return true
        }
        /** Leaves [answer] out for its voice, and the next file has its turn. False when none is left. */
        fun passOver(answer: JSONObject, turn: VoiceTurn): Boolean {
            val file = answer.optString("fileId")
            val next = answer.optInt("next")
            if (exact?.fixed != false && turn != VoiceTurn.SILENT || manual || (if (file.isBlank()) next <= from else !leaveVoice(file, turn))) return false
            if (!leavesVoices(answer)) return ranOut()
            if (remaining <= 0) return ranOut()
            resolve(id, next, choice)
            return true
        }
        fun accept(answer: JSONObject?, video: VideoCache.Phone? = null) {
            val opened = answer?.let { runCatching { parseSource(it).copy(video = video, manual = manual) }.getOrNull() }
            val waits = !manual && opened != null && silentTurn(opened.data) == VoiceTurn.SILENT
            val answersQuality = opened == null || picking != null && controls.prepared != null || !waits && opened.keepsQuality()
            if (!answersQuality) {
                opened?.torrent?.let(::closeTorrent)
                if (answer != null && opened != null && passOver(answer, turnOf(opened))) return
            }
            // With no other, it is as with no file: Automática is offered.
            val response = if (answersQuality) answer else JSONObject().put("error", "no_source")
            val source = opened?.takeIf { answersQuality && (manual || answersVoice(it)) }
                ?.takeIf {
                    val file = it.data.optString("fileId")
                    if (tapped != null && file.isNotBlank()) file == tapped
                    else if (excluded.isEmpty() || file.isBlank()) it.next > from else file !in excluded
                }
            if (source != null) {
                remember()
                source.data.optJSONArray("rejectedFiles")?.let { files ->
                    for (i in 0 until files.length()) failedFiles.add(files.getString(i))
                }
                deviceTried += answer?.optInt("skipped") ?: 0
                if (picking != null && controls.prepared != null) tryBeside(id, source)
                else {
                    fileStart.because(if (manual) "picked" else "next_file")
                    load(id, source, if (controls.prepared != null) prepared else null)
                }
            } else {
                // Another file than the one asked for is none.
                val another = tapped != null && !response?.optString("fileId").isNullOrBlank()
                if (picking != null) failPick(if (response == null) "app_error" else response.optString("error").ifEmpty { "no_source" },
                    response?.optInt("status")?.takeIf { it > 0 }, if (another) PickEnding.LEFT_LIST else PickEnding.NOTHING_FOUND)
                else if (controls.prepared == null) {
                    // The answer has no file to try, and the ones left for last had no turn yet (#4865).
                    if (response?.optString("error") in FILE_FAILURES && untried.isNotEmpty() && ranOut()) return
                    if (choice != null && response?.optString("error") == "no_source") {
                        remaining = Int.MAX_VALUE
                        return resolve(id, 0)
                    }
                    if (comeBack.isNotEmpty() && response?.optString("error") == "no_source") {
                        setAside -= comeBack
                        failedFiles -= comeBack.intersect(slowFiles)
                        slowFiles -= comeBack
                        comeBack = emptySet()
                        attemptedLinks = JSONArray()
                        remaining = Int.MAX_VALUE
                        return resolve(id, 0)
                    }
                    if (hasLastTurn() && response?.optString("error") in FILE_FAILURES) {
                        otherVoices -= forLast
                        lastTurn = true
                        remaining = Int.MAX_VALUE
                        return resolve(id, 0)
                    }
                    if (returnsToFilm(response)) return
                    active = 0
                    exhausted = true
                    report()
                    sourceFailure(response, from, choice)
                } else {
                    unavailable()
                    sourceAction(failed = false)
                }
            }
        }
        fun current() = !ended && request == resolution
        val looks = Looks()
        lateinit var ask: () -> Unit
        /** The same again, less what the looks said of other files. */
        fun lookAgain() {
            if (!current()) return
            if (!manual) {
                excluded = leftOut()
                body.put("failedFiles", JSONArray(excluded)).put("links", attemptedLinks)
            }
            ask()
        }
        /** Whether [response] says that the file is waited for: nothing else has its turn meanwhile. */
        fun waits(response: JSONObject?): Boolean {
            val look = lookOf(response)
            val unanswered = isUnanswered(response)
            if (look != null || !unanswered) pressed = pressed?.let { look?.file }
            val first = !looks.waiting
            val said = looks.after(look, unanswered)
            if (said == null) {
                // The file that got ready opens with the screen on; anything else is a search again.
                if (response?.has("url") != true) letScreenGo()
                picking?.clock?.go()
                return false
            }
            waitFor(said, first, looks.holds, ::lookAgain) {
                said.file?.let(preparingFiles::add)
                looks.end()
                loading.search(attemptNote())
                waitActions()
                lookAgain()
            }
            return true
        }
        if (from == 0 && choice == null && !manual) linkFor(body)?.let {
            trace.note("pick", "kept_link")
            pressed = null
            return prepare(it, body, ::current, ::accept)
        }
        ask = { picking?.asks(); requestSource(body.apply {
            put("pressed", pressed)
            looks.asks()
            once = looks.waiting
        }) { response ->
            if (!current()) return@requestSource
            picking?.hears(response)
            // From here on the play is the server's: what was kept takes no later pick's place.
            if (!isUnanswered(response)) withoutHers = false
            response?.optJSONArray("sourceDetails")?.let { listing = it }
            if (response?.opt("local") === localSource) {
                val file = availableCopy(body)
                if (file == null) {
                    localFailed = true
                    resolve(id, 0)
                } else {
                    load(id, Source(response, file.absolutePath, 0, emptyList(), local = true), null)
                }
                return@requestSource
            }
            if (response?.has("error") == false) stages.mark("list")
            response?.let { learnLanguage(it) }
            response?.let { listed(id, it) }
            // They are looked for while the first files are still being tried (#3359).
            if (response?.optBoolean("more") == true) lateFiles.ask(id)
            // The server answers with a file nobody knew the title had until now: it is not opened either (#4865).
            // Nor is it waited for while the debrid downloads it (#4669).
            val named = response?.optString("fileId")?.ifBlank { null } ?: lookOf(response)?.file
            if (response != null && !manual && named != null && named !in excluded && named in lacking + leftAbove) {
                val next = (response.optJSONObject("advance") ?: response).getInt("next")
                val step = { resolve(id, next, choice) }
                raceFiles(id, response, next, step, first = fileOfShow(response))
                return@requestSource
            }
            if (response != null && (response.has("advance") || response.has("url") || response.has("torrent")))
                language.offered(body.has("requestedAudio"), response.optJSONArray("audio"))
            response?.optJSONObject("failures")?.let { failures ->
                val waited = lookOf(response)?.file
                for (file in failures.keys()) {
                    if (file != waited) learnFile(file, failures.optString(file))
                }
                if (response.has("advance")) deviceTried += failures.length()
            }
            // One that would be refused is not waited for either.
            val look = lookOf(response)?.file?.takeIf { !manual && it !in excluded }
            response?.optJSONObject("advance")?.takeIf { look != null }?.let { advance ->
                val file = listing?.let { list -> (0 until list.length()).map(list::getJSONObject).find { it.optString("fileId") == look } }
                if (file == null || file.optBoolean("assumedAudio") || file.optBoolean("ambiguousAudio")) return@let
                val turn = listedTurn(file)
                if (turn == VoiceTurn.NOW) return@let
                if (!passOver(JSONObject(advance.toString()).put("sourceDetails", listing), turn)) accept(JSONObject().put("error", "no_source"))
                return@requestSource
            }
            if (waits(response)) return@requestSource
            // With no answer her last file plays, in whichever language it is.
            if (withoutHers && isUnanswered(response) && startReplay(id, choice ?: 0, alone = true)) {
                pictureStays = true
                pressed = null
                return@requestSource
            }
            val advance = response?.optJSONObject("advance")
            if (advance != null) {
                val file = advance.optString("fileId")
                val reason = advance.optString("reason")
                if (file.isNotBlank()) learnFile(file, if (advance.optBoolean("slow")) "file_stalled" else reason)
                if (manual || file.isBlank() || file in excluded) return@requestSource accept(JSONObject().put("error", "no_source"))
                countCandidate(advance)
                deviceTried++
                attemptedLinks = advance.optJSONArray("links") ?: attemptedLinks
                if (reason == "preparing" || reason == "file_restricted" && terminalReason != "preparing") terminalReason = reason
                if (remaining <= 0) {
                    if (!ranOut() && (manual || !asksServer(id))) accept(JSONObject().put("error", terminalReason))
                    return@requestSource
                }
                operation = "replacement"
                val step = { resolve(id, advance.getInt("next"), choice) }
                raceFiles(id, response, null, step, step, first = fileOfShow(response))
                return@requestSource
            }
            val torrent = response?.optJSONObject("torrent")
            if (response == null || !response.has("url") && torrent == null) {
                if (response?.optString("error") == "no_source" && ranOut()) return@requestSource
                return@requestSource accept(response)
            }
            val fileId = response.optString("fileId")
            if (fileId in blockedFiles || fileId in excluded || (fileId.isBlank() && response.optInt("next") <= from))
                return@requestSource accept(JSONObject().put("error", "no_source"))
            val mayPlay = manual || picking != null || mayStart(response)
            if (!mayPlay && !acceptsHeight(response)) return@requestSource accept(JSONObject().put("error", "no_source"))
            countCandidate(response)
            if (!mayPlay) {
                if (!passOver(response, listedTurn(response))) accept(JSONObject().put("error", "no_source"))
                return@requestSource
            }
            stalls = 0
            picking?.file = response
            if (torrent == null) {
                fun alone() = prepare(response, body, ::current, ::accept)
                if (!automaticDirect(body) || automaticTap == null || fileId.isBlank()) return@requestSource alone()
                return@requestSource raceFiles(id, response, null, { resolve(id, response.getInt("next"), choice) }, ::alone,
                    first = fileId, direct = DirectOpening.Fresh(body, ::accept))
            }
            // Beside the film each file has its time, unless it is the only one.
            val over = picking?.takeIf { controls.prepared != null }
            val limitMs = over?.takeIf { !manual && remaining > 0 }?.let {
                if (anotherWaits(it, response, response.optInt("next"))) PICK_SILENT_LIMIT_MS else PICK_FILE_LIMIT_MS
            }
            val began = SystemClock.elapsedRealtime()
            fun open() = openTorrent(response, torrent, limitMs) { opened ->
                if (!current()) return@openTorrent false
                when (opened) {
                    is JSONObject -> prepare(opened, body, ::current, ::accept)
                    is EngineUnavailable -> accept(JSONObject().put("error", "engine_unavailable"))
                    // A dead torrent: the next source may have peers.
                    else -> {
                        if (over != null) LinkSource.left("torrent", (opened as Throwable).kind(), SystemClock.elapsedRealtime() - began)
                        val error = opened as Throwable
                        trace.left(LeftFile.by(error, came = false), "torrent", SystemClock.elapsedRealtime() - began, error.kind())
                        rememberFailure(response, "no_source")
                        laterFiles.add(fileId)
                        deviceTried++
                        val next = response.getInt("next")
                        if (remaining > 0 && !manual) raceFiles(id, response, next, { resolve(id, next, choice) })
                        else if (!ranOut() && (manual || !asksServer(id))) accept(JSONObject().put("error", "no_source"))
                    }
                }
                opened is JSONObject
            }
            // The first torrent may have nobody sharing it: the others are checked beside it (#2699).
            // Her last file leads them: whoever shared it may be gone (#2780). One she picked opens by itself.
            if (manual || body.optBoolean("pickedFile")) open()
            else raceFiles(id, response, null, { resolve(id, response.getInt("next"), choice) }, ::open,
                first = body.optString("preferredFile").ifEmpty { fileOfShow(response) })
        } }
        ask()
    }

    /** [body], asking also what the player shows of the title and does not know yet. */
    private fun describing(body: JSONObject): JSONObject {
        if (episode != null) body.put("successor", true)
        else if (phone == null && filmTitle == null) body.put("title", true)
        if (episode == null && filmDetails == null) body.put("details", true)
        return body
    }

    /**
     * A play in the original learns which language that is, and whether any file speaks it (#2703): she is [told] only by
     * a search, and not by a file that starts from the device (#5256).
     */
    private fun learnLanguage(response: JSONObject, told: Boolean = true) {
        val details = response.optJSONArray("sourceDetails")
        if (!language.learn(response.optJSONArray("originalAudio"), details)) return
        val wanted = language.preferred ?: return
        if (details == null || language.spokenBy(details, wanted) || language.speaks(response.optJSONArray("audio"))) return
        if (told && exact?.marked == null) missedLanguage = wanted
        language.giveUp()
    }

    /** Names this play in what it asks the resolver, which keeps its files' numbers apart from another device's (#3359). */
    private val playId = java.util.UUID.randomUUID().toString()

    /** What the network usually brings, the same in every search of a title, so that its files keep their order (#5448). */
    private val sentSpeed: Long? get() = (networkSpeed ?: listOf(store.speeds.usual(networkKey())).also { networkSpeed = it }).single()
    /** Once it was asked for. */
    private var networkSpeed: List<Long?>? = null
    private var speedWatch = NetworkSpeedWatch()
    /** The network and the player that [speedWatch] looks at. */
    private var watchedNetwork: Pair<String?, Any?> = null to null
    /** Tells the measures of this title from the others, and says nothing of it. */
    private var speedPlay = ""

    /** What the network brings while the film from the debrid is all that reads, and reads all it can (#5448). */
    private fun measureNetwork(source: Source, player: Player, now: Long) {
        val arrivals = media?.arrivals ?: return
        val alone = controls.prepared != null && !replacing && !source.local && source.route == "debrid" &&
            picking == null && improving == null && betterFirst == null && toTv?.going != true
        // What the disk holds already comes faster than the network, or not from it.
        val reads = asksForMore(player)
        val phase = when {
            replacing || controls.prepared == null -> "preparing"
            !player.playWhenReady -> "held"
            source.local -> "cache"
            !reads && player.bufferedPosition > player.currentPosition -> "full"
            !reads -> "idle"
            else -> "active"
        }
        StartGuard.measure {
            arrivals.sample(source.video?.link ?: source.url, phase, now, source.video?.key)
            if (source.route == "debrid") {
                deliveryMeasurement.rate(source.data.optString("deliveryAttempt"), arrivals.delivery)?.let {
                    tellDelivery(source, "measured", it)
                }
            }
        }
        val counts = alone && reads && player.playWhenReady && !stallWatch.spares(now, 0, others = false)
        if (!counts) return speedWatch.again()
        val network = networkNow(now)
        if (watchedNetwork != network to arrivals) speedWatch = NetworkSpeedWatch()
        watchedNetwork = network to arrivals
        val speed = speedWatch.look(now, arrivals.total, true) ?: return
        android.util.Log.i("FinderOpening", "network brings $speed bytes a second")
        if (network != null) store.speeds.saw(network, speedPlay, speed)
    }

    /** Before an optional comparison takes the network, recheck even a change of link properties on the same Wi-Fi.
     * On a mismatch the next uncontended look starts the new network's first window. */
    private fun waitsForNetwork() = speedWatch.measuring ||
        (speedWatch.observing && networkNow(SystemClock.elapsedRealtime(), refresh = true) != watchedNetwork.first)

    private var networkSeen: String? = null
    private var networkSeenAt = -NETWORK_LOOK_MS
    /** Routine samples share the network key for [NETWORK_LOOK_MS]. */
    private fun networkNow(now: Long, refresh: Boolean = false): String? {
        if (refresh || now - networkSeenAt >= NETWORK_LOOK_MS) {
            networkSeenAt = now
            networkSeen = networkKey()
        }
        return networkSeen
    }

    /** What every resolver request of this play says: the title, who watches, what failed and the languages. */
    private fun resolverBody(id: String, from: Int, choice: Int?, manual: Boolean, excluded: Set<String>): JSONObject {
        val body = episode?.resolve(from) ?: JSONObject().put("film", id).put("household", session.getString("household"))
            .put("attendees", session.getJSONArray("attendees"))
            .put("from", from)
        // The youngest viewer still limits the source. Only the chooser owns the checkpoint.
        handoff?.let { body.put("attendees", it.audience) }
        if (manual) body.put("manual", true)
        if (!manual && episode != null && picking == null && prepared == null)
            starts.tap?.let { body.put("startupMs", (SystemClock.elapsedRealtime() - it).coerceAtLeast(0)) }
        body.put("failedFiles", JSONArray(excluded)).put("step", true).put("waits", true)
        if (failedFiles.isEmpty() && setAside.isEmpty() && preparingFiles.isNotEmpty()) body.put("preparingOnly", true)
        body.put("blocked", JSONArray(blockedFiles))
        if (!manual) body.put("links", attemptedLinks)
        // A reopened play goes back to the file that played last (#2607). The resolver puts the files in
        // her language ahead of one that lacks it, unless she picked it (#2705); the ones tried after
        // the first are asked for in that language, until it runs out.
        val untouched = failedFiles.isEmpty() && setAside.isEmpty() && blockedFiles.isEmpty()
        // A quality she picked does not go back to it either, unless she picked the file after it (#3653), or it plays already.
        if (!manual && (untouched || language.requested == null))
            localProfile?.lastFile(chooser, playedTitle(id))?.takeIf {
                (language.picked == null || pickedEarlier && it.playedIn(language.picked)) &&
                    it.file !in excluded + blockedFiles && (exact == null || it.picked || replay != null)
            }?.let {
                body.put("preferredFile", it.file)
                if (it.picked) body.put("pickedFile", true)
                if (it.byHand) body.put("handPicked", true)
            }
        val anyAudio = exact?.anyAudio == true
        language.write(body, asking = !manual && !anyAudio && !body.has("preferredFile"))
        // Not limited to it, the files in a language she picked in an earlier title still go first.
        if ((anyAudio || body.has("preferredFile")) && exact?.marked == null) language.picked?.let { body.put("audio", it) }
        (originalVoice ?: heldVoice)?.takeUnless { manual }?.let {
            body.put("requestedAudio", it)
            body.remove("acceptedAudio")
        }
        body.put("chooser", chooser).put("sources", true)
        // After a stop in the quality she picked the server may go below it, and never above (#6253).
        val asked = pinnedHeight?.takeUnless { fellBelow && picking.let { now -> now == null || now.slow != null } }
        body.put("maxResolution", if (asked == null) minOf(ceiling, pinnedHeight ?: ceiling) else ceiling)
        activeResolution()?.let { body.put("outputResolution", it) }
        // Said, or the server takes a phone for an old app that picked (#3359).
        body.put("pickedQuality", !manual && asked != null).put("play", playId)
        exact?.let { body.put("exactQuality", it.height) }
        // `audio` says the language of a row marked `só em`.
        if (anyAudio) body.put("anyAudio", true).put("marksAudio", true)
        if (!manual && asked != null) body.put("resolution", asked)
        else if (choice != null) body.put("resolution", choice)
        // With it the server lists the files beside each step, and the ones refused for their voice are not waited for (#6023).
        body.put("check", true)
        if (torrentEngine != null) body.put("torrents", true).put("deliveryPath", "proxy")
        body.put("capabilities", capabilities)
        body.put("context", playbackContext()).put("networkSpeed", sentSpeed)
        observations.json()?.let { body.put("observed", it) }
        return body
    }

    /** What her last file and her download of the title [id] are kept under: the Episode, or the film. */
    private fun playedTitle(id: String) = episode?.id ?: id

    /**
     * The files in her language ran out after one of them was tried: the list is fetched again for
     * it, once, and only a new file in it is tried; with none, any language plays (#2607).
     */
    private fun refreshLanguage(id: String, from: Int, choice: Int?) {
        val wanted = language.requested ?: return resolve(id, from, choice)
        val request = ++resolution
        picking?.file = null
        if (controls.prepared == null) {
            loading.search("Atualizando fontes para áudio em ${languageName(wanted)}")
            cancelAction()
        }
        val body = resolverBody(id, from, choice, false, leftOut()).put("refresh", true)
        picking?.asks()
        requestSource(body) { response ->
            if (ended || request != resolution) return@requestSource
            picking?.hears(response)
            if (!language.refreshed(response?.optJSONArray("sourceDetails"), failedFiles + setAside + blockedFiles + lacking + leftAbove))
                return@requestSource otherLanguage(id, from, choice)
            remaining = Int.MAX_VALUE
            resolve(id, from, choice)
        }
    }

    /**
     * No file is left in the language: any other plays. When she picked it (#2636), the play says
     * so, and a source already playing goes on, with the pick undone.
     */
    private fun otherLanguage(id: String, from: Int, choice: Int?) {
        remaining = Int.MAX_VALUE
        val code = language.picked.orEmpty()
        if (language.picked != null && controls.prepared != null) {
            picking?.let { if (it.pick.kind == PickKind.VOICE) it.seeks = code }
            failPick("no_source", ending = PickEnding.NO_LANGUAGE)
            return
        }
        // The film stopped before or meanwhile: a voice that found nothing leaves the search as it was without it.
        if (searchWaits) {
            forgetVoices()
            if (picking != null) failPick("no_source", ending = PickEnding.NO_LANGUAGE)
            else {
                undoVoice()
                operation = "replacement"
                resolve(id, 0)
            }
            missedLanguage = code
            return
        }
        missedLanguage = language.preferred
        resolve(id, from, choice)
    }

    /**
     * Opens the torrent in the app's engine, off the main thread (metadata can take a while), and
     * hands [done] the response with the local URL the player reads, or the failure. [done] says
     * whether the viewing still wants this torrent; when it does not, the torrent closes. One that
     * did not open in [limitMs] failed, and what the engine says of it later changes nothing.
     */
    private fun openTorrent(response: JSONObject, torrent: JSONObject, limitMs: Long?, done: (Any) -> Boolean) {
        val engine = torrentEngine
        if (engine == null) {
            done(EngineUnavailable())
            return
        }
        if (controls.prepared == null) {
            loading.sourceType = "torrent"
            loading.connect(attemptNote())
            cancelAction()
        }
        val version = resolution
        val over = AtomicBoolean()
        fun stale() = ended || version != resolution || over.get()
        val limit = Runnable {
            if (stale()) return@Runnable
            over.set(true)
            opening?.cancel()
            trace.note("torrent", "late")
            response.optString("fileId").takeIf { it.isNotBlank() }?.let { observations.record(it, TorrentObservation.NO_PEERS) }
            done(NobodyAnswered())
        }
        limitMs?.let { main.postDelayed(limit, it) }
        openInEngine(engine, response, torrent, ::stale, { opening = it }) { opened ->
            main.removeCallbacks(limit)
            !over.get() && done(opened.getOrElse { it })
        }
    }

    /**
     * Opens [torrent] in the engine, off the main thread, and hands [done], on it, [response] with
     * the local URL, or the failure. [opening] gets the call in flight, then null. Nothing opens
     * once [stale]; a torrent [done] no longer wants closes.
     */
    private fun openInEngine(
        engine: TorrentEngine, response: JSONObject, torrent: JSONObject, stale: () -> Boolean,
        opening: (okhttp3.Call?) -> Unit, withBytes: Boolean = false, done: (Result<JSONObject>) -> Boolean,
    ) = torrentWorker.execute {
        if (stale()) return@execute
        // The wait for a peer asks again and again: a player that closed ends it at the next one (#2709).
        fun asked(call: okhttp3.Call) {
            opening(call)
            if (stale()) call.cancel()
        }
        val began = SystemClock.elapsedRealtime()
        val url = runCatching {
            engine.open(torrent, ::asked).also {
                if (stale()) return@also
                stages.mark("firstPeer")
                if (!withBytes) return@also
                engine.bothEnds(it, playedShare, ::asked)
                if (!stale()) stages.mark("firstBytes")
            }
        }
        opening(null)
        starts.stage(StartStage.PREPARATION, began)
        if (!stale()) observe(engine, torrent, response.optString("fileId"), url.exceptionOrNull())
        main.post {
            if (url.isSuccess) heldTorrents += torrent.getString("infoHash").lowercase()
            trace.note("torrent", if (url.isSuccess) "opened" else "unavailable")
            val wanted = done(url.map { JSONObject(response.toString()).put("url", it) })
            if (!wanted && url.isSuccess) closeTorrent(torrent.getString("infoHash").lowercase())
        }
    }

    /**
     * Before the player opens the source: a Real-Debrid link goes through the app's engine, as a
     * torrent does, so the app reads its bytes (the direct link stays as the fallback).
     * Hand the source to [done] independently of the file hash and subtitle lookup.
     */
    private fun prepare(response: JSONObject, body: JSONObject, current: () -> Boolean,
                        done: (JSONObject, VideoCache.Phone?) -> Unit, cancel: RaceCancel? = null, filmFirst: () -> Boolean = { false }) {
        val opened = JSONObject(response.toString())
        val reads = beginReads(opened)
        cancel?.onCancel(reads::cancel)
        val journey = trace
        keepLink(response, body)
        val engine = torrentEngine
        val link = response.getString("url")
        val profile = session.optJSONObject("playbackProfile")
        val language = profile?.optString("subtitleLanguage").orEmpty()
        val asking = subtitleRequest(body, profile, response).put("liveSpeech", true)
        val device = token
        val asked = media?.askedCaption?.takeIf { it != NO_CAPTIONS }
        val askingHers = asked?.let { askedSubtitles(body, response) }
        // Both ends of the file come while the engine and the subtitles are asked.
        // A link with headers of its own is read with them alone, by the player (#3602).
        val headers = linkHeaders(response, device)
        val opening = if (response.has("torrent") || headers != null) null else openingBytes(link, response, reads, filmFirst)
        // Its reads end above; this lets go of the bytes that came.
        opening?.let { cancel?.onCancel(it::cancel) }
        // The engine relays one file: the pieces of a list are at other addresses.
        val relays = headers == null && !response.has("torrent") && link.toHttpUrlOrNull()?.let(::isPieces) == false
        torrentWorker.execute {
            if (reads.cancelled) return@execute
            val relay = if (engine != null && relays)
                runCatching { engine.relay(link) }.getOrNull() else null
            if (relay != null) opened.put("url", relay.first).put("direct", link).put("relay", relay.second)
            val named = opened.optString("fileId").takeIf { opening != null && it.isNotBlank() }
            val video = if (headers != null) VideoCache.linked(this, headers) else if (phone != null || named != null) {
                val scope = JSONArray().put(device).put(body.getString("household")).put(body.getJSONArray("attendees"))
                    .put(body.getString("film")).put(body.opt("episodeId")).put(playingResolution(opened, opened.optInt("next")))
                    .put(opened.optJSONObject("file")).toString()
                VideoCache.phone(this, opened.getString("url"), scope, link = link, torrent = opened.has("torrent"), opening = opening, fileId = named, trace = journey, reads = reads)
            } else opening?.let { VideoCache.opened(this, opened.getString("url"), link, it) }
            val url = opened.getString("url")
            if (device != null && language.isNotBlank()) {
                if (asking.optBoolean("autosync", true))
                    opened.put("speechQuery", JSONObject(asking.toString()).put("language", language))
                if (askingHers != null) opened.put("askedIn", asked)
                torrentWorker.execute lookup@{
                    if (reads.cancelled) return@lookup
                    val found = lookUpSubtitles(device, asking, url, language, video, reads)
                    if (reads.cancelled) return@lookup
                    val extra = if (askingHers != null)
                        lookUpSubtitles(device, askingHers, url, asked, video, reads) else null
                    val deliver = Runnable {
                        if (ended || reads.cancelled) return@Runnable
                        val live = playingSource?.takeIf { it.lookup === opened }
                        val target = live?.data ?: opened
                        if (asking.has("episode")) found.chapters?.let {
                            target.put("markers", (target.optJSONObject("markers") ?: JSONObject()).put("chapter", it))
                        }
                        target.put("subtitles", JSONArray(found.subtitles.map { it.json() }))
                        extra?.let { target.put("askedSubtitles", JSONArray(it.subtitles.map { track -> track.json() })) }
                        found.file?.let { target.put("subtitleFile", it.json()) }
                        val needs = found.needs - "speech"
                        if (needs.isNotEmpty()) target.put("subtitleNeeds", JSONArray(needs))
                        live?.let { source ->
                            val playback = media ?: return@Runnable
                            val player = titleView?.player ?: return@Runnable
                            keepSubtitleDelay(playback, source)
                            val offers = source.subtitles
                            val requested = playback.subtitles.filter { it.asked && offers.none { offer -> offer.id == it.id } }
                            playback.attachSubtitles(player, offers + requested, main, torrentWorker, requests::webVtt, source.said)
                            refreshPanels()
                            readFile(source)
                            // It was kept without them, as it began to play.
                            if (controls.prepared != null) keepReplay(source)
                        }
                    }
                    if (Looper.myLooper() == Looper.getMainLooper()) deliver.run() else main.post(deliver)
                }
            }
            val handOver = Runnable {
                if (relay != null) heldTorrents += relay.second
                if (!reads.cancelled && current()) done(opened, video) else {
                    reads.cancel()
                    if (relay != null) closeTorrent(relay.second)
                }
            }
            if (Looper.myLooper() == Looper.getMainLooper()) handOver.run() else main.post(handOver)
        }
    }

    /** How many of the first bytes of [source] came, asked for as soon as its link did (#5304). */
    internal open fun arrived(source: JSONObject, video: VideoCache.Phone?) = video?.opening?.came ?: 0

    /** What opens the file behind a Real-Debrid [link] starts to come (#3235); none for a stream in parts, or no link. */
    private fun openingBytes(link: String, source: JSONObject, reads: RaceCancel, filmFirst: () -> Boolean = { false }) = link.toHttpUrlOrNull()
        ?.takeUnless(::isPieces)
        ?.let { OpeningBytes(LinkSource.client, link, source.optLong("size").takeIf { size -> size > 0 }, reads, filmFirst) }

    /** A stream in parts (HLS). */
    private fun isPieces(link: okhttp3.HttpUrl) = link.encodedPath.endsWith(".m3u8", ignoreCase = true)

    /**
     * Each step is saved for this file in order (#1943). Without a hash the adjustment
     * stays local to this file. A held button saves only its last queued step (#3549).
     */
    private fun keepSubtitleDelay(playback: TitlePlayback, source: Source) {
        val device = token
        val file = source.subtitleFile
        val key = source.data.optString("fileId").ifBlank { source.direct ?: source.url }
        playback.useSubtitleFile(key, file?.delayMs)
        val steps = java.util.concurrent.atomic.AtomicInteger()
        playback.delayChanged = if (file == null || device == null) null else { delay ->
            val step = steps.incrementAndGet()
            delaySaver.execute {
                // A failure is let go: the delay holds for this viewing, and the next step saves again.
                if (step == steps.get()) runCatching { saveSubtitleDelay(device, file.saving(delay)) }
            }
        }
    }

    internal open fun alignSpeech(device: String, body: JSONObject) = requests.subtitles(device, body)

    /** Saves a file's subtitle delay; one at a time, so the last step wins. */
    internal open fun saveSubtitleDelay(device: String, body: JSONObject) {
        requests.subtitles(device, body)
    }
    internal open val delaySaver: java.util.concurrent.Executor by lazy { Executors.newSingleThreadExecutor() }

    /** The subtitles of the file the player reads at [url]: off the main thread, bounded. */
    internal open fun lookUpSubtitles(device: String, body: JSONObject, url: String, language: String, video: VideoCache.Phone?, reads: RaceCancel?) =
        findSubtitles(requests, LiveSocket.http, device, body, url, language, video = video, reads = reads) { error ->
            main.post {
                trace.note("track", "chapter_" + error.kind())
                // Optional, they cost only the skip button when the network does not bring them (#5285).
                if (error !is java.io.IOException) tellUnread()
            }
        }

    /** The app could not read the chapters of the file. The play goes on, and the failure on the screen stays. */
    private fun tellUnread() {
        val device = token?.takeUnless { revoked } ?: return
        failures.tell(viewers(device), described("app_error"), failedFile(playingSource?.data))
    }

    /** The engine stays up from the tap on play until this player closes (#2794). */
    private fun keepEngine() {
        val engine = torrentEngine ?: return
        if (engineKept) return
        engineKept = true
        torrentWorker.execute {
            val stay = runCatching { engine.stay(System.identityHashCode(this)) }.getOrNull() ?: return@execute
            synchronized(staying) { if (isDestroyed) engine.close(stay) else staying += stay }
        }
    }

    private var engineKept = false
    private val staying = mutableListOf<String>()

    /** The player closed: nothing keeps the engine up. */
    private fun leaveEngine() {
        val engine = torrentEngine ?: return
        torrentWorker.execute { synchronized(staying) { staying.forEach(engine::close); staying.clear() } }
    }

    /** Closes every torrent this viewing holds except [keep] and any source waiting for an early-upgrade revert. */
    private fun releaseTorrents(keep: String?) {
        val engine = torrentEngine ?: return
        val kept = setOfNotNull(keep, loadingTorrent, cameFrom?.torrent, moved?.from?.torrent) + handedTorrents
        val closing = heldTorrents.filter { it !in kept }
        if (closing.isEmpty()) return
        heldTorrents.removeAll(closing.toSet())
        val waits = playedWell?.takeIf { onWifi() }
        torrentWorker.execute { closing.forEach { if (it == waits) engine.rest(it) else engine.close(it) } }
    }

    private val handedTorrents get() = handed.values.mapNotNull { it.torrent }

    /** Closes one torrent nobody waits for any more; the others a race holds stay open. */
    private fun closeTorrent(hash: String) {
        val engine = torrentEngine ?: return
        if (hash == prepared?.torrent || hash == loadingTorrent || !heldTorrents.remove(hash)) return
        val waits = hash == playedWell && onWifi()
        torrentWorker.execute { if (waits) engine.rest(hash) else engine.close(hash) }
    }

    /** [source] played for [SETTLED_MS]: its torrent is kept for the next play, and the others that waited close. */
    private fun keepPlayed(source: Source) {
        val engine = torrentEngine ?: return
        val torrent = source.data.optJSONObject("torrent") ?: return
        val hash = torrent.optString("infoHash").lowercase()
        playedWell = hash
        if (episode != null) localProfile?.saveShowTorrent(chooser, titleId, hash)
        val index = source.url.toHttpUrlOrNull()?.pathSegments?.lastOrNull()?.toIntOrNull() ?: return
        torrentWorker.execute {
            engine.dropWaiting(keepPlayed = true)
            engine.remember(hash, index)
        }
    }

    /** The file in the torrent her last Episode of this show played from. */
    private fun fileOfShow(response: JSONObject) =
        if (episode == null) null else fileOfShow(response, localProfile?.showTorrent(chooser, titleId))

    /** The next Episode's sources, looked for while this one ends (#2803). */
    private val warmup by lazy {
        torrentEngine?.let { engine ->
            SourceWarmup(engine, store, torrentWorker, { playbackContext() }, { onWifi() }, network = { networkKey() }) { body ->
                token?.let { requests.resolve(it, body) }
            }
        }
    }

    private fun prepareNext() {
        val next = successor?.takeIf { !it.has("missing") } ?: return
        if (offline || casting != null || castSession != null || !onWifi()) return
        warmup?.prepare(JSONObject(session.toString()).put("film", titleId).put("details", titleCard()).put("episode", next)
            .put("voice", pickedAudio))
    }

    private val raceTimers = object : RaceTimers {
        override fun schedule(ms: Long, run: () -> Unit): Any = Runnable(run).also { main.postDelayed(it, ms) }
        override fun cancel(handle: Any) = main.removeCallbacks(handle as Runnable)
    }

    private sealed interface DirectOpening {
        class Fresh(val body: JSONObject, val accept: (JSONObject, VideoCache.Phone?) -> Unit) : DirectOpening
        class Playing(val source: Source, val since: Long) : DirectOpening
    }

    /**
     * The files of [data] get ready side by side ([SourceRace], the web's #2575): from the first one
     * on (#2699), or after the number [failed] (#2588), with the late ones joining as they turn up
     * ([lateFiles]). The best ready one plays. With none that
     * opened, or a failure of the provider as a whole, the resolver's own [step] goes on, and says
     * what it says; with one file and no more to come, or none, [alone] does. With a quality picked, the whole of it
     * fails before the next one down gets ready ([firstTier], #3653). A file that names no language is left to
     * [step], which has the server read it before it plays (#3778).
     */
    private fun raceFiles(
        id: String, data: JSONObject, failed: Int?, step: () -> Unit, alone: () -> Unit = step, first: String? = null,
        direct: DirectOpening? = null, recoveryHeight: Int? = null,
    ) {
        passedAbove = readFor?.let { readAbove(data, it) }
        fun left(): List<JSONObject> {
            val early = raceable(data, failed, first)
            return early + lateFiles.beyond { file -> early.any { it.getString("fileId") == file } }.filter(::mayStart)
        }
        val every = left()
        // One at a time is downloaded, by the server's own step, which waits for it (#4669).
        val adopting = direct is DirectOpening.Playing
        val tap = if (adopting) startTap else automaticTap
        val tiersTap = tap?.takeIf { episode != null }
        // A film opens like an episode once its first file has a link. Its torrents are many, and have a race of their own.
        val linksOnly = episode == null && direct != null
        val openingTap = tap.takeIf { episode != null || linksOnly }
        // A film kept on the device has its file already: the others only count if they may take its place (#6338).
        val kept = if (episode == null && direct is DirectOpening.Playing) every.find { it.optString("fileId") == first } ?: return else null
        val allowed = { file: JSONObject ->
            !file.optBoolean(TO_FETCH) && !(linksOnly && file.has("torrent")) && (kept == null || file === kept || mayFollow(kept, file))
        }
        val files = firstTier(every, tiersTap).filter(allowed)
        if (controls.prepared != null && pickBeside(id, files, step)) return
        val candidates = if (data.optBoolean(READY_DEBRID)) withDebrid(files, DEBRID_ASKED) else files
        // The resolver already opened this route. Give it one slot without asking for it again.
        val leader = if (direct == null) null else candidates.firstOrNull {
            it.optString("fileId") == first && !it.has("torrent")
        } ?: return alone()
        // A source still on screen keeps playing while the resolver's step looks for the next.
        val moreComing = lateFiles.coming(id) || candidates.any { it.getString("fileId") in handed }
        // Once the retry actually stopped, ask for the one known file at her resolution directly.
        // On mobile there was no speculative download to hand over to this foreground request.
        val fixedRecovery = recoveryHeight != null && candidates.singleOrNull()?.optInt("resolution") == recoveryHeight
        if (candidates.size < (if (moreComing || fixedRecovery) 1 else 2) || ended || !adopting && controls.prepared != null) return alone()
        race?.cancel()
        racing = files
        raceRequest = if (adopting) resolution else ++resolution
        if (!adopting) {
            nextEpisode.clear()
            showTransport()
            stopSource()
        }
        val wanted = requestedAudio
        val before = languageTried
        fun note(tried: Int, files: Int) =
            if (wanted == null) attemptNote()
            else PlaybackRecovery.languageNote(wanted, before + tried, before + files)
        if (!adopting) {
            loading.search(note(0, files.size))
            waitActions()
        }
        val ranked = requestedAudio ?: wantedAudio
        fun speaks(d: JSONObject) = ranked != null && speaksLanguage(d.optJSONArray("audio"), ranked)
        var failures = 0
        /** The leader had its turn: if it comes back, it comes as any other. */
        var opened = false
        /** The debrid downloads one of them: the server's own step waits for it. */
        var waits = false
        /** How long the slow film was, by the files that came from beside it. */
        val besideSlow = mutableMapOf<String, Long?>()
        // Those on their way for a slow film go on, in their order, beside the ones that would begin now (#4998).
        val underWay = candidates.filter { !it.optBoolean(READY_DEBRID) && it.getString("fileId") in handed }
        val more = underWay.count { !it.has("torrent") } - candidates.filterNot { it.has("torrent") }.take(SourceRace.PREPARED_AT_ONCE).count { it in underWay }
        lateinit var self: SourceRace<JSONObject, Pair<JSONObject, VideoCache.Phone?>>
        fun current() = !ended && race === self && raceRequest == resolution
        val timers = object : RaceTimers {
            override fun schedule(ms: Long, run: () -> Unit) = raceTimers.schedule(ms) { if (current()) run() else self.cancel() }
            override fun cancel(handle: Any) = raceTimers.cancel(handle)
        }
        self = SourceRace(
            candidates,
            prepare = { d, cancel, done ->
                val file = d.getString("fileId")
                val own = if (d.optBoolean(READY_DEBRID)) null else handed.remove(file)
                fun ask(stop: RaceCancel, done: (Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit) =
                    prepareAlternative(id, d, stop, { current() && !stop.cancelled }, done = done)
                if (d === leader && direct is DirectOpening.Fresh) {
                    prepare(data, direct.body, { current() && !cancel.cancelled }, { opened, video ->
                        done(Result.success(opened to video))
                    }, cancel)
                } else if (own == null) ask(cancel, done)
                else {
                    besideSlow[file] = own.length
                    own.taken(cancel)
                    own.prepare(done) { ask(own.stop, it) }
                }
            },
            sameLanguage = { a, b -> speaks(a) == speaks(b) },
            timers = timers,
            fatal = { it !is TorrentUnavailable && it !is NobodyAnswered && (it as? AlternativeFailure)?.code !in FILE_FAILURES },
            failed = { d, error ->
                val file = d.getString("fileId")
                if (learnRaced(file, error)) waits = true
                if (error is NobodyAnswered) observations.record(file, TorrentObservation.NO_PEERS)
                if (mayOpenLater(error)) laterFiles.add(file)
                failures++
            },
            waiting = { if (current() && controls.prepared == null) loading.note(READY_WAIT) },
            tried = { if (wanted != null && current() && !self.playing) note(it, self.size)?.let(loading::note) },
            finished = { result ->
                val wantedStill = current()
                // One that won stays: the others wait beside it.
                if (race === self && result.isFailure) race = null
                if (wantedStill) {
                    deviceTried += failures
                    if (wanted != null) languageTried += failures
                    failures = 0
                    result.fold({ (d, ready) ->
                        val file = d.getString("fileId")
                        if (file in besideSlow) afterSlow = file to besideSlow[file]
                        if (d === leader && direct is DirectOpening.Fresh && !opened) {
                            opened = true
                            direct.accept(ready.first, ready.second)
                        }
                        else startAlternative(id, ready.first, ready.second, step)
                    }, { error ->
                        if (!waits && error is RaceExhausted && (linksOnly || exact != null && left().size < every.size)) raceFiles(id, data, failed, step, first = first)
                        else step()
                    })
                }
            },
            check = SourceRace.Check({ it.has("torrent") }) { d, cancel, done ->
                val own = handed[d.getString("fileId")]
                own?.taken(cancel)
                if (own == null) checkTorrent(d, cancel, ::current, done) else own.check(done) { checkTorrent(d, own.stop, ::current, it) }
            },
            openingTap = openingTap,
            tap = tap,
            height = { it.optInt("resolution") },
            needed = neededHeight(exact?.height, ceiling),
            // Off Wi-Fi and cable a film asks for a second file only once the first is in trouble, or late.
            challengesAfter = { if (episode != null || onWifi()) StallWatch.TROUBLE_MS else SlowStartWatch.SLOW_START_MS },
            metered = { !onWifi() },
            patient = kept != null,
            afterFailure = if (linksOnly) SourceRace.PREPARED_AT_ONCE else 1,
            checkOpening = ::checkStall,
            preparedAtOnce = SourceRace.PREPARED_AT_ONCE + more,
            underWay = { it in underWay },
            keepsOthers = true,
            later = { it is TorrentQuiet },
            // The language she stopped waiting for (#2703) goes behind the others.
            // With no language known to look for, an opening holds no file for it.
            wanted = { language.avoided == null && (speaks(it) || ranked == null && openingTap != null) },
            heavy = { exact == null && isHeavyTorrent(it) },
            openAtOnce = if (hasLittleMemory()) SourceRace.OPEN_AT_ONCE_SMALL else SourceRace.OPEN_AT_ONCE,
            spare = { it.optBoolean(READY_DEBRID) },
            served = { !it.has("torrent") },
            left = { d, why, since ->
                val origin = if (why is AnotherFileWon || why is RaceCancelled) null else (why as? AlternativeFailure)?.code ?: why.kind()
                trace.left(LeftFile.by(why, came = false), if (d.has("torrent")) "torrent" else "debrid",
                    SystemClock.elapsedRealtime() - since, origin, opened = false)
            },
            clock = SystemClock::elapsedRealtime,
        )
        race = self
        mayRace = allowed
        if (direct is DirectOpening.Playing) self.adopt(requireNotNull(leader), data to direct.source.video, if (kept == null) SystemClock.elapsedRealtime() else direct.since)
        else self.start(leader, leads = exact == null)
    }

    /** The files the race began with, and the late ones that joined it. */
    private var racing = emptyList<JSONObject>()
    /** Which of the files that turn up take part: a film opens by its links, and the torrents have their turn after them. */
    private var mayRace: (JSONObject) -> Boolean = { true }

    /**
     * Whether [file] may take the place of [kept], which the device had: in the same voice, and not below what is enough
     * in the place of a 4K.
     */
    private fun mayFollow(kept: JSONObject, file: JSONObject): Boolean {
        val wanted = requestedAudio ?: wantedAudio
        val audio = file.optJSONArray("audio")
        val speaks = wanted != null && speaksLanguage(audio, wanted) ||
            (wanted == null || !speaksLanguage(kept.optJSONArray("audio"), wanted)) &&
            kept.optJSONArray("audio").strings().any { speaksLanguage(audio, it) }
        val needed = neededHeight(exact?.height, ceiling)
        return speaks && (file.optInt("resolution") >= needed || kept.optInt("resolution") <= ENOUGH_HEIGHT)
    }

    /** Apply the same quality rules as the initial list, even if Media3 reached READY before [late] arrived. */
    private fun joining(late: List<JSONObject>, tap: Long?): List<JSONObject> {
        val tier = firstTier(racing + late.filter(::mayStart), tap)
        return late.filter { it in tier && mayRace(it) }.also { racing = racing + it }
    }

    /** Failed files a later round may open: nobody shared them, or Real-Debrid was still getting them. */
    private val laterFiles = mutableSetOf<String>()
    private fun mayOpenLater(error: Throwable) = error is NobodyAnswered || error is TorrentUnavailable ||
        (error as? AlternativeFailure)?.code == "preparing"

    private var languageSearch: LanguageSearch<Pair<JSONObject, VideoCache.Phone?>>? = null
    /** She said no once: this viewing does not look again. */
    private var languageDeclined = false

    private fun stopLanguageSearch() {
        val search = languageSearch ?: return
        languageSearch = null
        search.stop()
    }

    /** Looks for [wanted] while [source], in another language, plays (#2704). */
    private fun seekLanguage(source: Source, wanted: String) {
        if (languageDeclined || ended || offline || source.local || !source.lacks(wanted)) return
        stopLanguageSearch()
        languageSearch = LanguageSearch(
            automatic = onWifi(),
            round = { cancel, done -> languageRound(source, wanted, cancel, done) },
            show = {
                if (it != null) ageRating?.leave()
                languageOffer.show(it, wanted)
            },
            close = ::closeTorrents,
            timers = raceTimers,
        ).also { it.start() }
    }

    /**
     * One round: the list again, and its files in [wanted] that are new, had nobody sharing them or
     * were still being prepared, four at once.
     */
    private fun languageRound(source: Source, wanted: String, cancel: RaceCancel, done: (Pair<JSONObject, VideoCache.Phone?>?) -> Unit) {
        val id = titleId
        fun current() = !ended && !cancel.cancelled
        val body = resolverBody(id, 0, null, false, emptySet()).put("refresh", true).put("requestedAudio", wanted)
        for (field in listOf("preferredFile", "pickedFile", "handPicked", "avoidAudio")) body.remove(field)
        requestAlternative(body) { response ->
            if (!current()) return@requestAlternative done(null)
            listed(id, response)
            val excluded = failedFiles - laterFiles + setAside + blockedFiles + source.data.optString("fileId") +
                store.setAside.of(playedTitle(id), wanted)
            // Nothing is downloaded beside what plays (#4669), nor one the device cannot show (#5014).
            val ready = raceCandidates(response, null, excluded, ceiling, wanted).filterNot { it.optBoolean(TO_FETCH) || isUnshown(it) }
            raceBeside(id, ready, cancel, done = done)
        }
    }

    /** Whether [error] is of the provider or the account, not of one file. */
    private fun failsAll(error: Throwable) = !mayOpenLater(error) && (error as? AlternativeFailure)?.code !in FILE_FAILURES

    /** [file] did not open beside the video, for that [error]. */
    private fun failedBeside(file: String, error: Throwable) {
        // The change from a slow file does not ask twice for one being prepared, and leaves it to the play.
        if (learnRaced(file, error)) picking?.takeIf { it.slow != null }?.skipped?.add(file)
        if (mayOpenLater(error)) laterFiles.add(file) else laterFiles.remove(file)
    }

    /**
     * Gets one of [candidates] ready beside the video, best first, a few at once: the one that opened, or
     * null. With [first], whichever is ready first. What it gives back has one more begin beside those that are silent.
     */
    private fun raceBeside(
        id: String, candidates: List<JSONObject>, cancel: RaceCancel, preparedAtOnce: Int = 1, first: Boolean = false,
        directVoice: String? = null,
        optional: Boolean = false,
        begins: (JSONObject) -> Unit = {},
        /** Whose files they are, on their way before this race and after it. */
        search: SlowSearch? = null,
        /** One of them did not open, and the next one has its turn. */
        failed: (String) -> Unit = {},
        done: (Pair<JSONObject, VideoCache.Phone?>?) -> Unit,
    ): ((JSONObject) -> Boolean) -> Boolean {
        fun current() = !ended && !cancel.cancelled && (!optional || comparisonAllowed())
        val race = SourceRace<JSONObject, Pair<JSONObject, VideoCache.Phone?>>(
            candidates,
            prepare = prepare@{ d, stop, ready ->
                if (!current()) return@prepare
                begins(d)
                val own = search?.way(d.getString("fileId"))
                if (own == null) {
                    // SourceRace leaves the winner running. The upgrade owns its reads until takeBetter hands them to playback.
                    if (optional) cancel.onCancel(stop::cancel)
                    prepareAlternative(id, d, stop, { current() && !stop.cancelled }, emptySet(), directVoice, done = ready)
                } else {
                    own.taken(stop, onlyShared = !optional)
                    own.prepare(ready) { askBeside(d, own, search.turn, it, optional) }
                }
            },
            sameLanguage = { _, _ -> true },
            timers = raceTimers,
            // What a search asked for goes on.
            fatal = { search == null && failsAll(it) },
            failed = { d, error ->
                if (!failsAll(error)) failedBeside(d.getString("fileId"), error)
                failed(d.getString("fileId"))
            },
            finished = { result -> done(result.getOrNull()?.second) },
            check = SourceRace.Check({ it.has("torrent") }) { d, stop, answer ->
                if (!current()) return@Check
                begins(d)
                val own = search?.way(d.getString("fileId"))
                if (own == null) checkTorrent(d, stop, ::current, answer)
                else {
                    own.shared = true
                    own.taken(stop, onlyShared = !optional)
                    own.torrent = d.getJSONObject("torrent").getString("infoHash").lowercase()
                    own.check(answer) { checkTorrent(d, own.stop, { !ended && (!optional || current()) }, it) }
                }
            },
            checkedAtOnce = LanguageSearch.CHECKED_BESIDE,
            preparedAtOnce = preparedAtOnce,
            wanted = { first },
            heavy = { exact == null && isHeavyTorrent(it) },
        )
        cancel.onCancel { race.cancel() }
        if (optional) {
            comparisons.reset()
            titleView?.player?.let { player ->
                comparisons.look(SystemClock.elapsedRealtime(), player.currentPosition, heldBy(player), player.playbackParameters.speed)
            }
            resizeComparison = race::compare
            race.compare(1)
        } else race.start()
        return race::widen
    }

    /** "Trocar para alemão", or "Tentar em alemão". */
    private fun acceptLanguage() {
        val search = languageSearch ?: return
        val playing = prepared
        val (opened, video) = search.take() ?: return search.ask()
        languageSearch = null
        dropPick()
        // Its files are of the language she leaves.
        race?.cancel()
        race = null
        val source = runCatching { parseSource(opened).copy(video = video) }.getOrNull() ?: return unavailable()
        ++resolution
        failedFiles.remove(opened.optString("fileId"))
        setAside.remove(opened.optString("fileId"))
        fileStart.because("picked")
        takeOver(source, playing)
    }

    /** [source], got ready beside the video, plays from its place on; [playing] comes back if it does not open. */
    private fun takeOver(source: Source, playing: Source?) {
        savePosition()
        remember()
        stalls = 0
        chose()
        load(titleId, source, playing)
    }

    private fun declineLanguage() {
        languageDeclined = true
        stopLanguageSearch()
    }

    /** Whether anyone shares a candidate's torrent (#2699): the engine reads its file list, and holds it for [prepareAlternative]. */
    private fun checkTorrent(detail: JSONObject, cancel: RaceCancel, current: () -> Boolean, done: (Result<Unit>) -> Unit) {
        val engine = torrentEngine ?: return done(Result.failure(EngineUnavailable()))
        val torrent = detail.getJSONObject("torrent")
        fun wanted() = current() && !cancel.cancelled
        openInEngine(engine, detail, torrent, cancel::cancelled, { call -> call?.let { cancel.onCancel(it::cancel) } }) { opened ->
            val going = wanted()
            if (going) {
                if (opened.isSuccess) cancel.onCancel { closeTorrent(torrent.getString("infoHash").lowercase()) }
                done(opened.map { })
            }
            going
        }
    }

    /** Gets one candidate ready: the resolver names its file, the engine opens it, the subtitles are read. Without [peers]
     * as the answer comes, a file that the debrid does not have ready opens no torrent, and is left for the play as one still
     * being prepared (#5304). While [filmFirst] its first bytes wait, and with [cancel] they are let go. */
    private fun prepareAlternative(
        id: String, detail: JSONObject, cancel: RaceCancel, wanted: () -> Boolean,
        excluded: Set<String> = leftOut(),
        directVoice: String? = null,
        peers: () -> Boolean = { true },
        done: (Result<Pair<JSONObject, VideoCache.Phone?>>) -> Unit,
        filmFirst: () -> Boolean = { false },
    ) {
        val file = detail.getString("fileId")
        val body = resolverBody(id, detail.getInt("next") - 1, null, true, excluded).put("expectedFile", file)
        if (directVoice != null) {
            body.put("requestedAudio", directVoice)
            body.remove("acceptedAudio")
        }
        val debrid = detail.optBoolean(READY_DEBRID)
        if (debrid) body.put(READY_DEBRID, true)
        if (episode != null) body.put("successor", true)
        val ready = { opened: JSONObject, video: VideoCache.Phone? -> done(Result.success(opened to video)) }
        var answered = false
        requestAlternative(body, cancel) { response ->
            if (answered || !wanted()) return@requestAlternative
            answered = true
            val found = response.has("url") || !debrid && response.has("torrent")
            // Slow with this very file: more than that none opened.
            val error = response.optJSONObject("failures")?.optString(file)?.takeIf { it == "file_stalled" && !found }
                ?: response.optString("error").takeIf { it.isNotEmpty() }
                ?: response.optJSONObject("advance")?.optString("reason")?.ifEmpty { null }
                ?: "no_source".takeIf { !found || response.optString("fileId") != file }
            if (error != null) return@requestAlternative done(Result.failure(AlternativeFailure(error)))
            if (race?.opening == true && language.originalOnly && !language.accepts(response)) {
                trace.note("recovery", "incompatible_backup")
                return@requestAlternative done(Result.failure(AlternativeFailure("no_source")))
            }
            if (directVoice != null) {
                val matches = !response.has("torrent") && runCatching { parseSource(response).promises(directVoice) }
                    .onFailure { android.util.Log.w("Finder", "invalid backup: ${it.kind()}") }.getOrDefault(false)
                if (!matches) {
                    trace.note("recovery", "incompatible_backup")
                    return@requestAlternative done(Result.failure(AlternativeFailure("no_source")))
                }
            }
            language.offered(false, response.optJSONArray("audio"))
            val torrent = response.optJSONObject("torrent") ?: return@requestAlternative prepare(response, body, wanted, ready, cancel, filmFirst)
            if (!peers()) {
                trace.note("slow", "only_peers", "route" to "debrid")
                return@requestAlternative done(Result.failure(AlternativeFailure("preparing")))
            }
            val engine = torrentEngine ?: return@requestAlternative done(Result.failure(EngineUnavailable()))
            val opening = { call: okhttp3.Call? -> call?.let { cancel.onCancel(it::cancel) }; Unit }
            openInEngine(engine, response, torrent, cancel::cancelled, opening, withBytes = true) { opened ->
                val going = wanted()
                if (going) opened.fold({ prepare(it, body, wanted, ready, cancel) }, { done(Result.failure(it)) })
                going
            }
        }
    }

    /** The race's winner plays, as a source the resolver's step gave would. */
    private fun startAlternative(id: String, opened: JSONObject, video: VideoCache.Phone?, step: () -> Unit) {
        val source = runCatching { parseSource(opened).copy(video = video) }.getOrNull() ?: return step()
        if (!acceptsHeight(opened) || !source.keepsQuality() || !answersVoice(source)) {
            race?.cancel()
            source.torrent?.let(::closeTorrent)
            if (!source.keepsQuality() || silentTurn(source.data) == VoiceTurn.SILENT) opened.optString("fileId").takeIf { it.isNotBlank() }?.let { leaveVoice(it, turnOf(source)) }
            return step()
        }
        remember()
        opened.optJSONArray("rejectedFiles")?.let { files -> for (i in 0 until files.length()) failedFiles.add(files.getString(i)) }
        countCandidate(opened)
        stalls = 0
        fellBack = true
        load(id, source, null)
    }

    /** One candidate's resolver request, off the main thread; the answer, or the failure as the screen reads it, on it. */
    internal open fun requestAlternative(body: JSONObject, cancel: RaceCancel? = null, done: (JSONObject) -> Unit) {
        val diagnostic = trace.Attempt("replacement")
        val device = token
        torrentWorker.execute {
            val answer = runCatching {
                requests.resolve(requireNotNull(device), body, diagnostic, cancel).also {
                    diagnostic.finish(it.optJSONObject("advance")?.optString("reason"))
                }
            }.getOrElse { failure ->
                failedSource(failure).also { diagnostic.finish(it.optString("error"), failure is PlaybackFailure && failure.parsed) }
            }
            main.post { done(answer) }
        }
    }

    /** What the engine saw of a torrent just opened, or that no peer answered for it (#2588). Blocks. */
    private fun observe(engine: TorrentEngine, torrent: JSONObject, file: String, failure: Throwable?) {
        if (file.isBlank()) return
        if (failure is TorrentUnavailable) observations.record(file, TorrentObservation.NO_PEERS)
        else if (failure == null) engine.observe(torrent.getString("infoHash"))?.let { observations.record(file, it) }
    }

    /** What the engine sees of the torrent in play, now and then: a later failure ranks by it. */
    private fun observePlaying(source: Source) {
        val file = source.data.optString("fileId").takeIf { it.isNotBlank() } ?: return
        observeInPlay(source) {
            observations.record(file, it)
            VideoCache.checked(source.url, it.bad)
        }
    }

    private fun parseSource(response: JSONObject): Source {
        val url = response.getString("url")
        val next = response.getInt("next")
        val values = if (response.has("sources")) response.getJSONArray("sources") else null
        val numbers = if (values == null) listOf(next) else List(values.length()) { values.getInt(it) }
        require(url.toHttpUrlOrNull() != null && next in numbers && numbers.all { it > 0 })
        return Source(response, url, next, numbers)
    }

    private fun unavailable() {
        Toast.makeText(this, "Fonte indisponível.", Toast.LENGTH_SHORT).show()
    }

    private fun completePlayback() {
        if (replacing) return
        completedFilm = episode == null && titleId == session.optString("film")
        // A pending source choice belongs to this run, not to a later replay.
        ++resolution
        dropPick()
        media?.restore(0, true)
        // The offer reports the same episode immediately. An interim idle would dismiss the sender confirmation.
        showTransport()
        controls.complete(reportIdle = episode == null || (successor == null && withheld == null))
        refreshControls()
    }

    // Main thread only. List updates keep lookup identity, even when two attempts share a URL.
    private val sourceReads = java.util.WeakHashMap<JSONObject, RaceCancel>()
    private fun beginReads(file: JSONObject) = RaceCancel().also { sourceReads[file] = it }

    private fun endReads() {
        val active = race
        race = null
        active?.cancel()
        sourceReads.values.toList().forEach { it.cancel() }
        sourceReads.clear()
    }

    private fun Source.discardReadsUnlessKeptBy(keep: Source?) {
        if (lookup !== keep?.lookup) sourceReads.remove(lookup)?.cancel()
    }

    private fun stopSource(keep: Source? = null) {
        playingSource?.discardReadsUnlessKeptBy(keep)
        stopLanguageSearch()
        stopImproving()
        loadingTorrent = null
        playingSource = null
        exhausted = false
        ++generation
        replacing = false
        deciding = false
        controls.prepared = null
        prepared = null
        releaseTitle()
        // Who stopped it says next whether another one loads: the phones hear both as one.
        main.post(::report)
    }

    /** What the source on its way does when it does not open, for a wait nothing else ends. */
    private var openingFailed: () -> Unit = {}

    private fun load(id: String, source: Source, previous: Source?) {
        val changing = picking?.takeIf { it.taking || it.back != null }
        if (changing == null) {
            dropPick()
            changingPicture = false
        }
        if (controls.prepared != null) stopSource(previous)
        dropHanded()
        dropRescue()
        only = only?.takeIf { it.source.lookup === source.lookup }
        // A first frame from the device says nothing of the source.
        if (replay == null) outcomes.begin(source.data)
        starts.local(source.local)
        if (source.local) {
            stages.drop()
            slowStart.drop()
        } else stages.via(source.data, kept = replay != null)
        source.data.optJSONArray("originalAudio")?.let { codes ->
            media?.originalAudio = List(codes.length()) { codes.optString(it) }
        }
        source.data.optJSONArray("guessedOriginal")?.let { media?.guessedOriginal = it.strings() }
        loadingTorrent = source.torrent
        loading.sourceType = if (source.torrent != null) "torrent" else "direct"
        val version = generation
        fun wait() {
            loading.connect(sourceNote)
            waitActions()
            if (changing != null) report()
        }
        fun late(ms: Long, act: () -> Unit) {
            main.postDelayed({ if (!ended && version == generation && controls.prepared == null) act() }, ms)
        }
        when {
            changing == null -> wait()
            // The file is ready, and the picture comes in a moment: no loading screen comes over it, and one that does
            // not come is a file that did not open.
            changing.taking -> late(TAKE_MS) {
                lastMedia = "media_stalled" to null
                openingFailed()
            }
            else -> late(SWAP_MS, ::wait)
        }
        val next = source.next
        choices = source.choices
        external = source.url.toHttpUrlOrNull()?.takeIf {
            !source.local && source.torrent == null && !source.data.has("headers") && it.isHttps && it.username.isEmpty() && it.password.isEmpty()
        }?.let {
            Intent(Intent.ACTION_VIEW).setPackage("org.videolan.vlc")
                .setDataAndType(android.net.Uri.parse(source.url), "video/*")
        }
        // Prepared media can still fail before rendering a single frame.
        var rollback = previous
        // A quality she picked goes on through its files, and the ones after them: the source before it is one of these.
        fun goesOn() = picking == null && exact?.anyAudio == true && !source.manual && !source.local && cameFrom == null && remaining > 0
        fun failed() {
            if (ended || version != generation || replacing) return
            // The film broke, and not the file on its way to its place: that one is still waited for.
            val gone = picking?.taking == false && picking?.back == null && controls.prepared != null
            prepared?.takeIf { controls.prepared != null && it.url == source.url }?.let(::keepVoices)
            val goesOn = !source.manual && voicesLeft.listed(source) != null
            // A slow change is over with its film: what comes now is what comes after any other (#4998).
            val slowly = gone && losesSlow()
            val lost = gone && !slowly
            if (!lost) ++resolution
            broke?.let { lastMedia = mediaCode(it) to mediaStatus(it) }
            trace.media(cause = broke?.let(::mediaCode))
            // With two decoders open, one that fails says nothing of its file (#4967).
            val ofTheDevice = gone && picking?.trial.let { it is FileBeside || it is FileInMemory && it.kept != null } &&
                broke?.let(FileBeside::isOfTheDevice) == true
            if (ofTheDevice) trace.note(if (picking?.slow == null) "pick" else "slow", "no_room", "origin" to lastMedia.first)
            else testLink(source)
            // The device refuses the file: the film kept from an earlier wait is over.
            if (!mayReturn && !ofTheDevice) only = null
            if (lost) {
                outcomes.failed(lastMedia)
                main.post { if (version == generation && !ended) loseFilm(source, ofTheDevice) }
                return
            }
            if (slowly) handSlow()
            val restore = rollback.takeUnless { goesOn() }
            // A relay that failed is the same file again, read directly.
            val plain = source.plain()?.takeIf { readsDirectly(broke) }
            val stays = restore == null && !source.local && mayReturn && (controls.prepared != null || only != null)
            // The film is still this file's: the link by itself has not failed yet.
            if (stays && plain != null && replay == null && only == null) only = onlyFile(source)
            if (stays && plain == null) {
                if (replay == null && picking == null && (source.manual && source.url != inPicksPlace || !mayGoOn(source)))
                    return keepPlace(source, broke = broke != null)
                leaveBehind(source)
            }
            loadingTorrent = null
            val hadPicture = controls.prepared != null
            controls.prepared = null
            prepared = null
            if (race?.playing != true) releaseTorrents(keep = restore?.torrent)
            report()
            fileStart.because(lastMedia.first)
            // It did not play: what is left of its opening goes with the search.
            if (plain == null) picking?.slow?.entering = null
            if (plain != null) fileStart.readAgain()
            else broke?.let(fileStart::failed) ?: fileStart.stalled(lastMedia.first)
            if (plain == null) outcomes.failed(lastMedia)
            main.post {
                if (version != generation || ended) return@post
                if (replay != null) return@post leaveReplay(id, dead = false)
                if (source.local) {
                    tellFailure(lastMedia.first, null)
                    localFailed = true
                    stopSource()
                    resolve(id, 0)
                    return@post
                }
                if (plain == null && restore == null && goOnWithOthers(source, hadPicture)) return@post
                if (plain == null) {
                    if (restore == null) dropPick()
                    if (ofTheDevice) leftAsSlow(source) else rememberFailure(source.data)
                    if (restore == null) gaveUp(hadPicture) else deviceTried++
                }
                if (goesOn && plain == null && restore == null) remaining = Int.MAX_VALUE
                val spent = plain == null && restore == null && !source.manual && remaining <= 0 && requestedAudio == null
                // Those above the one she chose in the list count too.
                val from = if (spent && takeBack() || source.manual && source.url == inPicksPlace) 0 else next
                if (plain != null) {
                    // The engine could not relay the link: the player reads it directly.
                    stopSource(plain)
                    // It is still the file that won: the others of its race go on beside it.
                    if (race?.playing == true) raceRequest = resolution
                    load(id, plain, restore)
                    if (only?.place?.trying == true) sayPlace()
                } else if (restore == null && handed.isEmpty() &&
                    ((remaining <= 0 && requestedAudio == null) || source.manual && source.url != inPicksPlace)
                ) {
                    if (!source.manual && asksServer(id)) return@post
                    tellFailure(lastMedia.first, source.data, lastMedia.second)
                    if (returnsToFilm(null)) return@post
                    stopSource()
                    val recovery = PlaybackRecovery.resolver(
                        "no_source", episode = episode != null, tried = deviceTried, others = choices.size > 1
                    )
                    fileActions(recovery.message)
                    showTransport()
                } else if (restore == null) {
                    fellBack = true
                    trace.note("recovery", "next_file")
                    operation = "replacement"
                    raceFiles(id, source.data, next, { resolve(id, from) })
                } else if (cameFrom != null) giveBack(source, restore, lastMedia.first)
                else {
                    val now = picking
                    if (now == null) unavailable()
                    else {
                        now.taking = false
                        now.ending = lastMedia
                        now.back = { nextForPick(id, source) }
                    }
                    stopSource()
                    load(id, restore, null)
                }
            }
        }
        fun ready(current: LivePlayer) {
            // The server may have answered since a play from the device began.
            val shown = playingSource ?: source
            val back = picking?.back
            // Over the film the controls stay as she left them, hidden or not, with the focus where it was.
            val overTheFilm = picking?.taking == true || back != null && !loading.isShown
            val presetCaption = picking?.presetCaption.takeIf { back == null }
            if (back == null) tellSource(shown)
            val hers = isPicked(shown)
            prepared = shown
            behind = null
            lostBy = null
            endVoiceSearch()
            if (originals().any(shown::promises)) originalPlayed = true
            linkPlayed(shown)
            comeBack = emptySet()
            if (shown.manual || hers) pictureStays = true
            shown.data.optString("fileId").takeIf { it.isNotBlank() && !shown.local }
                ?.let {
                    val spoken = language.picked?.let(shown::lacks) == false && inHerQuality(shown)
                    val kept = keptOf(shown)
                    // Its list may say nothing of its voices: the tracks do (#6167).
                    val another = pickedAudio?.let { code -> current.media3?.currentTracks?.lackAudio(listOf(code)) } == true
                    // A voice that did not come is not kept, unless she heard it in this very file.
                    val voice = voiceKept(pickedAudio)?.takeUnless { another || shown.lacks(it) && kept?.playedIn(it) != true }
                    val byHand = shown.manual || kept?.byHand == true
                    // One that plays for her file is no choice of hers, unless she asked for something else.
                    val stays = !byHand && picking.let { now -> now == null || now.slow != null } && chosenFile != null
                    if (!stays) keepLast(FinderStore.LastFile(it, byHand || !another && (spoken || hers), byHand, voice))
                }
            if (episode == null && phone == null) announceFilm(id, shown)
            show(id, shown)
            keepReplay(shown)
            listen(shown)
            whenOpen { url -> if (controls.prepared === current) readFile(shown.copy(url = url)) }
            played = playingResolution(shown.data, shown.next) ?: 0
            if (race?.playing != true) releaseTorrents(keep = shown.torrent)
            active = shown.next
            sourceAction(failed = false)
            controls.prepared = current
            showedQuality(shown)
            changingPicture = false
            presetCaption?.let(::pickCaption)
            // A panel she opened while it loaded stays, now about what plays (#3466).
            refreshPanels()
            loading.done()
            if (!shown.manual && !hers && exact?.anyAudio != true && exact?.marked == null) language.preferred?.let { seekLanguage(shown, it) }
            if (overTheFilm) refreshControls() else showTransport()
            if (back != null) main.post {
                val now = picking?.takeIf { it.back === back && !ended } ?: return@post
                now.back = null
                back()
            }
            lookForTvs()
            // A relayed Real-Debrid link is read through the engine, but named by the link (#1942).
            val identity = shown.direct?.let { thumbnailIdentity(null, it) } ?: thumbnailIdentity(shown.torrent, shown.url)
            val film = playedTitle(id)
            whenOpen { url -> readThumbnails(film, identity, url, current.duration.toLong()) { controls.prepared === current } }
            var credits = false
            var ticks = 0
            var kept = false
            val started = current.currentPosition
            openingPosition = started
            val request = resolution
            watched.opened(started.toLong())
            countSource(shown, hers)
            main.postDelayed(object : Runnable {
                override fun run() {
                    if (ended || controls.prepared !== current) return
                    if (++ticks % OBSERVE_EVERY == 0) {
                        observePlaying(shown)
                        place()?.let { torrentWorker.execute(it) }
                    }
                    if (current.currentPosition - started >= SETTLED_MS) {
                        settledFile = shown.data.optString("fileId").takeIf { it.isNotBlank() }
                        if (titleView?.player?.playbackState != Player.STATE_BUFFERING) race?.settle()
                        if (!kept) keepPlayed(shown)
                        kept = true
                    }
                    if (current.duration > 0) playedShare = current.currentPosition.toDouble() / current.duration
                    watched.at(current.currentPosition.toLong())
                    if (whole.proves(current.currentPosition.toLong(), current.duration.toLong(), watched.ms)) tellKind()
                    improve(request)
                    if (controls.prepared !== current) return
                    tellMissed(shown)
                    remember()
                    val reached = reachedCredits()
                    if (reached && !credits) {
                        savePosition()
                        prepareNext()
                    }
                    credits = reached
                    main.postDelayed(this, 1000)
                }
            }, 1000)
        }
        openingFailed = ::failed
        playTitle(requireNotNull(media), id, version, source, ::ready, ::failed, first = previous == null) {
            // A manual switch is final at the first frame. An automatic upgrade keeps its trial backup.
            if (cameFrom == null) rollback?.discardReadsUnlessKeptBy(source)
            rollback = null
            improved(source)
        }
        bringCaptions()
    }

    /** What the player shows of the title around [source]: the next episode, the synopsis, the name. */
    private fun show(id: String, source: Source) {
        prepared = source
        active = source.next
        playerDownload?.navigation(source.data)
        if (episode == null && id == titleId) source.data.optJSONObject("details")?.let { filmDetails = it }
        describeTitle()
        showQuality()
        refreshControls()
        if (source.data.optBoolean("more")) lateFiles.list(id)?.let { join(id, source, it) } ?: lateFiles.ask(id)
    }

    /** The files of the addons that answered after [source] began (#3239), in [list], join its own; it plays on. */
    private fun join(id: String, source: Source, list: JSONObject) {
        val details = list.getJSONArray("sourceDetails")
        val file = source.data.optString("fileId")
        val next = (0 until details.length()).firstNotNullOfOrNull { i ->
            details.optJSONObject(i)?.takeIf { it.optString("fileId") == file }?.optInt("next")
        } ?: return
        val data = JSONObject(source.data.toString()).put("next", next)
            .put("sources", list.optJSONArray("sources")).put("sourceDetails", details)
        data.remove("more")
        val whole = runCatching { parseSource(data) }.getOrNull() ?: return
        val shown = source.copy(data = data, next = next, choices = whole.choices)
        choices = shown.choices
        if (playingSource === source) playingSource = shown
        show(id, shown)
        refreshPresets()
    }

    /**
     * The files of the addons still searching when the resolver answered (#3239), asked for once beside the play:
     * they join the race for the first picture (#3359), then the list of the source that plays.
     */
    private val lateFiles = object {
        /** What the resolver numbers and ranks the files by: a list asked for with another is not this one's. */
        private var asked: List<Any?>? = null
        private var answer: JSONObject? = null
        private fun question(id: String) = listOf(id, playedTitle(id), chooser, ceiling, exact?.height, exact?.anyAudio, exact?.marked, heldVoice, language.avoided)

        fun coming(id: String) = asked == question(id) && answer == null
        fun list(id: String) = answer?.takeIf { asked == question(id) }

        /** Asks for the list; [again] when the source that plays already has one, in another order. */
        fun ask(id: String, again: Boolean = false) {
            val question = question(id)
            if (asked == question && !again) return
            asked = question
            answer = null
            requestAlternative(resolverBody(id, 0, null, false, emptySet()).put("list", true)) { response ->
                if (ended || asked !== question || answer != null) return@requestAlternative
                // The next answer with more to come asks again.
                if (response.optJSONArray("sourceDetails") == null) return@requestAlternative run { asked = null }
                answer = response
                listed(id, response)
                val going = race?.takeIf { raceRequest == resolution }
                if (going != null) {
                    val late = beyond { file -> going.has { it.getString("fileId") == file } }
                    going.join(joining(late, going.activeTap?.takeIf { episode != null }))
                }
                val source = prepared ?: return@requestAlternative
                if (list(id) != null && (again || source.data.optBoolean("more"))) join(id, source, response)
                if (again) refreshPanels()
            }
        }

        /** Those that may still be tried, best first, but the ones already [known]. */
        fun beyond(known: (String) -> Boolean) = list(titleId)?.let {
            raceable(it, null)
        }.orEmpty().filterNot { known(it.getString("fileId")) }
    }

    /**
     * The notice after a source switch (#2097): the one she chose, or the one that took over from a
     * source that did not open or that stopped. The first source of a title is not a switch.
     */
    private fun tellSource(source: Source) {
        val switched = active != 0 && active != source.next
        val left = change.left.takeIf { fellBack || switched && !chosenSource }
        // The same source again, as when a better one did not start, is still in the place it took.
        if (fellBack || switched || chosenSource || active == 0) previous = left
        // A quality she picked for this play may leave her language, too, once nothing in it is left.
        val lost = wantedAudio?.takeIf { it != toldLanguage && exact?.anyAudio == true && !source.manual && source.audioTag != null }
        val missed = (voicesKept?.lost?.takeUnless(source::promises) ?: missedLanguage ?: lost)?.takeIf { wanted -> source.audioTag?.let { speaksLanguage(JSONArray().put(it), wanted) } != true }
        missedLanguage = null
        // Once for a pick: each file after it is told as any other.
        if (missed != null) toldLanguage = missed
        val without = missed?.let { PlaybackRecovery.missedNote(it, source.audioTag) }
        picking?.let { now ->
            now.slow?.let { return leftSlow(now, it, source) }
            // Told below, as any change of the player's own.
            if (now.better) return@let dropPick()
            val notice = pickOpened(now, source, without)
            if (now.pick.kind != PickKind.VOICE) mayRise()
            dropPick(notice)
            chosenSource = false
            fellBack = false
            return
        }
        if (quietChoice && !fellBack) {
            chosenSource = false
            return
        }
        val notices = listOfNotNull(without, qualityTold(source))
        if (notices.isNotEmpty()) {
            chosenSource = false
            fellBack = false
            return notices.forEach(::tell)
        }
        if (chosenSource || switched || left != null) {
            val label = sourceLabel(source.data.optJSONArray("sourceDetails"), source.next) ?: sourceNumber(source.next)
            tell(switchNotice(Switch.Source(label, left)))
        }
        chosenSource = false
        fellBack = false
    }

    /** A short notice over the player: which source, audio or subtitle took over (#2097). */
    private fun tell(notice: String) {
        if (fromPhone) return
        Toast.makeText(this, notice, Toast.LENGTH_SHORT).show()
    }

    /** The TV names the film it plays, and tells the app shell. */
    private fun announceFilm(id: String, source: Source) {
        if (filmTitle == null) filmTitle = source.data.optString("title").takeIf { it.isNotBlank() }
        if (handoff != null) return
        FinderHost.reactContext(this)?.emitDeviceEvent("FinderPlaying", Arguments.createMap().apply {
                putString("id", id)
                putString("title", filmTitle)
            })
    }

    internal open fun requestSource(body: JSONObject, done: (JSONObject?) -> Unit) {
        val request = resolution
        val journey = trace
        val initial = operation
        operation = "selection"
        val single = once
        once = false
        val asked = SystemClock.elapsedRealtime()
        val restore = checkpoint == null && !unsaved && coming == null
        val progress = if (handoff == null) body else JSONObject(body.toString())
            .put("attendees", session.getJSONArray("attendees"))
        if (coming != null) comingPlace = progress
        worker.execute {
            if (ended || request != resolution) return@execute
            fun attempt(step: String): JSONObject {
                val diagnostic = journey.Attempt(step)
                return runCatching {
                    requests.resolve(requireNotNull(token), body, diagnostic).also {
                        diagnostic.finish(it.optJSONObject("advance")?.optString("reason"))
                    }
                }.getOrElse { failure ->
                    val answer = failedSource(failure)
                    diagnostic.finish(answer.optString("error"), failure is PlaybackFailure && failure.parsed)
                    answer
                }
            }
            val local = availableCopy(body) != null
            val first = if (!local) attempt(initial) else {
                val data = JSONObject().put("local", localSource)
                if (body.has("episodeId")) {
                    val navigation = runCatching {
                        requests.resolve(requireNotNull(token), JSONObject(body.toString()).put("navigationOnly", true))
                    }.getOrElse { failure ->
                        if (failure is PlaybackFailure && failure.status in 400..499) {
                            main.post { if (!ended && request == resolution) done(failedSource(failure)) }
                            return@execute
                        }
                        null
                    }
                    data.put("nextEpisode", navigation?.optJSONObject("nextEpisode"))
                    data.put("stillToAir", navigation?.opt("stillToAir"))
                    data.put("allEpisodes", navigation?.optJSONArray("allEpisodes"))
                    data.put("seasonEpisodes", navigation?.optJSONArray("seasonEpisodes"))
                }
                data
            }
            val source = if (!single && !revoked && !ended && request == resolution &&
                !body.optBoolean("manual") && first.optString("error") in setOf("network_error", "network_timeout", "gateway_error")) attempt("retry") else first
            if (ended || request != resolution) return@execute
            starts.stage(StartStage.LIST, asked)
            val found = local || source.has("url") || source.has("torrent")
            // Where she stopped is read apart from the source (#2092): a failed read is not a failed source.
            val replaying = replay
            // With its first file refused, one of the others it names plays with no other answer from here (#4109).
            val plays = found || source.has("advance")
            val listed = SystemClock.elapsedRealtime()
            val saved = if ((!plays && replaying == null) || !restore) null else runCatching {
                retryPositions()
                check(!revoked)
                requests.position(requireNotNull(token), progress)
            }
            if (saved != null) starts.stage(StartStage.PROGRESS, listed)
            main.post {
                if (ended || request != resolution) return@post
                val position = saved?.getOrNull()
                // A film in play knows where it is.
                if (saved != null && position == null && replaying == null && picking == null) return@post askPosition(body, source, done)
                position?.let {
                    if (replaying == null) media?.restore(it.getInt("position")) else followPosition(replaying, it.getInt("position"))
                    checkpoint = PlaybackCheckpoint(it, retries)
                }
                if (plays) handOver()
                done(source)
            }
        }
    }

    /** A launch position belongs to one film or episode, even if a phone sends another before a source opens. */
    private val handedOver: JSONObject?
        get() = session.optJSONObject("resume")?.takeIf {
            titleId == session.optString("film") && episode?.id == session.optJSONObject("episode")?.optString("episode")
        }
    private var handedOverUsed = false

    /** The browser's place, or the other player's, once, over the saved position, on the first source found. */
    private fun handOver() {
        sentPlace?.let { media?.restore(it) }
        sentPlace = null
        val place = handedOver?.takeUnless { handedOverUsed } ?: return
        handedOverUsed = true
        media?.restore(place.optInt("position").coerceAtLeast(0), !place.optBoolean("paused"))
        if (place.optBoolean("subtitlesOff")) media?.turnCaptionsOff()
    }

    /** A resolver request that failed, as the answer the screen reads: its code and HTTP status (#2147). */
    private fun failedSource(failure: Throwable): JSONObject {
        val answer = JSONObject().put("error", when (failure) {
            is PlaybackFailure -> failure.reason
            is java.net.SocketTimeoutException, is java.io.InterruptedIOException -> "network_timeout"
            is java.net.UnknownHostException, is java.net.ConnectException -> "network_offline"
            is java.io.IOException -> "network_error"
            else -> "app_error"
        })
        if (failure is PlaybackFailure) answer.put("tried", failure.tried).put("status", failure.status)
            .put("failures", failure.failures).put("asks", failure.asks).put("notAired", failure.notAired)
            .put("fileId", failure.look?.file).put("unsure", failure.look?.unsure).put("unknown", failure.look?.unknown)
            .put("cameraOnly", failure.recordings != null).put("sourceDetails", failure.recordings)
        return answer
    }

    /**
     * The source was found but not where she stopped (#2092): "Tentar de novo" reads it again, "Começar do início"
     * plays from 0 and saves no position in this play, so the saved one stays.
     */
    private fun askPosition(body: JSONObject, source: JSONObject?, done: (JSONObject?) -> Unit) {
        // From here the wait is hers.
        stages.drop()
        slowStart.drop()
        starts.asked()
        if (controls.prepared == null) {
            showTransport()
            loading.message(PlaybackRecovery.Position.MESSAGE)
        } else Toast.makeText(this, PlaybackRecovery.Position.MESSAGE, Toast.LENGTH_LONG).show()
        val request = resolution
        loadingChoice = Pair({
            starts.answered()
            loading.search()
            requestSource(body, done)
        }, {
            starts.answered()
            unsaved = true
            sourceNote = PlaybackRecovery.Position.FROM_START
            media?.restore(0)
            if (request == resolution) done(source)
        })
        loading.offer(PlaybackRecovery.Position.RETRY, PlaybackRecovery.Position.START)
        focusAction()
    }

    override fun onSaveInstanceState(state: Bundle) {
        super.onSaveInstanceState(state)
        if (isChangingConfigurations) state.putString(STARTS, starts.save())
    }

    override fun onPictureInPictureModeChanged(active: Boolean, config: Configuration) {
        super.onPictureInPictureModeChanged(active, config)
        phone?.pictureMode(active)
    }

    override fun finish() {
        if (isFinishing) return
        toTv?.closed()
        toTv = null
        // The Casa ended the session: she did not leave.
        if (revoked) {
            stages.drop()
            slowStart.drop()
            starts.failed(StartFailure.REFUSED)
        } else {
            // Made again by Android, it goes on.
            if (!isChangingConfigurations) starts.left()
            fileStart.leave(LeftFile.CLOSED)
            stages.left()
            slowStart.left()
        }
        prepared?.let { tellMissed(it, leaving = true) }
        cancelBackup()
        endReads()
        picking?.trial?.cancel()
        picking?.slow?.drop()
        picking = null
        stopLanguageSearch()
        stopImproving()
        if (::loading.isInitialized) {
            // A phone that opened without a title leaves before it has its controls.
            if (::overlay.isInitialized) letScreenGo()
            cancelOpening()
            // The TV shows it until the page is there: hidden now, she saw half a second of dark (#3327).
            if (!isTelevision()) loading.cancel()
        }
        resultPosition()?.let { position ->
            val state = JSONObject().put("film", session.getString("film"))
                .put("person", chooser)
                .put("position", position)
                .put("completed", completedFilm)
            episode?.report(state)
            played?.takeIf { it > 0 }?.let { state.put("resolution", it) }
            setResult(RESULT_OK, Intent().putExtra("playback", state.toString()))
        }
        if (download != null && !paused) savePosition()
        uploadHeard()
        stopReading()
        if (monitoring != null) {
            if (!paused) savePosition()
            monitoring?.close()
            monitoring = null
            ++resolution
            fileStart.because("closed")
            if (::stage.isInitialized && !holdFrame()) {
                stopSource()
                report()
            }
        }
        super.finish()
        if (isTelevision()) cutToPage()
    }

    /** On the TV the film stops on its last frame until the page is over it: taken away now, she saw the dark behind it.
     * A TV that was disconnected shows nothing more. */
    private fun holdFrame(): Boolean {
        val player = titleView?.player?.takeIf { isTelevision() && !revoked } ?: return false
        player.pause()
        ++generation
        controls.prepared = null
        report()
        return true
    }

    /** The page comes in one frame, not through Android's fade from dark. */
    private fun cutToPage() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        else overridePendingTransition(0, 0)
    }

    /**
     * Where the film stopped: the playing source, else the last one that played. The TV hands it back
     * too, so Continuar asks for the quality that played, as on the phone (#2189).
     */
    private fun resultPosition(): Int? {
        if (handoff != null || revoked || offline || played == null || !session.has("film")) return null
        if (completedFilm) return 0
        if (controls.prepared != null && controls.player == null) return 0
        remember()
        return media?.positionMs?.toInt()
    }

    /** Starts the seek-bar thumbnails of what plays, a file of [film] (a film or an episode); [still] says the title is still the one on screen. */
    private fun readThumbnails(film: String, identity: String, url: String, durationMs: Long, still: () -> Boolean) {
        thumbnails.stop()
        if (!ended && still()) thumbnails.start(film, identity, url, durationMs)
    }

    /**
     * The film has [THUMBNAILS_AHEAD_MS] ahead, in memory and on the disk (#3722), or all it can hold: near its end, or with a file so heavy that
     * the player's memory is full before that and the disk takes no more (#3723). A jump empties the player: then the film comes first.
     */
    private fun networkToSpare(): Boolean {
        val player = titleView?.player ?: return false.also { plenty.holds(0, false) }
        val disk = media?.ahead
        val full = !player.isLoading && disk?.more != true && (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_ENDED)
        val held = heldBy(player)
        plenty.holds(held, full)
        return full || held >= THUMBNAILS_AHEAD_MS
    }

    /** What lets the speech of the file be read beside the film, looked at twice a second. */
    private val plenty = Plenty()

    /** The player that shows the next file already, on its way to be the title's (#4616). */
    private var besideReady: FileBeside.Shown? = null
    /** What listens to the film in play: its player may go on with another file (#5003). */
    private var titleListener: Player.Listener? = null
    /** The view of the file it took over from, until the new picture is in its place. */
    private var leaving: PlayerView? = null
    /** Its player is gone already, and the picture stays until the next one comes. */
    private var leavesAtPicture = false

    private fun leftBehind() {
        leaving?.let(::leave)
        leaving = null
        leavesAtPicture = false
    }

    private fun releaseTitle() {
        cancelBackup()
        ageRating?.leave()
        leftBehind()
        pictureHeight = null
        thumbnails.stop()
        replayAddress?.close()
        replayAddress = null
        val view = titleView ?: return
        media?.late = null
        val same = besideReady?.memory != null && besideReady?.view === view
        // What waits in this player's memory goes with it.
        if (!same) (picking?.trial as? FileInMemory)?.lost()
        media?.speechSync = null
        media?.checkingOriginal = null
        val before = watch
        watch = null
        stutterWatch?.end(android.os.SystemClock.elapsedRealtime())
        stutterWatch = null
        titleView = null
        fileStart.released()
        offlineTracks = null
        val heard = titleListener
        titleListener = null
        if (same) {
            heard?.let { view.player?.removeListener(it) }
            before?.let { (view.player as? androidx.media3.exoplayer.ExoPlayer)?.removeAnalyticsListener(it) }
            return
        }
        if (besideReady != null) {
            leaving = view
            heard?.let { view.player?.removeListener(it) }
            before?.let { (view.player as? androidx.media3.exoplayer.ExoPlayer)?.removeAnalyticsListener(it) }
            return
        }
        val player = view.player
        view.player = null
        player?.release()
        val phone = phone
        if (phone != null) phone.clear() else stage.removeView(view)
    }

    /** [shown] has the title from here on, and the file before it goes once the new picture is in its place. */
    private fun enter(shown: FileBeside.Shown, playback: TitlePlayback, waiting: Boolean) {
        val old = leaving
        // One sound passed on undecoded goes out at a time.
        if (playback.volume.undecoded) old?.player?.release()
        else old?.player?.let { player ->
            player.volume = 0f
            player.playWhenReady = false
        }
        shown.backstage?.enter(shown.player)
        shown.player.setPlaybackSpeed(playback.speed)
        shown.player.playWhenReady = !waiting && playback.playWhenReady
        shown.view.postDelayed({
            if (leaving === old) {
                old?.let(::leave)
                leaving = null
            }
        }, LEAVING_MS)
    }

    /** [shown] holds its file with no decoder: the film's goes first, and its last picture stays until the next (#5004). */
    private fun enterAlone(shown: FileBeside.Shown, playback: TitlePlayback) {
        leaving?.let {
            it.setKeepContentOnPlayerReset(true)
            val player = it.player
            it.player = null
            player?.release()
            leavesAtPicture = true
        }
        shown.backstage?.enter(shown.player)
        shown.player.setPlaybackSpeed(playback.speed)
    }

    private fun playTitle(
        playback: TitlePlayback, id: String, version: Int, source: Source, ready: (LivePlayer) -> Unit,
        fallback: () -> Unit, first: Boolean, rendered: () -> Unit
    ) {
        stallWatch = StallWatch()
        recoveringReserve = false
        slowWatch.again()
        stops = Stops()
        arrivedAt = 0
        playingSource = source
        broke = null
        if (!source.local) fileStart.begin(source.route, playback.arrivals.total)
        trace.note("source", when {
            source.manual -> "manual"
            replay != null -> "kept"
            fellBack -> "replacement"
            else -> "automatic"
        }, "format" to if (source.local) "download" else if (source.torrent != null) "torrent" else "direct")
        // Nothing was asked for a kept file or a copy.
        if (!source.local && replay == null) networkSpeed?.single()?.let { speed ->
            trace.note("network", networkFit(source.data.optJSONArray("sourceDetails"), source.next), "speed" to speed, "route" to source.route)
        }
        val shown = besideReady
        besideReady = null
        val view = shown?.view ?: titleView(this, playback)
        playback.subtitleFailure = { reason ->
            trace.note("track", reason)
            tellFailure("wrong_subtitle")
        }
        playback.resounded = { trace.note("track", "sound_restarted") }
        playback.unread = { trace.note("read_ahead", it.kind(), "status" to it.status()) }
        val media = shown?.player ?: view.createTitlePlayer(playback, source.url, source.video, switching = changingPicture)
        attach(view, placed = shown != null, same = shown?.memory != null && shown.backstage == null)
        val phone = phone
        val query = source.data.optJSONObject("speechQuery")
        val device = token
        playback.speechSync = if (query == null || device == null) null else
            SpeechSync(playback, query, source.subtitles, main, torrentWorker,
                { alignSpeech(device, source.subtitleFile?.naming(it) ?: it) }, { refreshPanels() }, { playback.file?.styled?.takeIf { it.url == source.url }?.lines },
                { audio, cancelled -> speechAhead(source, playback, audio, cancelled) }) {
                if (picking == null) overlay.tellPick(switchNotice(it))
            }
        playback.timesChanged = { keepTimes(playback, source) }
        playback.undos = store.undone.of(source.data.optString("fileId"))
        val journey = trace
        // Bound below, once the player's own way out is.
        var leaveSilent = {}
        val watching = PlayWatch(media, playback, { language.preferred }, { source.promises(it) },
            { step, reason, said -> journey.note(step, reason, *said) }) { code, chosen ->
            if (code == "media_silent") whole.failed()
            tellFailure(code, chosen = chosen)
            if (code == "media_silent") leaveSilent()
        }
        watch = watching
        starts.watch(media, playback)
        stutterWatch?.end(android.os.SystemClock.elapsedRealtime())
        playback.startedWith = 0
        stutterWatch = StutterWatch(changed = watched.ms > 0) { code -> holdFailure(code, source).let { tell -> { said -> tell("stutter", said) } } }
        // Its sound alone would play, over a black screen.
        var dark = false
        // Keep the player paused until Media3 confirms the override, even on replacement.
        // One she picked stays, also when it opens again (#5256).
        val verifyOriginal = casting != null || (language.originalOnly && !source.manual && !isPicked(source) && !playback.audioPicked)
        playback.checkingOriginal = media.takeIf { verifyOriginal }
        val picture = PictureWatch()
        val from = playback.positionMs
        fun broken(error: PlaybackException) {
            stopComparisons()
            broke = error
            whole.failed()
            remember()
            // The next file goes on from where this one opened if nothing of it was seen, and else from the same place (#4094).
            if (dark && !picture.shown && media.currentPosition - from in 0..UNSEEN_MS) playback.restore(from.toInt())
            savePosition()
            fallback()
        }
        fun leaveDark(error: PlaybackException) {
            dark = true
            media.stop()
            broken(error)
        }
        leaveSilent = {
            if (givesWayInSilence(source)) {
                passedOver++
                broken(noSound())
            }
        }
        fun wrongPicture(height: Int?): Boolean {
            val fixed = exact?.takeIf { it.now }?.height ?: return false
            if (episode == null || source.manual || (picking != null && !changingPicture) || height == fixed || dark) return false
            trace.note("picture", "missed_quality", "route" to source.route)
            leaveDark(PlaybackException("missed_quality", null, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED))
            return true
        }
        val promised = (playingResolution(source.data, source.next) ?: 0) > 0
        lookForPicture = { now -> if (!dark) (missingPicture(picture, media, promised, now) ?: picture.crawling(now, drawnBy(media)))?.let(::leaveDark) }
        val listener = object : Player.Listener {
            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (ended || titleView !== view || videoSize.height <= 0) return
                if (wrongPicture(pictureQuality(videoSize.width, videoSize.height).takeIf { videoSize.width > 0 })) return
                pictureHeight = pictureQuality(videoSize.width, videoSize.height)
                showQuality()
                if (controls.prepared != null) showedQuality(playingSource ?: source)
            }

            override fun onRenderedFirstFrame() {
                if (ended || titleView !== view) return
                if (wrongPicture(pictureHeight)) return
                picture.shown = true
                if (leavesAtPicture) leftBehind()
                fileStart.shown()
                outcomes.rendered()
                whole.shown(media.currentPosition)
                stages.rendered()
                slowStart.rendered()
                replay?.open()
                rendered()
                arrived()
            }

            /** The film's own item is set before it begins: one after that only brings a subtitle. */
            override fun onMediaItemTransition(item: androidx.media3.common.MediaItem?, reason: Int) {
                if (titleView === view && reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED) stutterWatch?.setAgain()
            }

            override fun onPlayWhenReadyChanged(playing: Boolean, reason: Int) {
                if (titleView === view) filmTurned(media)
                if (titleView === view && !playing) {
                    dropSlow()
                    stopComparisons()
                    resetStops()
                    ageRating?.leave()
                }
                // The floating window's button, or another app that takes the sound.
                if (titleView === view && changingPicture && controls.prepared == null && playback.checkingOriginal !== media)
                    playback.restore(playback.positionMs.toInt(), playing)
            }

            override fun onTracksChanged(tracks: Tracks) {
                if (ended || titleView !== view || dark) return
                trackRevision++
                noPicture(tracks)?.let { return leaveDark(it) }
                playback.speechSync?.select(playback.listed(tracks))
                if (tracks.groups.isNotEmpty() && replay?.aligned == false) {
                    // The picture can only start at a whole frame, some seconds apart: decoding from there
                    // to the exact place would take longer than everything else (#2846).
                    replay?.aligned = true
                    watching.toWholeFrame()
                    media.setSeekParameters(androidx.media3.exoplayer.SeekParameters.PREVIOUS_SYNC)
                    media.seekTo(media.currentPosition)
                    media.setSeekParameters(androidx.media3.exoplayer.SeekParameters.DEFAULT)
                }
                if (tracks.groups.isNotEmpty()) {
                    stages.mark("firstBytes")
                    fileStart.came()
                    if (casting != null && playback.checkingOriginal !== media && tracks.available(C.TRACK_TYPE_AUDIO).none { track ->
                        track.group.isTrackSelected(track.index) && originals().any { language(it) == language(track.language) }
                    }) {
                        // Set first: the pause is the check's, not hers.
                        playback.checkingOriginal = media
                        media.pause()
                    }
                    val checking = playback.checkingOriginal === media
                    val original = if (!checking) emptyList() else tracks.available(C.TRACK_TYPE_AUDIO).filter { track ->
                        (if (casting == null) language.order else originals()).any { language(it) == language(track.language) }
                    }
                    if ((checking || first) && passOver(source, tracks, media.duration, checking && original.isEmpty())) {
                        dark = true
                        return
                    }
                    playback.selectTracks(media, tracks, source.said)
                    tellUnknown(playback)
                    if (checking && original.any { it.group.isTrackSelected(it.index) }) {
                        playback.checkingOriginal = null
                        media.playWhenReady = playback.playWhenReady
                        if (casting != null && media.playbackState == Player.STATE_READY) onPlaybackStateChanged(Player.STATE_READY)
                    }
                }
                // A pick in the panel applies only once Media3 reselects: its check follows here.
                refreshPanels()
                watching.tracks(tracks)
                report()
            }

            override fun onPlayerError(error: PlaybackException) {
                if (ended || titleView !== view || dark) return
                if (error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
                    error.errorCode == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT) {
                    tellDelivery(source, "failed")
                }
                broken(error)
            }

            override fun onEvents(player: Player, events: Player.Events) {
                if (ended || titleView !== view || replacing) return
                if (events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED)) phone?.refreshAction()
                if (events.contains(Player.EVENT_IS_PLAYING_CHANGED) ||
                    events.contains(Player.EVENT_POSITION_DISCONTINUITY)) report()
                if (player.playbackState == Player.STATE_READY && !player.playWhenReady &&
                    (events.contains(Player.EVENT_PLAY_WHEN_READY_CHANGED) || events.contains(Player.EVENT_POSITION_DISCONTINUITY) ||
                        events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED))) savePosition()
            }

            override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                if (ended || titleView !== view) return
                watching.moved(new.positionMs, reason)
                // The same place again is a new try of the file, and before the picture nobody jumped.
                if (reason == Player.DISCONTINUITY_REASON_SEEK && controls.prepared != null && new.positionMs != old.positionMs) {
                    val now = android.os.SystemClock.elapsedRealtime()
                    // A trial may answer before followSlow sees the jump.
                    dropSlow()
                    stallWatch.jumped(now)
                    arrival.jumped()
                    resetStops()
                    stutterWatch?.jumped(now, new.positionMs)
                    playback.arrivals.jumped(now)
                    // A torrent's engine counts the thumbnail's bytes as well: they would pass for the film's.
                    thumbnails.jumped()
                }
                if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) {
                    dropSlow()
                    stopComparisons()
                    playback.speechSync?.seek()
                    nextEpisode.clear()
                }
            }

            override fun onPlaybackStateChanged(state: Int) {
                if (ended || titleView !== view || dark) return
                filmTurned(media, ready = state == Player.STATE_READY)
                if (state == Player.STATE_BUFFERING) nextEpisode.clear()
                if (state == Player.STATE_ENDED) {
                    if (controls.player == null || replacing) return
                    tellDelivery(source, "completed")
                    completePlayback()
                    phone?.refreshAction()
                    offerEnding(id, source, view)
                } else if (state == Player.STATE_READY) {
                    if (casting != null && playback.checkingOriginal === media) return
                    if (soundAlone(media.currentTracks)) return
                    stages.ready()
                    watching.ready()
                    only?.place?.goesOn()
                    if (recovering) {
                        journey.note("recovery", "playing")
                        recovering = false
                        // The same file goes on. Another still has to say which voice was lost.
                        if (controls.prepared != null) keptVoices = null
                        sourceAction(false)
                        loading.done()
                    }
                    completedFilm = false
                    decided = null
                    deciding = false
                    nextEpisode.clear()
                    val current = controls.titleReady { LivePlayer(media, id, version, source.next, playback).also { it.touched = starts::interrupted } } ?: return
                    ready(current)
                    phone?.refreshAction()
                    if (reachedCredits()) savePosition()
                    report()
                }
            }
        }
        media.addListener(listener)
        titleListener = listener
        keepSubtitleDelay(playback, source)
        // Even when lookup wins the race, WebVTT must fail independently of the video.
        fun captions() = playback.attachSubtitles(media, source.subtitles, main, torrentWorker, requests::webVtt, source.said)
        shown?.memory?.let {
            playback.adopt(source.url, emptyList())
            if (shown.backstage != null) enterAlone(shown, playback)
            it.take(verifyOriginal)
            captions()
            return
        }
        if (shown != null) {
            playback.adopt(source.url, emptyList())
            enter(shown, playback, verifyOriginal)
            captions()
            // What it said before it was the title's.
            listener.onVideoSizeChanged(media.videoSize)
            listener.onTracksChanged(media.currentTracks)
            listener.onPlaybackStateChanged(media.playbackState)
            listener.onRenderedFirstFrame()
            return
        }
        playback.open(media, source.url)
        captions()
        if (playback.checkingOriginal === media) media.playWhenReady = false
        media.setPlaybackSpeed(playback.speed)
        media.prepare()
    }

    private var paused = false

    override fun onResume() {
        super.onResume()
        paused = false
    }

    override fun onPause() {
        paused = true
        resetStops()
        if (nextEpisode.counting) nextEpisode.cancelCountdown()
        savePosition()
        super.onPause()
    }

    override fun onStop() {
        // PiP can keep playing after onPause.
        if (phone != null) savePosition()
        super.onStop()
        finish()
        // The page is over it: another film may need its decoder before Android ends this one.
        if (isTelevision() && ::stage.isInitialized) {
            picking?.trial?.cancel()
            betterTrial?.cancel()
            fileStart.because("closed")
            releaseTitle()
        }
    }

    override fun onDestroy() {
        endReads()
        qualityOffer?.dismiss()
        qualityOffer = null
        if (::loading.isInitialized) loading.cancel()
        problem?.dismiss()
        incoming?.cancel()
        playerDownload?.close()
        picking?.trial?.cancel()
        picking?.slow?.drop()
        dropRescue()
        betterTrial?.cancel()
        picking = null
        flushAppearance()
        nextEpisode.clear()
        monitoring?.close()
        ++generation
        main.removeCallbacksAndMessages(null)
        runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(network) }
        connecting?.close()
        host?.detach(controlled)
        controls.prepared = null
        worker.shutdown()
        fileStart.because("closed")
        if (::stage.isInitialized) releaseTitle()
        // Once its player is gone: one that still reads would ask the host for what is taken away.
        filmBytes?.cancel()
        filmBytes = null
        cameFrom = null
        moved = null
        releaseTorrents(keep = null)
        leaveEngine()
        super.onDestroy()
    }
}

/** The start in progress, for the player Android makes in the place of this one (#4327). */
private const val STARTS = "starts"
/** What a source has for the subtitle language of one viewing: the title's next play starts without it. */
private val ASKED_KEYS = listOf("askedIn", "askedSubtitles")
/** The film that comes back to its place has this long to show its picture before the loading screen comes. */
private const val SWAP_MS = 1_000L
/** The gravações de cinema offered at once (#4331): the best, on a screen with room for them. */
private const val MOST_RECORDINGS = 8
/** How long the end waits for the site to decide on a withheld episode: `AIRED_WAIT_MS` in `dates.ts` (#4691). */
private const val AIRED_WAIT_MS = 5_000L
/** The file ready beside the film has this long to show its picture before the film comes back. */
private const val TAKE_MS = 10_000L
/** The film stays this long under the picture that took its place, which takes a frame or two to grow. */
private const val LEAVING_MS = 100L
/** A file left for its missing picture gives back this much of the film at most. */
private const val UNSEEN_MS = 20_000L
/** Film held ahead for the seek-bar thumbnails to use the network. */
private const val THUMBNAILS_AHEAD_MS = 20_000L
/** Files passed over for their language before one plays as it is. */
private const val MOST_PASSED_OVER = 5
/** How much of a source plays before most of the others the race got ready close. */
private const val SETTLED_MS = 20_000L
/** Half seconds a play from the device waits for the engine to bring a byte it lacks; then the others are tried. */
private const val REPLAY_WAITS = 12
/** Half seconds a kept link has to show its first frame; then the title is searched for again. */
private const val LINK_WAITS = 16
/** How long a play from the device waits to ask the server again, when it could not. */
private const val CONFIRM_AGAIN_MS = 5_000L
/** The failures the server means (#2930): the web's `refuses`. */
private val REFUSALS = setOf("rules", "session", "profile", "playback")
private val ENDED_LOGIN = setOf(401, 410)
/** The server refuses the play itself: no account, no permission, a login that ended. */
private val REFUSED = setOf(401, 403, 410)
/** What a kept source keeps of itself when the server answers again: what was read of its file. */
private val OF_THE_FILE = listOf("url", "torrent", "subtitles", "subtitleFile", "subtitleNeeds", "speechQuery")
private val OF_THE_TITLE = listOf("title", "details")

/** The next steps of a failed play that leave the player for the app (#2171). */
private val LEAVING = setOf("settings", "casa", "signin", "terms")

/** Seconds between two looks at the torrent in play (#2588). */
private const val OBSERVE_EVERY = 5

/** On an answer whose link this viewing already had (#4616). */
private const val KEPT_LINK = "keptLink"
/** What has to be the same for a link to serve again: the title, who watches and how high they may go. */
private val SAME_PLAY = listOf("film", "episodeId", "season", "episode", "household", "attendees", "maxResolution")
/** Files of a quality she asked for that get ready together, with the film in play (#2499). */
private const val PICKED_AT_ONCE = 2
