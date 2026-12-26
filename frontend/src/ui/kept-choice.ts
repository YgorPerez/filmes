import { useRouter } from '@tanstack/react-router'
import { useCallback, useState } from 'react'

// What she chose on a page of Estatísticas (a bar, a person, a ring, #3322), kept with the page's entry in the
// history: Back from a title finds the same bar open, so the page is as tall as she left it and the router's scroll
// lands on the same place. A new visit is another entry, and opens as the page does. In memory only: the server knows
// none, so a page that loads whole starts from the beginning.

const kept = new Map<string, unknown>()
/** The choices a tab keeps, the newest. */
const KEEP = 200

/** What was kept with this entry as `part`, a name of its own on the page,
 * and what keeps another. */
export function useKeptEntry<T>(part: string) {
  // A story has no router, and keeps nothing.
  const router = useRouter({ warn: false }) as
    | ReturnType<typeof useRouter>
    | undefined
  const [key] = useState(() => {
    const entry = router?.state.location.state.__TSR_key
    return entry === undefined ? null : `${entry} ${part}`
  })
  const [value] = useState(() =>
    key === null ? undefined : (kept.get(key) as T | undefined),
  )
  const keep = useCallback(
    (next: T | undefined) => {
      if (key === null) return
      kept.delete(key)
      kept.set(key, next)
      for (const old of [...kept.keys()].slice(0, -KEEP)) kept.delete(old)
    },
    [key],
  )
  return [value, keep] as const
}

/** `useState` for the choice of `part`. */
export function useKeptChoice<T>(part: string, initial: T) {
  const [before, keep] = useKeptEntry<T>(part)
  const [value, set] = useState(before === undefined ? initial : before)
  const choose = (next: T) => {
    keep(next)
    set(next)
  }
  return [value, choose] as const
}
