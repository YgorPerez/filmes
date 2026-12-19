import { useEffect, useState } from 'react'
import { estimateProgress } from './page-shape'

const learned = new Map<string, number>()
/** The measured shelf and resolver times, and the player's buffer target.
 * Refine each phase locally, without recording title ids or addresses. */
export function useEstimate(kind: string, index: number, delay = 0) {
  const [label, setLabel] = useState('')
  useEffect(() => {
    const start = performance.now()
    const base = kind.startsWith('page.') ? [1054] : [1260, 1000, 2500]
    const times = base.map((ms, i) => learned.get(kind + i) ?? ms)
    function tick() {
      const elapsed = performance.now() - start
      if (elapsed >= delay) setLabel(estimateProgress(index, times, elapsed))
    }
    const timer = setInterval(tick, 500)
    tick()
    return () => {
      clearInterval(timer)
      const duration = performance.now() - start
      if (duration >= 50 && duration < 120000)
        learned.set(
          kind + index,
          Math.round(times[index]! * 0.7 + duration * 0.3),
        )
    }
  }, [kind, index, delay])
  return label
}
