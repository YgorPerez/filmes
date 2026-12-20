import { useEffect, useState } from 'react'
import { estimateProgress } from './page-shape'

function previous(key: string, fallback: number) {
  const recent = learned.get(key)
  if (recent) return recent
  try {
    const value = Number(globalThis.localStorage?.getItem(key))
    return value >= 50 && value <= 120000 ? value : fallback
  } catch {
    return fallback
  }
}

const learned = new Map<string, number>()
/** The measured shelf and resolver times, and the player's buffer target.
 * Refine each phase locally, without recording title ids or addresses. */
export function useEstimate(kind: string, index: number, delay = 0) {
  const [label, setLabel] = useState('')
  useEffect(() => {
    const start = performance.now()
    const base = kind.startsWith('page.') ? [1054] : [1260, 1000, 2500]
    const key = (i: number) =>
      'finder.timing.' +
      (i === 0 && kind.startsWith('play') ? 'play' : kind) +
      '.' +
      i
    const times = base.map((ms, i) => previous(key(i), ms))
    function tick() {
      const elapsed = performance.now() - start
      if (elapsed >= delay) setLabel(estimateProgress(index, times, elapsed))
    }
    const timer = setInterval(tick, 500)
    tick()
    return () => {
      clearInterval(timer)
      const duration = performance.now() - start
      if (duration < 50 || duration >= 120000) return
      const value = Math.round(times[index]! * 0.7 + duration * 0.3)
      learned.set(key(index), value)
      try {
        globalThis.localStorage?.setItem(key(index), String(value))
      } catch {
        // Restricted storage still learns for the current session.
      }
    }
  }, [kind, index, delay])
  return label
}

/** Download updates arrive as the same human-readable estimate over the native bridge. */
export function progressPercent(label: string) {
  return Math.min(99, Number(/≈(\d+)%/.exec(label)?.[1] ?? 0))
}
