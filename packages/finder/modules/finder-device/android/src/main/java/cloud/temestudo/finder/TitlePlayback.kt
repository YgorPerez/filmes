package cloud.temestudo.finder

import cloud.temestudo.finder.device.R

import android.content.Context
import android.media.AudioTrack
import android.os.Build
import android.os.Handler
import android.os.SystemClock
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.TrackSelectionParameters
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.ForwardingRenderer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.RendererConfiguration
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.MediaSource.MediaPeriodId
import androidx.media3.exoplayer.source.SampleStream
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.audio.DefaultAudioTrackProvider
import androidx.media3.exoplayer.audio.ForwardingAudioSink
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.text.TextOutput
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy
import androidx.media3.exoplayer.drm.DrmSessionManagerProvider
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.DecoderReuseEvaluation
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo
import androidx.media3.exoplayer.video.MediaCodecVideoRenderer
import androidx.media3.exoplayer.video.VideoRendererEventListener
import androidx.media3.datasource.DataSource
import androidx.media3.decoder.ffmpeg.SpeechFfmpeg
import androidx.media3.extractor.FlacStreamMetadata
import androidx.media3.ui.PlayerView
import androidx.media3.ui.SubtitleView

/**
 * One title (a film or an episode) on Media3. The position, the play intent and the chosen
 * tracks survive every source attempt, quality change and fallback of that title.
 * Without a [plan] the source's own default tracks play until the viewer chooses others.
 */
class TitlePlayback(val plan: FinderPlaybackPlan?) {
    internal var positionMs = 0L
        private set
    /** Media3 stays paused until it selects an original track. Keep the viewer's intent separately. */
    internal var checkingOriginal: Player? = null

    internal var playWhenReady = true
        private set

    /** The file whose Impressão do áudio (#1947) the audio played feeds; none when IntroDB has markers. */
    @Volatile internal var heard: HeardAudio? = null
    /** What listens to the speech of the file: for the server (#1945), or to put the subtitle in its time ([SpeechSync]). */
    @Volatile internal var speech: Heard? = null
    /** Some audio of the source in play was decoded; [PlayWatch] starts it over with each. */
    internal var sounded
        get() = soundedAt > 0
        set(value) {
            soundedAt = if (value) android.os.SystemClock.elapsedRealtime() else 0
        }
    /** When some last did (#4327). */
    @Volatile internal var soundedAt = 0L
        private set

    /** What the player reads of its sources from the network. */
    internal val arrivals = Arrivals()
    /** What the disk holds of the film in play beyond the player's memory (#3722). */
    @Volatile internal var ahead: FilmAhead? = null
    /** What of the film's player goes with its file. */
    @Volatile internal var file: PlayerFile? = null
    /** How much film was held as its player was last let start (#5290), in ms. */
    @Volatile internal var startedWith = 0L
    /** Another file gets ready beside the film, and needs the network more than what is far ahead (#4616). */
    @Volatile internal var yields: () -> Boolean = { false }
    /** Told why the film could not be read ahead. */
    @Volatile internal var unread: (Throwable) -> Unit = {}
    /** Told that the sound began again from a new piece, as its decoder dropped the last one. */
    @Volatile internal var resounded: () -> Unit = {}

    @Volatile internal var fit: SpeechFit? = null
    internal var speechSync: SpeechSync? = null
        set(value) {
            field?.leave()
            speech = null
            fit = null
            field = value
        }

    /** How late the subtitles show, in ms; negative shows them earlier. */
    @Volatile var subtitleDelayMs = 0L
    private var delayKey: String? = null
    private val movedDelays = mutableMapOf<String, Long>()

    /** A late lookup or a return to this file must not undo a step made during this viewing. */
    internal fun delayFor(key: String, saved: Long?) = movedDelays[key] ?: saved ?: 0L

    internal fun useSubtitleFile(key: String, saved: Long?) {
        if (delayKey != null && delayKey != key && !captionsOff) {
            // Media3 format IDs are local to the old file.
            written?.let { choice ->
                val external = writtenSource
                written = null
                askedCaption = choice.language?.takeIf(::namesLanguage)
                writtenSource = external
                pickedBefore = external != null || askedCaption != null
            }
        }
        delayKey = key
        subtitleDelayMs = delayFor(key, saved)
    }

    /** The Aparência da legenda: the plan's, until the viewer picks another in the player for this viewing. */
    internal var appearance = plan?.appearance ?: SubtitleAppearance()
        set(value) {
            field = value
            styled = true
        }
    /** Without a plan, the source's own caption style shows until the viewer picks a look. */
    private var styled = plan != null
    /** What the controls leave to the cues while they show. */
    internal var captionRoom: CaptionRoom? = null
    /** Aparência da legenda is open: a sample line stands in while no cue shows. */
    internal var sample = false
    /** Where the text renderers' cues go, to place them again after a change. */
    internal var cues: PlacedCues? = null
    internal var overlay: StyledOverlay? = null
    internal var subtitleFailure: (String) -> Unit = {}
    internal var captioned: ((List<Cue>) -> Unit)? = null

    /** The level of the title's own sound (#3556), kept across sources. */
    internal var volume = TitleVolume()

    /** The player still fetches the film ahead of the picture: what else reads the file waits. */
    @Volatile var loading = true
    /** The film still wants more ahead, in the player's memory or on the disk. */
    internal val wantsMore get() = loading || ahead?.more == true

    /** Velocidade (#2053), kept across sources; 1 is Normal. */
    var speed = 1f

    /** Told each delay the viewer steps to, to keep it for the file (#1943). */
    var delayChanged: ((Long) -> Unit)? = null

    fun shiftSubtitles(stepMs: Long) {
        subtitleDelayMs = (subtitleDelayMs + stepMs).coerceIn(-MAX_DELAY_MS, MAX_DELAY_MS)
        delayKey?.let { movedDelays[it] = subtitleDelayMs }
        delayChanged?.invoke(subtitleDelayMs)
    }

    /** Applies the Aparência da legenda to [view]'s subtitles, and places them clear of the controls. */
    fun style(view: PlayerView) {
        val captions = view.subtitleView ?: return
        val look = appearance
        val placement = placement()
        val size = SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * look.scale / 100
        if (styled) {
            captions.setApplyEmbeddedStyles(false)
            captions.setFractionalTextSize(minOf(size, placement.largest ?: size))
            captions.setStyle(look.captionStyle())
        }
        captions.setBottomPaddingFraction(placement.bottomFraction)
        cues?.again()
    }

    internal fun placement() = appearance.placement(captionRoom.takeUnless { sample })

    /** [cues] where the look puts them, with its outline. */
    internal fun dress(cues: List<Cue>) = placement().place(cues).let { if (styled) appearance.outlined(it) else it }

    internal fun requestWhileChecking(play: Boolean) {
        playWhenReady = play
    }

    fun restore(position: Int, playing: Boolean = playWhenReady) {
        positionMs = position.toLong()
        playWhenReady = playing
    }

