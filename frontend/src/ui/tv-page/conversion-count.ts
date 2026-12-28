import type { TvConversion } from '#/content/tv-conversion'
import type { Film } from './player'
import type { Troubles } from './trouble'

type Ended = TvConversion['ended']

/** Times one converted film until it gives its first picture, and `say`s it
 * once (#4758). It only listens: the film goes on as it would. */
export function conversionCount(say: (ended: Ended, ms: number) => void) {
  let began: number | undefined
  /** Why nothing came yet; none when nothing was asked. */
  let why: Ended | undefined
  let stopped = () => {}
  function ends(ended?: Ended) {
    if (began === undefined) return
    const ms = Math.round(performance.now() - began)
    began = undefined
    if (ended) say(ended, ms)
  }
  const trouble: Troubles = (kind, { status, reason } = {}) => {
    // It only repeats that the film is lost.
    if (kind === 'converted_film') return
    if (status) why = 'refused'
    else why = reason === 'no_answer' ? 'silent' : 'failed'
  }
  return {
    trouble,
    works: () => ends('answered'),
    replaced: () => ends('replaced'),
    of: <F extends Film>(film: F): F => ({
      ...film,
      start(video, at, lost) {
        began = performance.now()
        film.start(video, at, () => {
          ends(why)
          lost()
        })
        stopped = () => ends(video.error ? 'failed' : 'left')
      },
      stop() {
        stopped()
        film.stop()
      },
    }),
  }
}
