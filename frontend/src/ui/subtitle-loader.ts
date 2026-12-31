import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'

type Engine = NonNullable<HlsJsAdapter['engine']>
type Loader = Engine['config']['loader']
type Load = Parameters<InstanceType<Loader>['load']>
type FragLoader = NonNullable<Engine['config']['fLoader']>
type PlaylistLoader = NonNullable<Engine['config']['pLoader']>
/** What hls.js asks for: a piece has its `frag`, a playlist its `type`. */
type Asked = {
  frag?: { type: string; start: number; end: number }
  type?: string
  id?: number | null
}

/** Said on the video, once for each wait, when a film that plays has had no
 * answer for the text of this moment. `detail` is the last answer. */
export const SUBTITLE_LATE = 'subtitle-late'

const LOOK_MS = 500
/** Looks in a row without the text before saying so: two seconds. */
const LOOKS = 4

const AGAIN_MS = 1000
/** With these the session or the Motor may have ended, and nothing comes: it is
 * asked for ever more rarely, down to this. */
const GONE = new Set([0, 404])
const RARELY_MS = 15_000

/** The engines whose subtitles are asked for until they come. */
const kept = new WeakSet<Engine>()

/** Asks for ever, ever more rarely while nobody answers. `last` is what came of
 * the last try. */
function patience() {
  let answer = 'none'
  let gone = 0
  const again = {
    maxNumRetry: Infinity,
    retryDelayMs: AGAIN_MS,
    maxRetryDelayMs: AGAIN_MS,
    shouldRetry: (
      _: unknown,
      _count: number,
      timeout: boolean,
      response?: { code?: number },
    ) => {
      const code = response?.code ?? 0
      answer = timeout ? 'timeout' : 'http_' + code
      gone = timeout || GONE.has(code) ? gone + 1 : 0
      // hls.js reads it after this.
      again.maxRetryDelayMs = Math.min(
        AGAIN_MS * 2 ** Math.max(0, gone - 1),
        RARELY_MS,
      )
      again.retryDelayMs = again.maxRetryDelayMs
      return true
    },
  }
  return { again, last: () => answer }
}

/** Whether the film plays through the moment of the text `frag`, or through any
 * when it waits for the whole playlist. */
const playsThrough = (
  { currentTime: at, paused, readyState }: HTMLMediaElement,
  frag: Asked['frag'],
) =>
  !paused && readyState >= 3 && (!frag || (at >= frag.start && at < frag.end))

/** Says once, at some look, that the film has gone on without its text. */
function lateness(engine: Engine, frag: Asked['frag'], last: () => string) {
  let looks = 0
  let said = false
  return () => {
    const video = engine.media
    if (!video || said) return
    looks = playsThrough(video, frag) ? looks + 1 : 0
    if (looks < LOOKS) return
    said = true
    video.dispatchEvent(new CustomEvent(SUBTITLE_LATE, { detail: last() }))
  }
}

/** `Usual`, with the subtitles asked for until they come. */
function keeping(engine: Engine, Usual: Loader): Loader {
  return class extends Usual {
    private looking?: number
    override load(...[context, options, callbacks]: Load) {
      const { frag, type, id } = context as Asked
      if (frag ? frag.type !== 'subtitle' : type !== 'subtitleTrack')
        return super.load(context, options, callbacks)
      const { again, last } = patience()
      const look = lateness(engine, frag, last)
      this.looking = window.setInterval(() => {
        // hls.js drops the pieces of a track turned off, and not its playlist.
        // Destroyed, it does not stand in the way when the track is on again.
        if (!frag && engine.subtitleTrack !== id) return this.destroy()
        look()
      }, LOOK_MS)
      super.load(
        context,
        {
          ...options,
          loadPolicy: {
            ...options.loadPolicy,
            timeoutRetry: again,
            errorRetry: again,
          },
        },
        {
          ...callbacks,
          onSuccess: (...data) => {
            window.clearInterval(this.looking)
            callbacks.onSuccess(...data)
          },
        },
      )
    }
    override abort() {
      window.clearInterval(this.looking)
      super.abort()
    }
    override destroy() {
      window.clearInterval(this.looking)
      super.destroy()
    }
  }
}

/** Has the subtitles inside the film of `media`, and their playlists, ask again
 * by themselves. hls.js counts their errors with the film's, and stops loading
 * the film after a few: it never hears of them (#5982). */
export function keepSubtitles(media: HlsJsAdapter) {
  const keep = () => {
    const { engine } = media
    if (!engine || kept.has(engine)) return
    kept.add(engine)
    const { config } = engine
    const { fLoader, pLoader } = config
    const made = new Map<Loader, Loader>()
    /** Reads `config.loader` at each request, as hls.js does: others change it
     * before and after this, and `raceEpisode` for one request alone. */
    const over = (own?: Loader) =>
      function (now: Engine['config']) {
        const Usual = own ?? now.loader
        const Kept = made.get(Usual) ?? keeping(engine, Usual)
        made.set(Usual, Kept)
        return new Kept(now)
      } as unknown as Loader
    config.fLoader = over(fLoader as Loader | undefined) as FragLoader
    config.pLoader = over(pLoader as Loader | undefined) as PlaylistLoader
  }
  keep()
  media.addEventListener('loadstart', keep)
  return () => media.removeEventListener('loadstart', keep)
}
