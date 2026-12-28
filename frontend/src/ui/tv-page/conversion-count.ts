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
  /** Who stopped it: a player with the same limit may do it just before the
   * film gives up by itself. */
  function stop(video: HTMLVideoElement) {
    if (video.error) return ends('failed')
    const isOver = performance.now() - began! >= limit - SLACK_MS
    ends(isOver ? 'silent' : 'left')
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
    of: <F extends Film>(film: F): F => ({
      ...film,
      start(video, at, lost) {
        began = performance.now()
        limit = allowed()
        why = undefined
        film.start(video, at, () => {
          ends(why)
          lost()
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