    private var appliedPlayer: Player? = null
    private var applied: TrackSelectionParameters? = null
    private var spoken: Format? = null
    private var writtenSource: String? = null
    private var written: Format? = null
        set(value) {
            field = value
            writtenSource = value?.let { identity(it) as? String }
            pickedBefore = false
        }
    /** She picked it in a file before this one: it is still hers, by its source or else by its language. */
    private var pickedBefore = false
    private var captionsOff = false
    /** The subtitle the source was turned to; none without one. */
    internal var caption: Format? = null
        private set
    internal val subtitlesSelected: Boolean? get() = when {
        captionsOff -> false
        caption != null -> true
        else -> null
    }
    /** As a Relatório de falha says it. */
    internal val subtitleChoice get() = if (captionsOff) "off" else caption?.language
    /** She turned to an audio track by hand. */
    internal val audioPicked get() = spoken != null
    /** The language of that track, when it names one. A commentary is no voice of the film. */
    internal val trackVoice get() = spoken?.takeIf { it.audioRole == null }?.language?.takeIf(::namesLanguage)

    /** Legendas desligadas, as she left them in the browser (#2571), until she picks one. */
    fun turnCaptionsOff() {
        captionsOff = true
        written = null
    }

    /** The subtitle she chose while the title opened (#3466), a language or [NO_CAPTIONS], until she picks a track. */
    internal var askedCaption: String? = null
        private set

    internal fun askCaptions(language: String) {
        askedCaption = language
        captionsOff = language == NO_CAPTIONS
        written = null
        instead = null
        replaced = null
    }

    fun remember(current: LivePlayer) {
        positionMs = current.currentPosition.toLong()
        playWhenReady = current.isPlaying
        current.media3?.let { rememberChoices(it) }
    }

    /** The tracks she turned to in [player]. */
    internal fun rememberChoices(player: Player) {
        val settings = player.trackSelectionParameters
        val previous = applied ?: return
        if (previous == settings) return
        // Keep a manual preference through a fallback that lacks that language.
        if (settings.choice(C.TRACK_TYPE_AUDIO) != previous.choice(C.TRACK_TYPE_AUDIO))
            spoken = settings.choice(C.TRACK_TYPE_AUDIO)
        val off = C.TRACK_TYPE_TEXT in settings.disabledTrackTypes
        if (off != (C.TRACK_TYPE_TEXT in previous.disabledTrackTypes) ||
            settings.choice(C.TRACK_TYPE_TEXT) != previous.choice(C.TRACK_TYPE_TEXT)) {
            captionsOff = off
            written = settings.choice(C.TRACK_TYPE_TEXT)
            askedCaption = null
        }
        applied = settings
    }

    /** The title's original languages, as the server knows them (#2702): what the plan's `original` stands for. */
    internal var originalAudio: List<String> = emptyList()

    /** What the title's country speaks, while nobody knows [originalAudio]: empty when nobody knows the country either, and
     * null when the server says nothing of it (#6141). It only chooses the voice of a file. */
    internal var guessedOriginal: List<String>? = null

    /** The audio language she picked in the player (#2636): it comes before the plan's, until she picks a track. */
    private var wanted: String? = null

    internal fun speak(language: String?) {
        wanted = language
        spoken = null
    }

    internal var late: LateSubtitles? = null
        set(value) {
            field?.select(null)
            field = value
        }

    /** Runs [change] as no line is on the screen, for one that moves the lines. */
    internal fun betweenLines(change: () -> Unit) = late?.betweenLines(change) ?: change()

    internal fun listed(native: Tracks) = late?.tracks(native) ?: native

    internal fun attachSubtitles(player: Player, offers: List<ExternalSubtitle>, main: android.os.Handler,
                                 worker: java.util.concurrent.Executor, read: (String, RaceCancel) -> ByteArray, said: SaidAudio?) {
        if (offers.isEmpty()) return
        val other = instead?.takeIf { (own, _) -> own in offers }
        instead = other
        subtitles = if (other == null) offers else offers.map { if (it == other.first) other.second else it }
        late = LateSubtitles(player, this, offers, main, worker, read)
        applyTracks(player, player.currentTracks, said, textOnly = true)
    }

    private val rejectedCaptions = mutableSetOf<Any>()
    private fun identity(format: Format): Any = subtitleOf(format.id)?.found ?: format

    /** Reselect just the text. Explicit track and off choices end automatic recovery. */
    internal fun rejectCaption(player: Player, format: Format, reason: String) {
        if (player !== appliedPlayer || format != caption) return
        subtitleFailure(reason)
        if (captionsOff || captionPicked || askedCaption != null) return
        if (rejectedCaptions.add(identity(format)))
            applyTracks(player, player.currentTracks, said, textOnly = true)
    }

    private var said: SaidAudio? = null

    /** She picked the subtitle that is on, by its track, in this file or in one before it. */
    internal val captionPicked get() = written != null || pickedBefore
    /** She was told of a subtitle that had no time, which happens once for the title (#5462). */
    internal var subtitleHelp = false
    /** The subtitle that took the place of one with no time, as the list had it and as it shows. */
    private var instead: Pair<ExternalSubtitle, ExternalSubtitle>? = null
    private class Replaced(val own: String, val before: String)
    /** That subtitle and the one it took the place of, by [identity]. Unlike their times, they go on with the title's next file. */
    private var replaced: Replaced? = null

    /** Told that a time of [subtitles] was confirmed or undone, which the next play is to know (#5463). */
    internal var timesChanged: () -> Unit = {}

    /** The subtitles whose time this play confirmed, by id. */
    private val confirmed = mutableSetOf<String>()
    /** Where the subtitle that the next play is to begin with was found: it took the place of one with no time. */
    private var lead: String? = null

    /** [subtitle] has the time [fit], confirmed in this play; none once she undid it. */
    internal fun keepTime(subtitle: ExternalSubtitle, fit: SpeechFit?) {
        if (subtitle.fit == fit) return
        if (fit == null) confirmed -= subtitle.id else confirmed += subtitle.id
        replace(subtitle, subtitle.copy(fit = fit))
        timesChanged()
    }

    private fun replace(own: ExternalSubtitle, next: ExternalSubtitle) {
        subtitles = subtitles.map { if (it == own) next else it }
        instead = instead?.let { (listed, shown) -> listed to if (shown == own) next else shown }
    }

    private fun ownOf(listed: ExternalSubtitle) =
        subtitles.firstOrNull { !it.asked && it.found == listed.found && it.language == listed.language }

    /**
     * The [list] as the next play is to have it (#5463): with the times confirmed here and without those undone, and
     * first, of its kind, the subtitle that took the place of one with no time.
     */
    internal fun timed(list: List<ExternalSubtitle>): List<ExternalSubtitle> {
        val times = list.map { listed ->
            val own = ownOf(listed)
            when {
                own == null || listed.synced -> listed
                own.id in confirmed || own.fit != null && !listed.kept || own.kept && own == instead?.second -> own.copy(id = listed.id)
                else -> listed.copy(fit = null)
            }
        }
        // One that began this play in its time, or that she undid, begins the next one too, wherever the server lists it.
        val on = subtitleOf(caption?.id)?.takeIf { !captionPicked && askedCaption == null && (it.synced || it.kept || it.fit != null || isUndone(it)) }
        val found = lead ?: on?.found
        val first = times.firstOrNull { it.found == found } ?: return times
        val at = times.indexOfFirst { it.origin == first.origin && it.language == first.language }
        return (times - first).toMutableList().apply { add(at, first) }
    }

