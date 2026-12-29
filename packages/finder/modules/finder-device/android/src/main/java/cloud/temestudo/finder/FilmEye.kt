package cloud.temestudo.finder

/**
 * What the player on the screen shows of a playback start (#4327): when the picture moves, when the sound plays, and what
 * stops them. It only looks. A stop is told with the moment it began, once it lasted as long as the site's
 * playback-start-watch.ts waits for: a second for the picture, two for the sound.
 *
 * [frame], [playing] and [heard] come from the threads of the player; the rest is the main thread's.
 */
internal class FilmEye(private val tell: (StartEvent) -> Unit) {
    private var place: Long? = null
    private var movedAt: Long? = null
    private var frameAt = 0L
    /** It stood still between two frames, both since the last look. */
    private var gap: LongRange? = null
    private var soundAt: Long? = null
    private var heardAt = 0L
    /** What was told of the film. */
    private var moving = false
    private var sound: StartSound? = null

    /** When the last frame that moved came, for a player that takes over. */
    @get:Synchronized val lastFrame get() = frameAt

    /** The frame of [media], a place of the film, is on the screen at [at]. Whether the picture began to move with it. */
    @Synchronized fun frame(media: Long, at: Long): Boolean {
        val before = place
        place = media
        if (before == null || before == media) return false
        val began = movedAt == null
        if (began) movedAt = at
        else if (at - frameAt >= STOPPED_MS && gap == null) gap = frameAt..at
        frameAt = at
        return began
    }

    /** The speaker plays since [at]. */
    @Synchronized fun playing(at: Long) {
        if (soundAt == null) soundAt = at
    }

    /** Some sound was handed to the device: it says nothing of when it is heard. */
    @Synchronized fun heard(at: Long) {
        heardAt = at
    }

    /** The next two frames are the first ones: the player went elsewhere in the film by itself, or it is another player. */
    @Synchronized fun jumped() {
        place = null
        if (!moving) movedAt = null
    }

    /** Another file, or the same again, with no film yet: nothing seen is of it. */
    @Synchronized fun reopen() {
        place = null
        movedAt = null
        gap = null
        soundAt = null
        heardAt = 0
        moving = false
        sound = null
    }

    /** The film had begun in a player that is gone, which showed its last frame at [frame]. */
    @Synchronized fun goOn(frame: Long) {
        reopen()
        movedAt = frame
        frameAt = frame
        moving = true
    }

    /** [silent]: the file has no sound track. */
    @Synchronized fun look(now: Long, silent: Boolean) {
        val began = movedAt
        if (!moving && began != null) {
            moving = true
            tell(StartEvent.Picture(began, true))
        }
        listen(now, silent)
        gap?.let {
            tell(StartEvent.Picture(it.first, false))
            tell(StartEvent.Picture(it.last, true))
        }
        gap = null
        if (!moving) return
        if (stands(now)) return
        silences(now)
        if (sound != null) tell(StartEvent.Seen(vouched()))
    }

    /** Tells the picture that already stands still, before what she does to the film hides why. */
    @Synchronized fun settle(now: Long) {
        if (moving) stands(now)
    }

    private fun listen(now: Long, silent: Boolean) {
        if (sound != null) return
        val at = soundAt
        val began = movedAt
        if (at != null) hears(StartSound.PLAYING, at)
        else if (!moving || began == null) return
        else if (silent) hears(StartSound.NONE, began)
        // The film runs and its sound went out, and the device never said that it plays.
        else if (heardAt > 0 && now - began >= LAGS_MS) hears(StartSound.UNKNOWN, began)
    }

    private fun hears(state: StartSound, at: Long) {
        sound = state
        tell(StartEvent.Sound(at, state))
    }

    private fun stands(now: Long): Boolean {
        if (now - frameAt < STOPPED_MS) return false
        tell(StartEvent.Picture(frameAt, false))
        moving = false
        movedAt = null
        place = null
        return true
    }

    /** The picture goes on and nothing more is handed to the speaker. */
    private fun silences(now: Long) {
        if (sound != StartSound.PLAYING || heardAt == 0L || now - heardAt < LAGS_MS) return
        hears(StartSound.STOPPED, heardAt)
        sound = null
        soundAt = null
        heardAt = 0
    }

    private fun vouched() = if (sound == StartSound.PLAYING && heardAt > 0) minOf(frameAt, heardAt) else frameAt

    companion object {
        const val STOPPED_MS = 1_000L
        const val LAGS_MS = 2_000L
    }
}
