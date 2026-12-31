import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'

type Engine = NonNullable<HlsJsAdapter['engine']>
type Loader = NonNullable<Engine['config']['fLoader']>
type Load = Parameters<InstanceType<Loader>['load']>

/** Said on the video, once for each wait, when a film that plays has had no
 * answer for the text of this moment. `detail` is the last answer. */
export const SUBTITLE_LATE = 'subtitle-late'

const LOOK_MS = 500
/** Looks in a row without the text before saying so: two seconds. */
const LOOKS = 4

/** Has the subtitles inside the film of `media` ask again by themselves.
 * hls.js counts their errors with the film's, and stops loading the film after
 * a few: it never hears of them (#5982). */
export function keepSubtitles(media: HlsJsAdapter) {
  const kept = new WeakSet<Engine>()
  const keep = () => {
    const { engine } = media
    if (!engine || kept.has(engine)) return
    kept.add(engine)
    const { config } = engine
    const Usual = config.fLoader ?? (config.loader as Loader)
    config.fLoader = class extends Usual {
      private looking?: number
      override load(...[context, options, callbacks]: Load) {
        const { frag } = context
        if (frag.type !== 'subtitle')
          return super.load(context, options, callbacks)
        let answer = 'none'
        const again = {
          maxNumRetry: Infinity,
          retryDelayMs: 1000,
          maxRetryDelayMs: 1000,
          shouldRetry: (
            _: unknown,
            _count: number,
            timeout: boolean,
            response?: { code?: number },
          ) => {
            answer = timeout ? 'timeout' : 'http_' + (response?.code ?? 0)
            return true
          },
        }
        let looks = 0
        this.looking = window.setInterval(() => {
          const video = engine.media
          if (!video) return
          const { currentTime: at, paused, readyState } = video
          const missed =
            !paused && readyState >= 3 && at >= frag.start && at < frag.end
          looks = missed ? looks + 1 : 0
          if (looks < LOOKS) return
          window.clearInterval(this.looking)
          video.dispatchEvent(
            new CustomEvent(SUBTITLE_LATE, { detail: answer }),
          )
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
          callbacks,
        )
      }
      // hls.js calls it after any end of the request.
      override destroy() {
        window.clearInterval(this.looking)
        super.destroy()
      }
    }
  }
  keep()
  media.addEventListener('loadstart', keep)
  return () => media.removeEventListener('loadstart', keep)
}