    /**
     * The server knows by now the time of a subtitle this play began without (#5463). It goes in place at once, and as
     * no line shows if the subtitle is on, which is [told]. One undone, asked for again or confirmed here stays.
     */
    internal fun takeTimes(list: List<ExternalSubtitle>, told: () -> Unit) {
        for (listed in list) {
            val own = ownOf(listed) ?: continue
            takeTime(own, listed.copy(id = own.id, fit = null), told)
        }
    }

    private fun takeTime(own: ExternalSubtitle, next: ExternalSubtitle, told: () -> Unit) {
        val reader = late
        fun shown() = caption?.let { subtitleOf(it.id) } == own
        fun wanted() = late === reader && own in subtitles && !isUndone(own) && askedAgainAt(own) == null && !own.synced &&
            (next.synced || next.kept && !own.kept && own.fit == null) &&
            !(shown() && speechSync?.let { it.sure || it.state(own.id) == SyncState.RAW } == true)
        fun put() {
            loaded -= own.id
            replace(own, next)
        }
        if (!wanted()) return
        if (!shown() || next.url == own.url) return put()
        readyInstead(next) { ready ->
            if (ready && wanted()) betweenLines {
                if (!wanted()) return@betweenLines
                val here = shown()
                if (here) speechSync?.select(Tracks.EMPTY)
                put()
                if (!here) return@betweenLines
                reader?.select(caption, reload = true)
                reader?.player?.let { speechSync?.select(listed(it.currentTracks)) }
                if (own.fit == null) told()
            }
        }
    }

    /** Reads the lines of [other], so that none is lost as it takes its place. */
    internal fun readyInstead(other: ExternalSubtitle, done: (Boolean) -> Unit) = late?.prepare(other.url, done) ?: done(false)

    /** [other], of the list, in its time, takes the place of the subtitle that is on. She did not pick it. */
    internal fun showInstead(other: ExternalSubtitle) {
        val player = appliedPlayer ?: return
        val own = subtitles.firstOrNull { it.id == other.id } ?: return
        replaced = (caption?.let(::identity) as? String)?.let { Replaced(own.found, it) }
        instead = own to other
        subtitles = subtitles.map { if (it == own) other else it }
        applyTracks(player, player.currentTracks, said, textOnly = true)
        if (!other.kept) return
        lead = other.found
        timesChanged()
    }

    /** Whether the subtitle [formatId] took the place of another, which [backToBefore] brings back. */
    internal fun tookPlace(formatId: String?) = replaced?.let { now ->
        subtitleOf(formatId)?.found == now.own && subtitles.any { it.found == now.before }
    } == true

    /** Back to the subtitle from before, as if she had picked it: it is not changed again. */
    internal fun backToBefore(player: Player) {
        val before = replaced?.before ?: return
        replaced = null
        lead = before
        listed(player.currentTracks).available(C.TRACK_TYPE_TEXT).firstOrNull { identity(it.format) == before }?.let { pickText(player, it) }
        timesChanged()
    }

    internal fun pickText(player: Player, track: Track?) {
        rememberChoices(player)
        written = track?.format
        captionsOff = track == null
        askedCaption = null
        applyTracks(player, player.currentTracks, null, textOnly = true)
    }

    internal fun selectTracks(player: Player, tracks: Tracks, said: SaidAudio? = null) =
        applyTracks(player, tracks, said, textOnly = false)

    private fun applyTracks(player: Player, tracks: Tracks, said: SaidAudio?, textOnly: Boolean) {
        if (player === appliedPlayer) rememberChoices(player)
        appliedPlayer = player
        this.said = said
        val (next, chosen) = choose(player, listed(tracks), said, textOnly)
        late?.select(chosen)
        if (late != null) speechSync?.select(if (captionsOff) Tracks.EMPTY else listed(tracks))
        caption = chosen
        applied = next
        if (player.trackSelectionParameters != next) player.trackSelectionParameters = next
    }

    /** The tracks [player] would play as the title's, which it is not yet: what the film plays stays as chosen. */
    internal fun selectBeside(player: Player, tracks: Tracks, said: SaidAudio?) {
        val (next) = choose(player, tracks, said)
        if (player.trackSelectionParameters != next) player.trackSelectionParameters = next
    }

    /**
     * What the film's own [player] is to play of the next file's [tracks]. The film's choices stay beside, for it still
     * plays; those of the next one take their place as it opens.
     */
    internal fun choiceBeside(player: ExoPlayer, tracks: Tracks, said: SaidAudio?): DefaultTrackSelector.Parameters {
        if (player === appliedPlayer) rememberChoices(player)
        val (next) = choose(player, tracks, said)
        // One that got ready beside another film took no large picture.
        val settings = next.buildUpon().clearVideoSizeConstraints()
        player.trackSelectionParameters.overrides.values.filter { it.mediaTrackGroup !in next.overrides }.forEach(settings::addOverride)
        return settings.build() as DefaultTrackSelector.Parameters
    }

    /**
     * The subtitle that took the place of another in the file before, instead of [automatic]: only its lines go on, and
     * this file says their time. One that has its time in this file comes first.
     */
    private fun List<Track>.goingOn(automatic: Track): Track? {
        val own = replaced?.own?.takeUnless { captionPicked } ?: return null
        val listed = subtitleOf(automatic.format.id) ?: return null
        if (listed.origin != SubtitleOrigin.IMDB || listed.provider == "embedded" || listed.synced || listed.kept || listed.fit != null || isUndone(listed)) return null
        return firstOrNull { identity(it.format) == own && language(it.language) == language(automatic.language) }
    }

    /** [player] turns to the file whose tracks gave [choice], which is none of hers by hand. */
    internal fun turnTo(player: Player, choice: TrackSelectionParameters) {
        appliedPlayer = player
        applied = choice
        player.trackSelectionParameters = choice
    }

    /**
     * Its time holds for the whole film: the server says so, or this device confirmed it for the one that leads its
     * kind (#5463). One she undid is as she wants it, and no other is chosen for its time (#5828). The order of the list
     * decides between two of them.
     */
    private fun inTime(subtitle: ExternalSubtitle) = subtitle.synced || isUndone(subtitle) || subtitle.fit != null &&
        subtitle == subtitles.firstOrNull { !it.asked && it.origin == subtitle.origin && it.language == subtitle.language }

    /** The voice that a file with these [tracks] would play, and null when nothing asks for one of them. */
    internal fun voiceBeside(tracks: Tracks, said: SaidAudio?): Track? {
        val audio = tracks.available(C.TRACK_TYPE_AUDIO)
        // A commentary is no voice of the film; of two voices of a language, the file's main one goes first.
        val voices = audio.dialogue().sortedBy { !it.isMain }
        fun unnamed(code: String) = tracks.unnamedAudio(code, said?.all.orEmpty())
        fun speaking(code: String) = voices.firstOrNull { it.language.equals(code, ignoreCase = true) }
            ?: voices.firstOrNull { language(it.language) == language(code) } ?: unnamed(code)
        // A commentary she turned to is that one, and no wish for its language.
        val hers = spoken?.audioRole?.let { role -> audio.filter { it.format.audioRole == role && it.format.label == spoken?.label } } ?: voices
        return hers.match(spoken)
            ?: wanted?.let(::speaking)
            ?: guessedVoice(voices, ::speaking)
            ?: plan?.audioIndex(voices.map { it.language }, originalAudio) { code -> voices.indexOf(unnamed(code)).takeIf { it >= 0 } }?.let { voices[it] }
            // Left to itself, Media3 may start the commentary.
            ?: voices.firstOrNull()?.takeIf { voices.size < audio.size }
    }

