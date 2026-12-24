import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'

// What she chose on a page of Estatísticas (a bar, a person, a ring, #3322), kept with the page's entry in the
// history: Back from a title finds the same bar open, so the page is as tall as she left it and the router's scroll
// lands on the same place. A new visit is another entry, and opens as the page does. In memory only: the server knows
// none, so a page that loads whole starts from the beginning.

const kept = new Map<string, unknown>()
/** The choices a tab keeps, the newest. */
const KEEP = 200

/** `useState` for the choice of `part`, a name of its own on the page. */
export function useKeptChoice<T>(part: string, initial: T) {
  const router = useRouter()
  const [key] = useState(() => {
    const entry = router.state.location.state.__TSR_key
    return entry === undefined ? null : `${entry} ${part}`
  })
  const [value, set] = useState(() =>
    key !== null && kept.has(key) ? (kept.get(key) as T) : initial,
  )
  const choose = (next: T) => {
    if (key !== null) {
      kept.delete(key)
      kept.set(key, next)
      for (const old of [...kept.keys()].slice(0, -KEEP)) kept.delete(old)
    }
    set(next)
  }
  return [value, choose] as const
}
