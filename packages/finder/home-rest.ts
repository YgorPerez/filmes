// What Início draws while the TV's remote rests (#4277). A card costs the Fire
// Stick some 0.05 s and a row of them half a second: made as she got to them,
// with the arrow held, the open card waited for all of them. So the page makes
// them one at a time while she is still, and an arrow stops that.
import type { HomePlace } from './home-place.ts'

/** How long the remote is still before the page goes on, and the time between
 * two cards. */
export const REST_MS = 400
export const NEXT_MS = 50

type Part = {
  /** Where its shelf is on the page. */
  number: number
  /** Does one thing. Whether there was one to do. */
  next: () => boolean
}

export function restWork(
  place: Pick<HomePlace, 'last' | 'passing' | 'onStepOrStop'>,
) {
  const parts = new Set<Part>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let begun = false
  const work = () => {
    timer = undefined
    if (place.passing()) return
    const here = place.last()?.number ?? 0
    // Prepare the neighboring shelf and the one beyond it. Filling every
    // distant shelf keeps the TV mounting cards through the first arrows.
    const distance = (part: Part) => Math.abs(part.number - here)
    const near = [...parts]
      .filter((part) => distance(part) <= 2)
      .sort((a, b) => distance(a) - distance(b))
    // The nearest shelf first; with nothing to do in any, until something
    // changes.
    if (near.some((part) => part.next())) timer = setTimeout(work, NEXT_MS)
  }
  const wait = (ms: number) => {
    clearTimeout(timer)
    timer = setTimeout(work, ms)
  }
  return {
    add(this: void, part: Part) {
      parts.add(part)
      if (begun && timer === undefined) wait(REST_MS)
      return () => void parts.delete(part)
    },
    begin(this: void) {
      begun = true
      wait(REST_MS)
      const stop = place.onStepOrStop(() => wait(REST_MS))
      return () => {
        begun = false
        clearTimeout(timer)
        timer = undefined
        stop()
      }
    },
  }
}

export type RestWork = ReturnType<typeof restWork>