    /** Whether she asks for the original and the server said that nobody knows it. "Só estes" lets no guess in. */
    internal val originalUnknown get() = guessedOriginal != null && originalAudio.isEmpty() &&
        plan?.lists?.let { it.audio.firstOrNull() == ORIGINAL && !it.onlyAudio } == true

    /**
     * What passes for an original that nobody knows (#6141): the main one of [voices] when the title's country speaks it,
     * the first the file has of what the country speaks, and then the main one. A file that flags none goes on to her next
     * language. The web's `startingVoice`.
     */
    private fun guessedVoice(voices: List<Track>, speaking: (String) -> Track?): Track? {
        if (!originalUnknown) return null
        val guessed = guessedOriginal.orEmpty()
        val main = voices.firstOrNull()?.takeIf { it.isMain }
        return main?.takeIf { guessed.any { code -> language(it.language) == language(code) } }
            ?: guessed.firstNotNullOfOrNull(speaking) ?: main
    }

    private fun choose(player: Player, tracks: Tracks, said: SaidAudio?, textOnly: Boolean = false): Pair<TrackSelectionParameters, Format?> {
        val audio = tracks.available(C.TRACK_TYPE_AUDIO)
        val automatic = !captionPicked && askedCaption == null && player === appliedPlayer
        val captions = tracks.available(C.TRACK_TYPE_TEXT).filter {
            !automatic || (rejectedCaptions.size < 5 && identity(it.format) !in rejectedCaptions)
        }
        val preferred = voiceBeside(tracks, said)
        val actual = preferred ?: audio.firstOrNull { it.group.isTrackSelected(it.index) }
        val activeLanguage = language(actual?.language.orEmpty()).ifBlank {
            if (audio.dialogue().let { it.size <= 1 && (actual == null || actual in it) }) said?.only.orEmpty() else ""
        }
        val listed = captions.map {
            Caption(it.language, ExternalSubtitle.origin(it.format.id),
                it.format.selectionFlags and C.SELECTION_FLAG_FORCED != 0, it.format.label,
                subtitleOf(it.format.id)?.let(::inTime) == true)
        }
        val chosen = if (captionsOff) null else writtenSource?.let { source ->
            captions.firstOrNull { identity(it.format) == source }
        } ?: captions.match(written)
            ?: instead?.let { (_, other) -> captions.firstOrNull { subtitleOf(it.format.id) == other } }
            ?: (askedCaption?.let(listed::indexIn) ?: plan?.subtitleIndex(activeLanguage, listed))?.let { captions[it] }
                ?.let { captions.goingOn(it) ?: it }
        val settings = player.trackSelectionParameters.buildUpon()
            .clearOverridesOfType(C.TRACK_TYPE_TEXT)
        // Without a plan or a manual choice, the source keeps its own captions.
        val native = chosen?.takeUnless { late?.player === player && late?.has(it.format) == true }
        if (plan != null || captionsOff || written != null || chosen != null) settings.setTrackTypeDisabled(C.TRACK_TYPE_TEXT, native == null)
        if (!textOnly) {
            settings.clearOverridesOfType(C.TRACK_TYPE_AUDIO)
            if (preferred != null) settings.setOverrideForType(preferred.override())
        }
        if (native != null) settings.setOverrideForType(native.override())
        return settings.build() to chosen?.format
    }

    /** What [open] opened last: its side-loaded subtitles. */
    private var url = ""
    internal var subtitles: List<ExternalSubtitle> = emptyList()
        private set
    private val loaded = mutableMapOf<String, String>()
    /** The ones that Desfazer put back in their own time, by [undoneKey], also in an earlier play of the file (#5828). */
    private val undone = mutableSetOf<String>()
    /** Where the device keeps them for the file that opens next. */
    internal var undos: UndoneSubtitles.Of? = null

    /** One the server found, wherever its time puts it; one of the file by its track. */
    private fun undoneKey(formatId: String?): String? = subtitleOf(formatId)?.let(::keyOf)
        ?: formatId?.let { "track:" + android.net.Uri.encode(it.substringAfterLast(':')) }
    private fun keyOf(subtitle: ExternalSubtitle) = subtitle.found.substringAfterLast('/').removeSuffix(".vtt")
    internal fun isUndone(subtitle: ExternalSubtitle) = keyOf(subtitle) in undone
    /** The subtitle whose time she asked for again last, and where in the film, in ms. */
    private var askedAgain: Pair<String, Long>? = null

    /** When Sincronizar de novo was asked of [subtitle]: also a settled time is looked for again then (#5457). */
    internal fun askedAgainAt(subtitle: ExternalSubtitle) = askedAgain?.takeIf { it.first == subtitle.id }?.second

    /** A URL, or the absolute path of a downloaded file, with the server's [subtitles] beside it. */
    fun open(media: Player, url: String, subtitles: List<ExternalSubtitle> = emptyList()) {
        adopt(url, subtitles)
        media.setMediaItem(item(), positionMs)
        media.playWhenReady = checkingOriginal !== media && playWhenReady
    }

    /** The title plays [url] now, opened beside the film. */
    internal fun adopt(url: String, subtitles: List<ExternalSubtitle>) {
        late = null
        rejectedCaptions.clear()
        this.url = url
        this.subtitles = subtitles
        instead = null
        lead = null
        confirmed.clear()
        loaded.clear()
        undone.clear()
        undone += undos?.all().orEmpty()
        askedAgain = null
    }

    private fun item() = itemOf(url, subtitles, ::addressOf)

    internal fun itemOf(url: String, subtitles: List<ExternalSubtitle>, address: (ExternalSubtitle) -> String = { it.url }) =
        MediaItem.Builder().setUri(url).setSubtitleConfigurations(subtitles.map {
        MediaItem.SubtitleConfiguration.Builder(android.net.Uri.parse(address(it)))
            .setId(it.id)
            .setMimeType(androidx.media3.common.MimeTypes.TEXT_VTT)
            .setLanguage(it.language)
            .setLabel(it.label)
            .build()
    }).build()

    /** The side-loaded subtitle Media3 lists as [formatId]; none for the file's own. */
    internal fun subtitleOf(formatId: String?): ExternalSubtitle? =
        formatId?.let { id -> subtitles.firstOrNull { id == it.id || id.endsWith(":" + it.id) } }

    /** Where [subtitle] is read from now. */
    internal fun addressOf(subtitle: ExternalSubtitle) = loaded[subtitle.id] ?: if (isUndone(subtitle)) subtitle.found else subtitle.url

