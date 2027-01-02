package cloud.temestudo.finder

import android.content.Context
import android.os.Handler
import android.os.SystemClock
import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.video.VideoFrameMetadataListener
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

/** How she asked for the film, and when, by `SystemClock.elapsedRealtime()`. */
internal class StartIntent(val trigger: StartTrigger, val at: Long) {
    companion object {
        /** More than she waits between a tap and the player. The device's clock was set meanwhile. */
        private const val LONGEST_MS = 120_000L

        /** What `app-start-intent.ts` says of a tap, on the clock of the player. */
        fun of(said: JSONObject?, now: Long = SystemClock.elapsedRealtime(), date: Long = System.currentTimeMillis()): StartIntent? {
            val trigger = StartTrigger.entries.find { it.key == said?.optString("trigger") } ?: return null
            val waited = date - (said?.optLong("pressed") ?: 0)
            return StartIntent(trigger, now - (if (waited in 0..LONGEST_MS) waited else 0))
        }

        /** The same of [said] as it was written. One nobody can read opens the film as if nothing was said. */
        fun read(said: String?) = StartGuard.measure { of(said?.let(::JSONObject)) }
    }
}

/**
 * The playback starts of one player (#4327, spec #4323), by the rules at the head of packages/finder/playback-start.ts.
 * The player says what happens; whether the film moves and is heard comes from [FilmEye]. Nothing here changes what plays,
 * nor throws at it: what breaks ends that start as unmeasured. Main thread, but [stage].
 */
