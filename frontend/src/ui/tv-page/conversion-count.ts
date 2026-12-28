import type { TvConversion } from '#/content/tv-conversion'
import type { Film } from './player'
import type { Troubles } from './trouble'

type Ended = TvConversion['ended']
/** What two timers of the same length may end apart. */
const SLACK_MS = 100

/** Times one converted film until it can play, and `say`s it once (#4758). It
 * only listens: the film goes on as it would. `allowed`: the ms it is given. */
export function conversionCount(
  allowed: () => number,
  say: (said: Pick<TvConversion, 'ended' | 'ms' | 'wait'>) => void,
) {
  let began: number | undefined
  let limit = 0
  /** Why nothing came yet; none when nothing was asked. */
  let why: Ended | undefined
  let stopped = () => {}
  function ends(ended?: Ended) {
    if (began === undefined) return
    const ms = Math.round(performance.now() - began)
    began = undefined
    if (ended) say({ ended, ms, wait: limit / 1000 })
  }
  /** A player with the same limit may stop it just before the film gives up by
   * itself. */
  const isOver = () => performance.now() - began! >= limit - SLACK_MS
  function stop(video: HTMLVideoElement) {
    if (video.error) return ends('failed')
    ends(isOver() ? 'silent' : 'left')
  }
  const trouble: Troubles = (kind, cause) => {
    // It only repeats that the film is lost.
    if (kind === 'converted_film') return
    if (cause?.status) why = 'refused'
    else why = cause?.reason === 'no_answer' ? 'silent' : 'failed'
  }
  return {
    trouble,
    works: () => ends('answered'),
    replaced: () => ends('replaced'),
    /** The time of her pick ended, with this film in the middle of its own:
     * nobody left it, and its wait proves nothing (#4669). True when so. */
    cutShort() {
      const isCut = began !== undefined && !isOver()
      ends(isCut ? undefined : 'silent')
      return isCut
    },
    of: <F extends Film>(film: F): F => ({
      ...film,
      start(video, at, lost) {
        began = performance.now()
        limit = allowed()
        why = undefined
        film.start(video, at, (reason) => {
          ends(why)
          lost(reason)
        })
        stopped = () => stop(video)
      },
      stop() {
        stopped()
        film.stop()
      },
    }),
  }
}