    /** Sincronização automática (#2048) of the track [formatId]: null when the server did not align it. */
    internal fun syncState(formatId: String?): SyncState? =
        syncControls(formatId)?.takeUnless { it == SyncState.PENDING }

    /** Undo remains available while collecting speech, including between inconclusive replies. */
    internal fun syncControls(formatId: String?): SyncState? =
        referenceState(formatId) ?: speechSync?.state(formatId)

    /** A server-aligned track has a separate original file, even while speech checks its timing. */
    internal fun referenceState(formatId: String?): SyncState? {
        if (undoneKey(formatId) in undone) return SyncState.RAW
        val subtitle = subtitleOf(formatId) ?: return null
        return SyncState.SYNCED.takeIf { subtitle.synced && !(subtitle.settled && askedAgainAt(subtitle) != null) }
    }

    /** Desfazer: the subtitle with the timing it came with. */
    internal fun undoSync(media: Player, formatId: String?) = resetSync(media, formatId, undo = true)

    /** Sincronizar de novo: align around the current position without saving. */
    internal fun syncAgain(media: Player, formatId: String?) = resetSync(media, formatId, undo = false)

    private fun resetSync(media: Player, formatId: String?, undo: Boolean) {
        if (undo) subtitleOf(formatId)?.let { keepTime(it, null) }
        val chosen = subtitleOf(formatId)
        val wasUndone = undoneKey(formatId) in undone
        askedAgain = chosen?.takeUnless { undo }?.let { it.id to media.currentPosition.coerceAtLeast(0) }
        // One the server moved and nobody confirmed yet has its original file too (#5463). A settled one stays on as it is
        // until this film says better.
        val subtitle = chosen?.takeIf { it.synced && !it.settled || it.raw != null && (undo || wasUndone) }
        undoneKey(formatId)?.let { key ->
            if (undo) undone += key else undone -= key
            if (undo != wasUndone) undos?.keep(key, undo)
        }
        if (undo) timesChanged()
        if (subtitle == null) {
            speechSync?.takeIf { chosen?.settled == true || wasUndone || it.state(formatId) != null }?.reset(undo)
            return
        }
        val file = when {
            undo -> subtitle.raw!!
            subtitle.synced && !subtitle.settled -> subtitle.url + "?desde=" + media.currentPosition.coerceAtLeast(0) / 1000
            else -> subtitle.url
        }
        retime(media, subtitle, file)
    }

    /**
     * Media3 reads a side-loaded file only when it prepares the item: the same item comes back
     * with the other file, at the same second and play intent (a prepared player prepares it again). The track keeps its id, language
     * and label, so the viewer's choice of it holds; the delay still moves it.
     */
    private fun retime(media: Player, subtitle: ExternalSubtitle, file: String) {
        speechSync?.select(Tracks.EMPTY)
        loaded[subtitle.id] = file
        late?.let {
            it.select(caption, reload = true)
            speechSync?.select(listed(media.currentTracks))
            return
        }
        val playing = media.playWhenReady
        media.setMediaItem(item(), media.currentPosition)
        media.playWhenReady = playing
    }
}

/**
 * MediaTek's MP3 decoder. On a Redmi Note 11 Pro it crashed the process every decoder of the phone runs in, whenever the
 * player left an MP3 file and once as one began, and the film's picture went with it (#5304). It comes last: Android has its own.
 */
private const val BREAKS_THE_PICTURE = "c2.mtk.mp3.decoder"

/**
 * Media3 with the FFmpeg extension (#1941): a platform decoder plays what it can, and FFmpeg
 * plays the audio it cannot (AC3, E-AC3, DTS, TrueHD). The text renderers run [playback]'s
 * subtitle delay ahead of or behind the clock. With a [backstage] they are not the title's until it is live.
 */
internal class TitleRenderers(context: Context, private val playback: TitlePlayback?,
                              private val backstage: Backstage? = null) : DefaultRenderersFactory(context) {
    private val live get() = backstage?.live != false
    internal val decoders = MediaCodecSelector { mime, secure, tunneling ->
        MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneling)
            .filter { backstage == null || it.hardwareAccelerated || !MimeTypes.isVideo(mime) }
            .sortedBy { it.name == BREAKS_THE_PICTURE }
    }

    init {
        setExtensionRendererMode(EXTENSION_RENDERER_MODE_ON)
        // A second picture the chip refuses would be left to the processor, too slow for it.
        setEnableDecoderFallback(backstage == null)
        setMediaCodecSelector(decoders)
    }

    // The audio on its way out also feeds the episode's fingerprint (#1947).
    override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink? =
        // Media3's own, with Volume's boost over its 16-bit samples (#3556).
        (if (playback == null) super.buildAudioSink(context, enableFloatOutput, enableAudioOutputPlaybackParams)
        else DefaultAudioSink.Builder(context).setEnableFloatOutput(false)
            .setEnableAudioTrackPlaybackParams(enableAudioOutputPlaybackParams)
            .setAudioTrackProvider(EarlyTrueHd)
            .setAudioProcessors(arrayOf(LoudSound { playback.volume.boost })).build())
            ?.let { sink -> WholeSound(sink) { playback?.resounded?.invoke() } }
            ?.let { sink -> RoutedSink(sink) { format -> backstage.told { playback?.volume?.heard(format) } } }
            ?.let { sink -> HeardAudioSink(sink) { playback?.heard } }
            // And the speech a subtitle is put in time by (#1945), also of a sound passed on undecoded (#5438).
            ?.let { sink -> HeardAudioSink(sink, ::SpeechFfmpeg) { playback?.speech } }
            // And whether there is any (#2930).
            ?.let { sink -> SoundedSink(sink) { playback?.sounded = true } }
            ?.let { sink -> if (backstage == null) sink else HeldSink(sink, backstage) }
            ?.let { sink -> LateSound(sink) }

    override fun buildAudioRenderers(context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector,
                                     enableDecoderFallback: Boolean, audioSink: AudioSink, eventHandler: Handler,
                                     eventListener: AudioRendererEventListener, out: ArrayList<Renderer>) {
        val built = ArrayList<Renderer>()
        super.buildAudioRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, audioSink,
            eventHandler, eventListener, built)
        val own = built.indexOfFirst { it is MediaCodecAudioRenderer }
        if (own >= 0) built[own] = object : MediaCodecAudioRenderer(context, codecAdapterFactory, mediaCodecSelector,
            enableDecoderFallback, eventHandler, eventListener, audioSink) {
            override fun getCodecMaxInputSize(info: MediaCodecInfo, format: Format, formats: Array<Format>) =
                maxOf(super.getCodecMaxInputSize(info, format, formats), flacInput(format) ?: Format.NO_VALUE)
        }
        built.mapTo(out) { SoundRenderer(it, audioSink as LateSound) }
    }

    /** Media3's own, but a decoder is not kept for a picture of another size (#5003): some TVs break when it is. */
    override fun buildVideoRenderers(context: Context, extensionRendererMode: Int, selector: MediaCodecSelector, enableDecoderFallback: Boolean,
                                     handler: android.os.Handler, listener: VideoRendererEventListener, allowedJoiningTimeMs: Long, out: ArrayList<Renderer>) {
        super.buildVideoRenderers(context, extensionRendererMode, selector, enableDecoderFallback, handler, listener, allowedJoiningTimeMs, out)
        val own = out.indexOfFirst { it is MediaCodecVideoRenderer }
        if (own >= 0) out[own] = object : MediaCodecVideoRenderer(Builder(context).setCodecAdapterFactory(codecAdapterFactory).setMediaCodecSelector(selector)
            .setAllowedJoiningTimeMs(allowedJoiningTimeMs).setEnableDecoderFallback(enableDecoderFallback).setEventHandler(handler)
            .setEventListener(listener).setMaxDroppedFramesToNotify(MAX_DROPPED_VIDEO_FRAME_COUNT_TO_NOTIFY)) {
            override fun getDecoderInfos(selector: MediaCodecSelector, format: Format, secure: Boolean): List<MediaCodecInfo> {
                val infos = super.getDecoderInfos(selector, format, secure)
                val gate = backstage?.uhd?.takeUnless { live } ?: return infos
                return infos.filter { gate.allows(it, format) }
            }

            override fun canReuseCodec(info: MediaCodecInfo, old: Format, new: Format) =
                if (old.width == new.width && old.height == new.height) super.canReuseCodec(info, old, new)
                else DecoderReuseEvaluation(info.name, old, new, DecoderReuseEvaluation.REUSE_RESULT_NO, DecoderReuseEvaluation.DISCARD_REASON_APP_OVERRIDE)
        }
    }

    override fun buildTextRenderers(context: Context, output: TextOutput, outputLooper: android.os.Looper,
                                    extensionRendererMode: Int, out: ArrayList<Renderer>) {
        val built = ArrayList<Renderer>()
        val placed = PlacedCues(output, ::live) { playback }
        if (backstage == null) playback?.cues = placed
        else backstage.told {
            playback?.cues = placed
            placed.again()
        }
        super.buildTextRenderers(context, placed, outputLooper, extensionRendererMode, built)
        built.mapTo(out) { DelayedText(it, playback, ::live) { playback?.subtitleDelayMs ?: 0L } }
    }
}

