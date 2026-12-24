import { useEffect, useEffectEvent, useState } from 'react'
import { FILTER_LAYOUT_WORDS as WORDS } from './filter-layout.ts'

// A search that asks the server as she types (#3370), the same on the site,
// the phone and the TV: Filtros, O que assistir? and the Listas. From the
// first letter to the answer it says it searches, and an answer shows only
// under the text it is for. Client-safe.

/** How long a search waits after the last key. What says it is on its way
 * shows from the key itself, so it stays at least this long: an answer that
 * comes at once never makes it blink. */
const SEARCH_DELAY = 250
/** The shortest text the engine searches. */
const MIN_LETTERS = 2

export type SearchAnswer<T> =
  | { readonly said: 'found'; readonly found: T }
  | { readonly said: 'short' }
  /** The server refused it, or never heard it. */
  | { readonly said: 'failed' }

/** The answer to `text`; none while it is on its way, or with no text.
 * Without `ask`, nothing is asked. */
export function useTypedSearch<T>(
  text: string,
  ask: ((text: string) => Promise<T>) | undefined,
) {
  const [landed, setLanded] = useState<{
    text: string
    answer: SearchAnswer<T>
  }>()
  const asked = ask !== undefined && text !== ''
  const now = useEffectEvent(() => ask?.(text) ?? Promise.reject(new Error()))
  useEffect(() => {
    if (!asked) return
    const run = { active: true }
    const land = (answer: SearchAnswer<T>) => {
      if (run.active) setLanded({ text, answer })
    }
    const timer = setTimeout(() => {
      if (text.length < MIN_LETTERS) land({ said: 'short' })
      else
        now().then(
          (found) => land({ said: 'found', found }),
          () => land({ said: 'failed' }),
        )
    }, SEARCH_DELAY)
    return () => {
      run.active = false
      clearTimeout(timer)
    }
  }, [text, asked])
  const answer = asked && landed?.text === text ? landed.answer : undefined
  return { answer, searching: asked && answer === undefined }
}

/** What an answer says in words; nothing when it has something to show
 * (not `empty`), but for a failure, which is always said. */
export function searchNotice(
  answer: SearchAnswer<unknown> | undefined,
  text: string,
  empty: boolean,
) {
  if (answer?.said === 'failed') return WORDS.searchFailed
  if (!answer || !empty) return undefined
  return answer.said === 'short' ? WORDS.searchShort : WORDS.noneFound(text)
}
