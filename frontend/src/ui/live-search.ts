// The Catálogo search that runs while the Dono types (#235): the lookups of
// the forms that post (`person-parts.tsx`) and the top bar's box (#476).

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { SearchAnswer } from './film-search'

/** How long the search waits after the last key. */
const DEBOUNCE_MS = 300
/** The shortest text the engine searches. */
export const MIN_LENGTH = 2
/** A whole IMDb id: searched at once. */
const IMDB_ID = /^tt\d{7,}$/

/** What an answer that lands comes with: the text it answers, and the
 * field's `fill`. */
export type Landed = { text: string; fill: (text: string) => void }

/** The search of what the Dono types: `answer` for the text `query`,
 * `searching` while one runs, `answered` the text `answer` is for. Only the latest search lands. `search` asks
 * the Catálogo; it may change between renders. */
export function useLiveSearch(
  on: boolean,
  typed: string,
  initial: SearchAnswer | null,
  search: (text: string) => Promise<SearchAnswer | null>,
  /** Hears each answer that lands, as it lands, with the text it answers
   * and `fill`, to empty the field from there. */
  onLand?: (answer: SearchAnswer | null, landed: Landed) => void,
) {
  const [query, setQuery] = useState(typed)
  /** The answer, and the text it is for. */
  const [result, setResult] = useState(() => ({
    answer: initial,
    answered: typed.trim(),
  }))
  const [searching, setSearching] = useState(false)
  const latest = useRef(0)
  const searched = useRef(typed)
  const ask = useEffectEvent(search)
  /** Puts `text` in the field as searched already: the answer stays. */
  const fill = (text: string) => {
    latest.current++
    searched.current = text
    setSearching(false)
    setResult((before) => ({ ...before, answered: text.trim() }))
    setQuery(text)
  }
  // The text the answer is for is the one searched last.
  const landed = useEffectEvent((found: SearchAnswer | null) =>
    onLand?.(found, { text: searched.current, fill }),
  )

  useEffect(() => {
    if (!on) return
    const text = query.trim()
    if (text === searched.current) return
    const run = ++latest.current
    const land = (found: SearchAnswer | null) => {
      if (run !== latest.current) return
      searched.current = text
      setResult({ answer: found, answered: searched.current })
      setSearching(false)
      landed(found)
    }
    if (text.length < MIN_LENGTH) {
      land(null)
      return
    }
    const timer = setTimeout(
      () => {
        setSearching(true)
        ask(text).then(land, () =>
          land({ query: text, refused: 'indisponivel' }),
        )
      },
      IMDB_ID.test(text) ? 0 : DEBOUNCE_MS,
    )
    return () => clearTimeout(timer)
  }, [on, query])

  return { query, setQuery, fill, ...result, searching }
}