/**
 * Media3 sets the film's clock to the first sound it gets: a file whose sound begins later than its picture
 * would jump there and lose what comes before (#5292). Until that sound is due, this clock runs by itself.
 */
internal class LateSound(sink: AudioSink) : ForwardingAudioSink(sink) {
    /** Where the film is until its sound keeps the time, in the renderer's time; from [sinceMs] on it moves. */
    private var atUs: Long? = null
    private var sinceMs: Long? = null
    private var playing = false
    private var waiting = false

    /** The film starts, or goes on, from [positionUs]. */
    fun from(positionUs: Long) {
        atUs = positionUs
        sinceMs = null
        waiting = false
    }

    private fun nowUs(): Long? = atUs?.let { at ->
        at + (sinceMs?.let { (SystemClock.elapsedRealtime() - it) * 1000 * playbackParameters.speed.toDouble() } ?: 0.0).toLong()
    }

    /** Counts what passed, and goes on from there if it still runs. */
    private fun count() {
        atUs = nowUs()
        sinceMs = if (waiting && playing) SystemClock.elapsedRealtime() else null
    }

    override fun play() {
        playing = true
        count()
        super.play()
    }

    override fun pause() {
        playing = false
        count()
        super.pause()
    }

    override fun setPlaybackParameters(playbackParameters: PlaybackParameters) {
        count()
        super.setPlaybackParameters(playbackParameters)
    }

    override fun handleBuffer(buffer: java.nio.ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
        val now = nowUs()
        if (now != null) {
            if (presentationTimeUs - now > (if (waiting) 0 else LATE_US)) {
                if (!waiting) {
                    waiting = true
                    count()
                }
                return false
            }
            atUs = null
            waiting = false
        }
        return super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
    }

    override fun getCurrentPositionUs(sourceEnded: Boolean): Long =
        (if (waiting) nowUs() else null) ?: super.getCurrentPositionUs(sourceEnded)

    private companion object {
        /** Media3 itself takes a shorter gap as no gap. */
        const val LATE_US = 200_000L
    }
}

/** An audio renderer that tells [late] where the film starts. */
internal class SoundRenderer(renderer: Renderer, private val late: LateSound) : ForwardingRenderer(renderer) {
    override fun enable(configuration: RendererConfiguration, formats: Array<Format>, stream: SampleStream,
                        positionUs: Long, joining: Boolean, mayRenderStartOfStream: Boolean, startPositionUs: Long,
                        offsetUs: Long, mediaPeriodId: MediaPeriodId) {
        late.from(positionUs)
        super.enable(configuration, formats, stream, positionUs, joining, mayRenderStartOfStream,
            startPositionUs, offsetUs, mediaPeriodId)
    }

    override fun resetPosition(positionUs: Long) {
        late.from(positionUs)
        super.resetPosition(positionUs)
    }
}

/**
 * Media3 makes the TrueHD buffer for the format's highest rate, and the TV plays nothing until it is full: most films
 * are far below that rate, and the picture stood for seconds as they began (#5292). The buffer stays whole, and the
 * sound starts at a quarter of it. Android 12 is the first that lets an app say so.
 */
internal object EarlyTrueHd : DefaultAudioSink.AudioTrackProvider {
    private val media3 = DefaultAudioTrackProvider()

    override fun getAudioTrack(config: AudioSink.AudioTrackConfig, attributes: AudioAttributes, session: Int, context: Context?): AudioTrack =
        media3.getAudioTrack(config, attributes, session, context).also { track ->
            if (Build.VERSION.SDK_INT >= 31) startOf(config.encoding, track.bufferSizeInFrames)?.let(track::setStartThresholdInFrames)
        }

    /** How much of a buffer of [frames] the sound waits for, or null for Android's own way. */
    fun startOf(encoding: Int, frames: Int): Int? = (frames / 4).takeIf { encoding == C.ENCODING_DOLBY_TRUEHD && it > 0 }
}

/**
 * The largest sample a FLAC [format] can have, or null when it is of another kind or does not say. Matroska gives no size,
 * and the TCL's decoder then takes 32 KB: less than a loud moment of eight channels (#5520). FLAC never writes a frame
 * larger than its sound uncompressed, but for the headers.
 */
internal fun flacInput(format: Format): Int? {
    if (format.sampleMimeType != MimeTypes.AUDIO_FLAC) return null
    // "fLaC", the block's own header, and its stream info.
    val info = format.initializationData.firstOrNull()?.takeIf { it.size >= 8 + 34 } ?: return null
    if (!info.copyOf(4).contentEquals("fLaC".toByteArray())) return null
    return FlacStreamMetadata(info, 8).run { maxBlockSizeSamples * channels * ((bitsPerSample + 7) / 8) + 1024 }
}

/**
 * Media3's sink takes a buffer in parts, and throws when another comes before the last one ended. Its renderer sends
 * another when it flushes the decoder alone, as for a sample too large for it: that stopped the film (#5520). The part
 * left is gone with the decoder, so the sink forgets it as well, and the sound goes on from the new buffer.
 */
internal class WholeSound(sink: AudioSink, private val restarted: () -> Unit) : ForwardingAudioSink(sink) {
    private var left: java.nio.ByteBuffer? = null

