// The Catálogo search that runs while the Dono types (#235): the lookups of
// the forms that post (`person-parts.tsx`) and the top bar's box (#476).

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { SearchAnswer } from './film-search'

/** How long the search waits after the last key. */
const DEBOUNCE_MS = 300
/** The shortest text the engine searches. */
const MIN_LENGTH = 2
/** A whole IMDb id: searched at once. */
const IMDB_ID = /^tt\d{7,}$/

/** The search of what the Dono types: `answer` for the text `query`,
 * `searching` while one runs. Only the latest search lands. `search` asks
 * the Catálogo; it may change between renders. */
export function useLiveSearch(
  on: boolean,
  typed: string,
  initial: SearchAnswer | null,
  search: (text: string) => Promise<SearchAnswer | null>,
  /** Hears each answer that lands, as it lands. */
  onLand?: (answer: SearchAnswer | null) => void,
) {
  const [query, setQuery] = useState(typed)
  const [answer, setAnswer] = useState(initial)
  const [searching, setSearching] = useState(false)
  const latest = useRef(0)
  const searched = useRef(typed)
  const ask = useEffectEvent(search)
  const landed = useEffectEvent((found: SearchAnswer | null) => onLand?.(found))

  useEffect(() => {
    if (!on) return
    const text = query.trim()
    if (text === searched.current) return
    const run = ++latest.current
    const land = (found: SearchAnswer | null) => {
      if (run !== latest.current) return
      searched.current = text
      setAnswer(found)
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

  /** Puts `text` in the field as searched already: the answer stays. */
  const fill = (text: string) => {
    latest.current++
    searched.current = text
    setSearching(false)
    setQuery(text)
  }

  return { query, setQuery, fill, answer, searching }
}