internal class PlaybackStarts(
    private val mode: () -> String,
    private val controlled: () -> Boolean,
    private val main: Handler,
    private val clock: () -> Long,
    /** Keeps a report on the device; `leaves`: and sends it. */
    private val keep: (report: JSONObject, leaves: Boolean) -> Unit,
    private val newStart: (String?) -> Unit,
    /** The measuring of a play broke: how it ends will not be told. */
    private val unwatched: (id: String) -> Unit = {},
) {
    private enum class Stall { BUFFERING, RECOVERING }

    private inner class Start(val id: String, var title: String, val events: MutableList<StartEvent>, continued: PlaybackTimeline? = null) {
        val timeline = continued ?: PlaybackTimeline(events.first().at, clock()).also {
            events.forEach(it::record)
        }
        var outcome = startOutcome(events)
        /** A copy on the device waits for no server. */
        var own = false
        var stall: Stall? = null
        var files = 0
        var openedAt: Long? = null
        val eye = FilmEye(::tell)
        val intent = events.afterQuestion().first() as StartEvent.Started
        val over get() = outcome.verdict != StartVerdict.UNDECIDED && !outcome.waiting && !outcome.observingLateStart
        private var savedOrder = 0
        private var savedAt = clock()

        fun checkpoint(now: Long) {
            if (!timeline.finished && timeline.ordinal != savedOrder && now - savedAt >= 10_000L)
                keep(report(), !own)
        }

        fun report() = startReport(id, if (controlled()) "controlled" else if (own) "own-copy" else "real", mode(), events)
            .put("timeline", timeline.snapshot()).also {
                savedOrder = timeline.ordinal
                savedAt = clock()
            }

        fun tell(event: StartEvent) {
            if (timeline.finished) return
            if (over || events.size >= MOST_TOLD) {
                timeline.record(event)
                if (timeline.finished) keep(report(), !own)
                return
            }
            // The last one vouches for those before it.
            if (event is StartEvent.Seen && events.last() is StartEvent.Seen) events.removeAt(events.lastIndex)
            val often = event is StartEvent.Seen || event is StartEvent.Stage || event is StartEvent.Retry
            if (often && events.size >= MOST_TOLD - SPARE) return timeline.record(event)
            if (events.size < MOST_TOLD - SPARE) {
                val at = watched?.playback?.arrivals?.firstByteAt
                if (at != null && at >= intent.at && events.afterQuestion().none { it is StartEvent.FirstByte })
                    events += StartEvent.FirstByte(at).also(timeline::record)
            }
            timeline.record(event)
            if (event is StartEvent.Picture && event.moving) timeline.playing(event.at)
            val before = outcome
            events += event
            outcome = startOutcome(events)
            if (before.waiting && !outcome.waiting) opened(clock())
            // A download plays with no request of its own: the app's next opening sends it.
            if (timeline.finished || outcome.verdict != before.verdict || outcome.waiting != before.waiting ||
                outcome.observingLateStart != before.observingLateStart) keep(report(), !own)
        }

        /** The file on its way got to the film, or gave way to another. */
        fun opened(at: Long) {
            val from = openedAt ?: return
            openedAt = null
            events += StartEvent.Stage(at, from, StartStage.BUFFERING).also(timeline::record)
            outcome = startOutcome(events)
        }
    }

    /** Only the first observed motion of each attempt, including silent playback. */
    private fun delivery(events: List<StartEvent>): JSONArray {
        val attempts = ArrayDeque<JSONObject>()
        var began = 0L
        var number = 0
        for (event in events) {
            if (event is StartEvent.Started || event is StartEvent.Retry) {
                began = event.at
                if (attempts.size == 8) attempts.removeFirst()
                attempts.addLast(JSONObject().put("attempt", ++number))
            } else if (event is StartEvent.Picture && event.moving && event.at >= began) {
                val attempt = attempts.lastOrNull() ?: continue
                if (!attempt.has("firstMotionMs")) attempt.put("firstMotionMs", event.at - began)
            }
        }
        return JSONArray(attempts)
    }

    /** A silent file and an unknown speaker can both have a start time (#4323). */
    fun playbackStart(captions: String?, trace: PlaybackTrace): JSONObject? = StartGuard.measure {
        val stall = trace.stall
        val current = start ?: return@measure null
        val result = current.outcome
        val movingAudio = result.startMs?.takeIf { ms ->
            val until = current.intent.at + ms
            val last = current.events.afterQuestion().sortedBy { it.at }.lastOrNull {
                it.at <= until && (it is StartEvent.Sound || it is StartEvent.Retry)
            }
            last is StartEvent.Sound && last.state == StartSound.PLAYING
        }
        JSONObject().put("id", trace.id).put("movingAudioMs", movingAudio)
            .put("delivery", delivery(current.events.afterQuestion()))
            .put("movingAudio", if (movingAudio == null) "unavailable" else "observed")
            .put("retries", result.retries).put("cancelled", result.cancelled)
            .put("captions", when (captions) { null -> "unavailable"; "off" -> "off"; else -> "selected" })
            .put("audible", "unavailable").put("cues", "unavailable")
            .put("stall", if (stall == "unavailable" && result.reason == StartReason.STALLED) "stalled" else stall)
    }

    private var start: Start? = null
    val tap get() = start?.intent?.at
    /** Android made the player again: what it opens first is no new intent. */
    private var resumed = false
    /** She is asked something before the film: the start is her answer. */
    private var asked: Start? = null
    private var title = ""
    /** The last play this player began, or went on with. */
    private var lastId: String? = null

    /**
     * The measuring broke. What was told until then stays, with nobody to tell the rest; each step may be the one that
     * breaks.
     */
    private fun broke(error: Throwable) {
        StartGuard.say(error)
        val broken = start
        val before = watched
        start = null
        watched = null
        asked = null
        StartGuard.measure { broken?.tell(StartEvent.Lost(clock())) }
        StartGuard.measure { lastId?.let(unwatched) }
        StartGuard.measure { before?.stop() }
    }

    private inline fun guarded(what: () -> Unit) {
        StartGuard.measure(::broke, what)
    }

    /** [guarded] for the threads of the player, where nothing of a start may be touched. */
    private inline fun guardedAnywhere(what: () -> Unit) {
        StartGuard.measure({ error -> StartGuard.measure { main.post { broke(error) } } }, what)
    }

    /** She asked for [title], a film or an episode. */
    fun begin(title: String, intent: StartIntent, own: Boolean = false) = guarded {
        val now = clock()
        val before = start
        this.title = title
        if (resumed) {
            resumed = false
            (before ?: asked)?.title = title
            return
        }
        // Another tap on the same title while it waits.
        if (before?.outcome?.waiting == true && before.title == title) return before.tell(StartEvent.Retry(now))
        val pending = asked?.takeIf { it.title == title }
        if (pending == null) left()
        val at = minOf(intent.at, now)
        val first = StartEvent.Started(at, intent.trigger)
        pending?.timeline?.record(first)
        // Keep the slow verdict reproducible even when the answer takes less work than the original request.
        val events = pending?.events?.takeIf { it.size < MOST_TOLD - SPARE } ?: mutableListOf()
        events += first
        val next = Start(pending?.id ?: StartOutbox.newId(), title, events, pending?.timeline)
        next.own = own
        asked = null
        start = next
        lastId = next.id
        newStart(next.id.takeIf { pending == null })
        if (now > at) next.tell(StartEvent.Stage(now, at, StartStage.PLAYER))
        keep(next.report(), false)
    }

    /** She asked again for the title already here: a new start, unless she still waits. */
    fun again(trigger: StartTrigger) = guarded {
        val before = start
        if (before?.outcome?.waiting == true) return
        begin(title, StartIntent(trigger, clock()))
    }

    /** She picked another file, voice or quality, with the film [playing] or not. */
    fun picked(playing: Boolean) = if (playing) interrupted(StartInterruption.CHANGE) else again(StartTrigger.FILE_CONFIRMED)

    /** She is asked before the film can play. A slow wait ends here too. */
    fun asked() = guarded {
        val current = start ?: return
        if (!current.outcome.waiting || current.timeline.finished) return
        // Discard the startup clock, but keep the play on disk while the prompt is open.
        val lost = StartEvent.Lost(clock())
        if (current.events.size < MOST_TOLD) current.events += lost
        current.timeline.signal("question", lost.at)
        current.outcome = startOutcome(current.events)
        asked = current
        drop()
        keep(current.report(), false)
    }

    fun answered() = asked?.intent?.trigger?.let(::again) ?: Unit

    fun interrupted(how: StartInterruption) = guarded {
        val current = start ?: return
        val now = clock()
        if (how == StartInterruption.ENDED) watched?.finish(current.timeline)
        else watched?.detail(current.timeline, now)
        if (how == StartInterruption.PAUSE) current.stall = null
        if (how == StartInterruption.SEEK) watched?.seeking = true
        // At its end the picture stands still by right.
        if (!current.over && how != StartInterruption.ENDED) current.eye.settle(now)
        current.tell(StartEvent.Interrupted(now, how))
        rest()
    }

    fun failed(why: StartFailure) = guarded {
        start?.let { watched?.detail(it.timeline, clock()) }
        (start ?: asked)?.tell(StartEvent.Failed(clock(), why))
        asked = null
        rest()
    }

    fun left() = guarded {
        start?.let { watched?.finish(it.timeline) }
        asked?.let {
            it.timeline.signal("cancelled", clock())
            it.tell(StartEvent.Left(clock()))
        }
        start?.takeUnless { it.over }?.eye?.settle(clock())
        start?.takeIf { it.outcome.waiting }?.timeline?.signal("cancelled", clock())
        start?.tell(StartEvent.Left(clock()))
        rest()
        asked = null
    }

    fun request(key: String, route: String, via: String? = route) = guarded {
        val timeline = start?.timeline ?: return
        val now = clock()
        if (via != null) watched?.detail(timeline, now)
        timeline.request(key, route, via, now)
    }

    /** The file on its way is a copy of the device, or not. */
    fun local(own: Boolean) {
        start?.own = own
    }

    /** What was waited for since [from], until now. Any thread. */
    fun stage(stage: StartStage, from: Long) = guardedAnywhere {
        val at = clock()
        main.post {
            guarded {
                // What an earlier title still waited for is not of this one.
                start?.takeIf { it.intent.at <= from }?.tell(StartEvent.Stage(at, from, stage))
            }
        }
    }

    /** The same file opens again in its player. */
    fun reopened() = guarded {
        val current = start ?: return
        val now = clock()
        watched?.detail(current.timeline, now)
        if (current.outcome.waiting) {
            current.eye.reopen()
            current.opened(now)
            current.openedAt = now
        }
        if (current.stall == Stall.BUFFERING) {
            current.stall = Stall.RECOVERING
            current.timeline.signal("recovering", now)
        }
        current.tell(StartEvent.Retry(now))
    }

    private var watched: Watched? = null

    /** [player] is the title's from here on. */
    fun watch(player: ExoPlayer, playback: TitlePlayback) = guarded {
        val current = start?.takeUnless { it.timeline.finished } ?: return drop(keepStart = true)
        // Retry reads the previous file's first byte before its listener goes away.
        if (current.files++ > 0) reopened() else current.openedAt = clock()
        drop(keepStart = true)
        // A film that began goes on: it only stops if the new picture does not come in time.
        current.eye.jumped()
        watched = Watched(player, playback, current.eye, current.timeline)
        rest()
    }

    /** Twice a second. */
    fun look() = guarded {
        val current = start ?: return
        val now = clock()
        StartGuard.measure { watched?.sample(current.timeline, now) }
        if (current.over) return current.checkpoint(now)
        watched?.let {
            if (it.playback.soundedAt > it.since) current.eye.heard(it.playback.soundedAt)
            current.eye.look(now, it.silent)
        } ?: current.eye.look(now, false)
        // Without it an app that is closed by the system never says that eight seconds went by. A film that began just
        // before has half a second to be told.
        val late = current.intent.at + SlowStartWatch.SLOW_START_MS + 1
        if (current.outcome.verdict == StartVerdict.UNDECIDED && current.outcome.waiting && now >= late + HELD_MS)
            current.tell(StartEvent.Seen(late))
        rest()
    }

    /** Keep lightweight state callbacks through exit, never the frame listener. */
    private fun rest() {
        if (start?.timeline?.finished != false) drop(keepStart = true)
        else if (start?.over == true) watched?.stopFrames()
    }

    private fun drop(keepStart: Boolean = false) {
        val before = watched
        watched = null
        if (!keepStart) start = null
        before?.stop()
    }

    /** For the player Android makes in the place of this one, and for the app's next opening if it does not. */
    fun save(): String? = StartGuard.measure(::broke) {
        val saved = JSONObject()
        (start ?: asked)?.takeUnless { it.timeline.finished }?.let {
            watched?.finish(it.timeline)
            saved.put("asked", asked != null).put("origin", it.timeline.origin)
            keep(it.report(), false)
            saved.put("report", it.report()).put("title", it.title).put("files", it.files).put("frame", it.eye.lastFrame)
        }
        drop(keepStart = true)
        saved.toString()
    }

    /** What the player before this one saved. */
    fun resume(saved: String?) = guarded {
        if (saved == null) return
        resumed = true
        val said = JSONObject(saved)
        val report = said.optJSONObject("report") ?: return
        lastId = report.getString("id")
        val told = report.getJSONArray("events").let { all -> List(all.length()) { startEvent(all.getJSONObject(it)) } }
        // The device started again: its clock is another one.
        if (told.maxOf { it.at } > clock() + HELD_MS) return
        val timeline = report.optJSONObject("timeline")?.let {
            PlaybackTimeline(said.optLong("origin", told.first().at), clock(), it)
        }
        val restored = Start(report.getString("id"), said.getString("title"), told.toMutableList(), timeline).also {
            it.own = report.getString("sample") == "own-copy"
            it.files = said.getInt("files")
            if (!it.outcome.waiting) it.eye.goOn(said.getLong("frame"))
        }
        if (said.optBoolean("asked")) asked = restored else start = restored
    }

    /** What Media3 says of one player. */
    private inner class Watched(val player: ExoPlayer, val playback: TitlePlayback, val eye: FilmEye, timeline: PlaybackTimeline) :
        AnalyticsListener, VideoFrameMetadataListener {
        val since = clock()
        /** It has tracks, and none of sound. */
        val silent get() = player.currentTracks.let { !it.isEmpty && !it.containsType(C.TRACK_TYPE_AUDIO) }

        init {
            try {
                player.addAnalyticsListener(this)
                player.setVideoFrameMetadataListener(this)
            } catch (error: Throwable) {
                stop()
                throw error
            }
        }

        /** Each by itself: one that throws leaves the other behind no more. */
        private var frames = true
        private var requestedPause = false
        private var suppressed = false
        private val paused get() = requestedPause || suppressed
        private var playing = false
        var seeking = false

        // Same cadence as playback-conditions.ts. Reuse the main loop and delivery
        // window, including after the startup frame listener has been removed.
        private var checkedAt = since
        private val conditions = timeline.observeConditions(since)

        fun finish(timeline: PlaybackTimeline) = conditions.finish(timeline)

        fun detail(timeline: PlaybackTimeline, now: Long) = conditions.detail(timeline, now)

        fun sample(timeline: PlaybackTimeline, now: Long) {
            if (now - checkedAt < 1_000 || timeline.finished) return
            checkedAt = now
            conditions.observe(timeline, now, paused, player.playbackState == Player.STATE_BUFFERING,
                player.totalBufferedDuration, playback.arrivals.delivery.bytesPerSecond,
                player.audioDecoderCounters?.apply { ensureUpdated() }?.renderedOutputBufferCount,
                player.videoDecoderCounters?.apply { ensureUpdated() }?.renderedOutputBufferCount,
                playback.subtitlesSelected)
        }

        fun stopFrames() {
            if (!frames) return
            frames = false
            StartGuard.measure { player.clearVideoFrameMetadataListener(this) }
        }

        fun stop() {
            StartGuard.measure { player.removeAnalyticsListener(this) }
            stopFrames()
        }

        private fun look() {
            if (watched === this) this@PlaybackStarts.look()
        }

        /** On the player's thread, once a frame: it only takes the time. */
        override fun onVideoFrameAboutToBeRendered(presentationTimeUs: Long, releaseTimeNs: Long,
                                                   format: androidx.media3.common.Format, mediaFormat: android.media.MediaFormat?) =
            guardedAnywhere {
            val ahead = ((releaseTimeNs - System.nanoTime()) / 1_000_000).coerceIn(0, HELD_MS)
            if (eye.frame(presentationTimeUs, clock() + ahead)) main.post(::look)
        }

        /** The device's own word that the speaker plays, with the date it began. */
        override fun onAudioPositionAdvancing(eventTime: AnalyticsListener.EventTime, playoutStartSystemTimeMs: Long) = guarded {
            val ago = (System.currentTimeMillis() - playoutStartSystemTimeMs).coerceIn(0, HELD_MS)
            eye.playing(maxOf(clock() - ago, since))
            look()
        }

        override fun onVideoDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String,
                                                initializedTimestampMs: Long, initializationDurationMs: Long) = guarded {
            val current = start ?: return
            if (watched === this && initializedTimestampMs >= current.intent.at &&
                current.events.afterQuestion().none { it is StartEvent.DecoderReady }) current.tell(StartEvent.DecoderReady(initializedTimestampMs))
        }

        override fun onPlayWhenReadyChanged(eventTime: AnalyticsListener.EventTime, playWhenReady: Boolean, reason: Int) {
            updatePause(requested = !playWhenReady)
        }

        override fun onPlaybackSuppressionReasonChanged(eventTime: AnalyticsListener.EventTime, reason: Int) {
            updatePause(suppression = reason != Player.PLAYBACK_SUPPRESSION_REASON_NONE)
        }

        /** Focus can return while she still wants the film paused, or the other way around. */
        private fun updatePause(requested: Boolean = requestedPause, suppression: Boolean = suppressed) {
            if (watched !== this) return
            val before = paused
            requestedPause = requested
            suppressed = suppression
            if (before == paused) return
            if (paused) stopped(StartInterruption.PAUSE)
            else guarded { start?.timeline?.signal("resumed", clock()) }
        }

        /** Hers is told by [interrupted] before; this is also the player's own. */
        override fun onPositionDiscontinuity(eventTime: AnalyticsListener.EventTime, old: Player.PositionInfo,
                                             new: Player.PositionInfo, reason: Int) = guarded {
            if (reason == Player.DISCONTINUITY_REASON_SEEK) {
                eye.jumped()
                // A buffered seek may stay ready without another playing callback.
                seeking = player.playbackState == Player.STATE_BUFFERING
            }
        }

        override fun onPlaybackStateChanged(eventTime: AnalyticsListener.EventTime, state: Int) {
            if (state == Player.STATE_ENDED) stopped(StartInterruption.ENDED)
            if (watched === this && state == Player.STATE_BUFFERING && !seeking && !paused && start?.stall == null &&
                (playing || start?.outcome?.startMs != null)) guarded {
                start?.timeline?.let { detail(it, clock()) }
                start?.stall = Stall.BUFFERING
                start?.timeline?.signal("stall", clock())
            }
        }

        override fun onIsPlayingChanged(eventTime: AnalyticsListener.EventTime, isPlaying: Boolean) = guarded {
            if (watched !== this || !isPlaying) return
            seeking = false
            playing = true
            val current = start ?: return
            current.timeline.playing(clock())
            detail(current.timeline, clock())
            if (current.stall != null) current.timeline.signal("recovered", clock())
            current.stall = null
        }

        override fun onPlayerError(eventTime: AnalyticsListener.EventTime, error: androidx.media3.common.PlaybackException) = guarded {
            if (watched === this) start?.timeline?.signal("mediaError", clock())
            Unit
        }

        private fun stopped(how: StartInterruption) {
            if (watched === this) interrupted(how)
        }
    }

    companion object {
        /** `MOST_TOLD` and `SPARE` of packages/finder/playback-start-report.ts. */
        const val MOST_TOLD = 400
        private const val SPARE = 40
        /** How late the main thread may hear of what happened. */
        private const val HELD_MS = 500L

        /** The starts of the player in [context], told by [post] on [worker]. */
        fun of(context: Context, main: Handler, worker: Executor, newStart: (String?, Executor) -> Unit,
               signedIn: () -> Boolean = { true }, post: (JSONObject) -> Int): PlaybackStarts {
            val login = StartOutbox.login
            // The player makes this one: whatever may break waits for a start.
            val outbox by lazy { StartOutbox(context.applicationContext) }
            val disk = InOrder(worker)
            val mode by lazy { context.startMode() }
            val controlled by lazy { context.controlledStarts() }
            return PlaybackStarts({ mode }, { controlled }, main, SystemClock::elapsedRealtime,
                unwatched = { id -> disk.execute { outbox.unwatched(id) } },
                newStart = { newStart(it, disk) },
                keep = { report, leaves ->
                    disk.execute {
                        // A Download can play with no login, and then nobody sends it.
                        if (signedIn()) outbox.keep(report, login)
                        // The disk does not wait for the network.
                        if (leaves) worker.execute { StartGuard.measure { outbox.send(report.getString("id"), post = post) } }
                    }
                })
        }

        /** The Termos asked her before the player opened: the film she asked for did not start. */
        fun refused(context: Context, intent: StartIntent): JSONObject {
            val now = maxOf(intent.at, SystemClock.elapsedRealtime())
            val events = listOf(StartEvent.Started(intent.at, intent.trigger), StartEvent.Failed(now, StartFailure.REFUSED))
            val timeline = PlaybackTimeline(intent.at, now)
            events.forEach(timeline::record)
            return startReport(StartOutbox.newId(),
                if (context.controlledStarts()) "controlled" else "real", context.startMode(), events)
                .put("timeline", timeline.snapshot())
        }
    }
}

/** One at a time on [worker], in the order they came. */
private class InOrder(private val worker: Executor) : Executor {
    private val waiting = ArrayDeque<Runnable>()
    private var busy = false

    override fun execute(run: Runnable) {
        synchronized(waiting) {
            waiting += run
            if (busy) return
            busy = true
        }
        worker.execute(::drain)
    }

    private fun drain() {
        while (true) {
            val next = synchronized(waiting) { waiting.removeFirstOrNull().also { if (it == null) busy = false } } ?: return
            // One that throws neither stops the ones after it nor the thread, which has the player's work too.
            StartGuard.measure { next.run() }
        }
    }
}