    override fun handleBuffer(buffer: java.nio.ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
        if (left != null && left !== buffer) {
            restarted()
            flush()
        }
        return super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount).also { whole -> left = buffer.takeUnless { whole } }
    }

    override fun flush() {
        left = null
        super.flush()
    }

    override fun reset() {
        left = null
        super.reset()
    }
}

/** Says that audio is on its way out, decoded or passed through. */
internal class SoundedSink(sink: AudioSink, private val sounded: () -> Unit) : ForwardingAudioSink(sink) {
    override fun handleBuffer(buffer: java.nio.ByteBuffer, presentationTimeUs: Long, encodedAccessUnitCount: Int): Boolean {
        sounded()
        return super.handleBuffer(buffer, presentationTimeUs, encodedAccessUnitCount)
    }
}

/**
 * The text renderers' output, with each cue where the Aparência da legenda puts it (at the top,
 * below the top bar while it shows), and a sample line while Aparência da legenda is open and no
 * cue shows. [again] sends the last cues once more after the look or the controls changed.
 */
internal class PlacedCues(private val output: TextOutput, private val live: () -> Boolean = { true },
                          private val playback: () -> TitlePlayback?) : TextOutput {
    private var last: CueGroup = CueGroup.EMPTY_TIME_ZERO
    var placed: List<Cue> = emptyList()
        private set

    private var external: CueGroup? = null

    fun external(group: CueGroup?) {
        external = group
        if (group != null) playback()?.speechSync?.cue(group.presentationTimeUs, group.cues.isNotEmpty())
        send()
    }

    override fun onCues(cueGroup: CueGroup) {
        if (live() && external == null) playback()?.speechSync?.cue(cueGroup.presentationTimeUs, cueGroup.cues.isNotEmpty())
        last = cueGroup
        send()
    }

    fun again() = send()

    private fun send() {
        val current = playback()
        val group = external ?: last
        val cues = group.cues.ifEmpty { if (current?.sample == true) listOf(SAMPLE) else emptyList() }
        val visible = current?.overlay?.takeIf { live() }?.visible(cues) ?: cues
        placed = current?.dress(visible) ?: visible
        // The age rating also keeps off the lines the styled drawing took over.
        if (live()) current?.captioned?.invoke(if (visible.size == cues.size) placed else current.dress(cues))
        output.onCues(CueGroup(placed, group.presentationTimeUs))
    }

    companion object {
        val SAMPLE: Cue = Cue.Builder().setText("Assim fica a legenda").build()
    }
}

/** A text renderer that reads its cues [delay] ms late (or early, when negative). */
internal class DelayedText(
    renderer: Renderer,
    private val playback: TitlePlayback? = null,
    private val live: () -> Boolean = { true },
    private val delay: () -> Long,
) : ForwardingRenderer(renderer) {
    // Media3's renderer clock includes an arbitrary stream offset. Scale only media time.
    private var streamOffsetUs = 0L

    override fun enable(configuration: RendererConfiguration, formats: Array<Format>, stream: SampleStream,
                        positionUs: Long, joining: Boolean, mayRenderStartOfStream: Boolean, startPositionUs: Long,
                        offsetUs: Long, mediaPeriodId: MediaPeriodId) {
        streamOffsetUs = offsetUs
        super.enable(configuration, formats, stream, positionUs, joining, mayRenderStartOfStream,
            startPositionUs, offsetUs, mediaPeriodId)
    }

    override fun replaceStream(formats: Array<Format>, stream: SampleStream, startPositionUs: Long,
                               offsetUs: Long, mediaPeriodId: MediaPeriodId) {
        streamOffsetUs = offsetUs
        super.replaceStream(formats, stream, startPositionUs, offsetUs, mediaPeriodId)
    }

    override fun render(positionUs: Long, elapsedRealtimeUs: Long) {
        val delayed = positionUs - delay() * 1000
        val fit = playback?.fit?.takeIf { live() }
        val at = if (fit == null) delayed else
            streamOffsetUs + ((delayed - streamOffsetUs - fit.offset * 1000) / fit.ratio).toLong()
        super.render(at, elapsedRealtimeUs)
    }
}

/** What reads the film at [url] through [file], and on to the disk. */
internal fun filmAhead(file: DataSource.Factory, url: String, playback: TitlePlayback?) = FilmAhead(file, VideoCache::ahead,
    kept = { file !is VideoCache.Phone || file.did == "answered" },
    film = { read -> read.toString() == url }, failed = { error -> playback?.unread?.invoke(error) })

/** What makes a title's files playable, read through [ahead] when there is one. [styled] keeps what draws its subtitles. */
internal fun titleSources(context: Context, ahead: FilmAhead?, styled: StyledFile?) = (styled?.factory() ?: PictureExtractors()).let {
    if (ahead != null) DefaultMediaSourceFactory(ahead, it) else DefaultMediaSourceFactory(context, it)
}

/** What of a title's player belongs to the file it plays, and changes when it goes on with another (#5003). */
internal class PlayerFile(val control: VideoAhead, @Volatile private var sources: DefaultMediaSourceFactory, styled: StyledFile?) : MediaSource.Factory {
    var decoder: String? = null
    var styled = styled
        private set

    fun turnTo(sources: DefaultMediaSourceFactory, ahead: FilmAhead?, styled: StyledFile) {
        this.sources = sources
        this.styled = styled
        control.turnTo(ahead)
    }

    override fun createMediaSource(mediaItem: MediaItem): MediaSource = sources.createMediaSource(mediaItem)
    override fun getSupportedTypes(): IntArray = sources.supportedTypes
    override fun setDrmSessionManagerProvider(provider: DrmSessionManagerProvider) = apply { sources.setDrmSessionManagerProvider(provider) }
    override fun setLoadErrorHandlingPolicy(policy: LoadErrorHandlingPolicy) = apply { sources.setLoadErrorHandlingPolicy(policy) }
}

fun PlayerView.createTitlePlayer(playback: TitlePlayback? = null, url: String = "",
                                 video: androidx.media3.datasource.DataSource.Factory? = null, switching: Boolean = false): ExoPlayer =
    createTitlePlayer(playback, url, video, switching, null)

/** With a [backstage], the player gets ready beside the one that plays [playback]'s title, and is its player once that is live. */
internal fun PlayerView.createTitlePlayer(playback: TitlePlayback?, url: String, video: androidx.media3.datasource.DataSource.Factory?,
                                          switching: Boolean, backstage: Backstage?): ExoPlayer {
    val file = video ?: runCatching { VideoCache.factory(context, url) }.onFailure { playback?.unread?.invoke(it) }.getOrNull()
    val ahead = file?.let { filmAhead(it, url, playback) }
    val styled = playback?.let { StyledFile(url) { it.speechSync?.grew() } }
    val player = PlayerFile(VideoAhead(context, ahead, switching = switching, yields = { playback?.yields?.invoke() == true },
        backstage = backstage, starts = { held -> if (backstage?.live != false) playback?.startedWith = held }), titleSources(context, ahead, styled), styled)
    backstage?.file = player
    backstage.told {
        playback?.ahead = ahead
        playback?.file = player
    }
    val media = ExoPlayer.Builder(context, TitleRenderers(context, playback, backstage))
        .setLoadControl(player.control)
        .setMediaSourceFactory(player)
        .apply { if (playback != null) setBandwidthMeter(playback.arrivals.over(DefaultBandwidthMeter.getSingletonInstance(context)) {
            backstage?.live != false
        }) }
        .setAudioAttributes(AudioAttributes.DEFAULT, true)
        .build()
    this.player = media
    media.addAnalyticsListener(object : AnalyticsListener {
        override fun onVideoDecoderInitialized(eventTime: AnalyticsListener.EventTime, decoderName: String,
                                                initializedTimestampMs: Long, initializationDurationMs: Long) {
            player.decoder = decoderName
        }
        override fun onVideoDecoderReleased(eventTime: AnalyticsListener.EventTime, decoderName: String) {
            if (player.decoder == decoderName) player.decoder = null
        }
    })
    backstage.told {
        if (playback != null) StyledOverlay(this, media, playback, player).attach()
        playback?.volume?.attach(media)
        playback?.loading = backstage == null || media.isLoading || media.playbackState == Player.STATE_BUFFERING
    }
    media.addListener(object : Player.Listener {
        override fun onEvents(source: Player, events: Player.Events) {
            if (this@createTitlePlayer.player !== source) return
            if (backstage?.live != false) playback?.loading = source.isLoading || source.playbackState == Player.STATE_BUFFERING
            keepScreenOn = source.playWhenReady &&
                source.playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE &&
                (source.playbackState == Player.STATE_READY || source.playbackState == Player.STATE_BUFFERING)
        }
    })
    return media
}

/** The title's view, with no Media3 controls (ours are [PlayerControls]) and its caption style. */
fun titleView(context: Context, playback: TitlePlayback?) = PlayerView(context).apply {
    useController = false
    if (playback?.plan != null) playback.style(this)
}

/** Timing shown in the subtitle panel, including a fit still awaiting evidence. */
internal enum class SyncState { SYNCED, RAW, PENDING }

internal data class Track(val group: Tracks.Group, val index: Int) {
    val format get() = group.getTrackFormat(index)
    val language get() = format.language.orEmpty()
    val isMain get() = format.selectionFlags and C.SELECTION_FLAG_DEFAULT != 0
    fun override() = TrackSelectionOverride(group.mediaTrackGroup, index)
}

internal fun Tracks.available(type: Int) = groups.filter { it.type == type }.flatMap { group ->
    (0 until group.length).filter { group.isTrackSupported(it) }.map { Track(group, it) }
}

/** Of these audio tracks, those that speak the film; all when it has no other. */
private fun List<Track>.dialogue() = filter { it.format.audioRole == null }.ifEmpty { this }

private fun Tracks.everyAudio() = groups.filter { it.type == C.TRACK_TYPE_AUDIO }
    .flatMap { group -> (0 until group.length).map { Track(group, it) } }

/** The voices of the film, playable here or not. */
private fun Tracks.everyVoice() = everyAudio().dialogue()

/** The language each audio track says, empty for one that says none. */
internal fun Tracks.spokenAudio(): List<String> = everyAudio().map { it.language }

/** Every voice says its language, and none is one of [codes]: the listing was wrong, or only guessed (#3245). */
internal fun Tracks.lackAudio(codes: List<String>): Boolean {
    val said = everyVoice().map { it.language }
    return said.isNotEmpty() && said.none { it in NO_LANGUAGE || codes.any { code -> language(it) == language(code) } }
}

/**
 * Whether a file with these tracks may take the place of a film heard in [voice], whose [originals] are known or not.
 * It needs a track of that language, or one that says none: the listing named it, and only a track in another language
 * proves it wrong (#5868). With [selected], that is the track it plays; one read in memory
 * selected none yet, and [plays] is the one it would. When nobody knows [voice], the originals are what counts.
 * A film in a dub goes on only in a file that names that dub: a track that says none may be the original (#5879).
 */
internal fun Tracks.mayReplace(voice: String?, originals: List<String>, selected: Boolean, plays: Track? = null): Boolean {
    val heard = voice?.takeUnless { it in NO_LANGUAGE }
    fun among(codes: List<String>, tag: String) = codes.any { language(it) == language(tag) }
    val dubbed = heard != null && originals.isNotEmpty() && !among(originals, heard)
    val expected = heard?.let(::listOf) ?: originals
    if (expected.isEmpty()) return true
    return (plays?.let(::listOf) ?: available(C.TRACK_TYPE_AUDIO)).any {
        (if (it.language in NO_LANGUAGE) !dubbed else among(expected, it.language)) && (!selected || it.group.isTrackSelected(it.index))
    }
}
private val NO_LANGUAGE = setOf("", "und", "mul", "mis", "zxx")

private fun TrackSelectionParameters.choice(type: Int): Format? {
    val choice = overrides.values.firstOrNull { it.type == type } ?: return null
    return choice.trackIndices.firstOrNull()?.let { choice.mediaTrackGroup.getFormat(it) }
}

private fun List<Track>.match(choice: Format?): Track? {
    if (choice == null) return null
    firstOrNull { it.format == choice }?.let { return it }
    val tag = choice.language.orEmpty()
    return filter { track ->
        if (tag.isBlank() || tag == "und")
            (choice.label != null && choice.label == track.format.label && track.language == tag)
        else language(track.language) == language(tag)
    }.maxByOrNull { track ->
        val format = track.format
        (if (format.label == choice.label) 8 else 0) +
            (if (format.roleFlags == choice.roleFlags) 4 else 0) +
            (if (format.selectionFlags == choice.selectionFlags) 2 else 0) +
            (if (track.language == tag) 1 else 0)
    }
}

/** The track of [tracks] that starts by itself, in her order; [unnamed] finds one that says no language and can only be hers. */
fun FinderPlaybackPlan.audioIndex(tracks: List<String>, original: List<String> = emptyList(), unnamed: (String) -> Int? = { null }): Int? {
    for (choice in lists.audioOrder(original)) {
        val exact = tracks.indexOfFirst { it.equals(choice, ignoreCase = true) }
        if (exact >= 0) return exact
        (tracks.indices.firstOrNull { language(tracks[it]) == language(choice) } ?: unnamed(choice))?.let { return it }
    }
    return null
}

/** What a source says of its audio: the [only] language it names, and [all] of them. */
internal data class SaidAudio(val only: String?, val all: List<String>)

/**
 * The one voice that says no language, taken for [code]: the source [promised] it, and every other voice, playable
 * here or not, says another (#5556).
 */
internal fun Tracks.unnamedAudio(code: String, promised: List<String>): Track? {
    if (promised.none { language(it) == language(code) }) return null
    val (unnamed, named) = everyVoice().partition { it.language.lowercase() in setOf("", "und") }
    if (named.any { it.language in NO_LANGUAGE || language(it.language) == language(code) }) return null
    return unnamed.singleOrNull()?.takeIf { it.group.isTrackSupported(it.index) }
}

/** [TitlePlayback.askedCaption] of Desligada. */
internal const val NO_CAPTIONS = "off"

private const val MAX_DELAY_MS = 10_000L
