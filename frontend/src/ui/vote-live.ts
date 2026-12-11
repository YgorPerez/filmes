import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { Vote } from './vote-swipe'
import { afterDeck, afterUndo, batchOf, noChanges } from './vote-refill'

// The swipe's nãos saved as she taps them, and her batch (#1586, map
// #1503): the rules are `vote-refill.ts`; this keeps the calls one after
// another, so a Desfazer never overtakes the não it takes back, and the
// batch waits for both. Client only.

/** What the deck calls to save each não at once. Absent, the nãos go
 * with the rest when she sends (before #1586, and the Mudar votos). */
export type LiveVotes<F extends { id: string } = { id: string }> = {
  /** Saves her não; false when it was not kept. */
  no: (film: string) => Promise<boolean>
  /** Takes back her saved não; the films that came in its place, or
   * null when it was not taken back. */
  undo: (film: string) => Promise<readonly string[] | null>
  /** Her next round, from the list her nãos rebuilt. */
  round: () => Promise<readonly F[]>
}

type LiveState<F extends { id: string }> = {
  films: readonly F[]
  setFilms: (update: (films: readonly F[]) => readonly F[]) => void
  votes: readonly Vote[]
}

/** A promise already settled: nothing waits yet. */
const SETTLED: Promise<unknown> = Promise.resolve()

/** Saves and takes back her nãos as she answers, and deals her batch once
 * her deck ends with no sim. `saved`: the nãos the server has, which the
 * form leaves out; `asking`: Nada agradou?; `dealing`: the batch is on
 * its way. */
export function useLiveVotes<F extends { id: string }>(
  live: LiveVotes<F> | null,
  { films, setFilms, votes }: LiveState<F>,
) {
  const chain = useRef<Promise<unknown>>(SETTLED)
  const wanted = useRef<ReadonlySet<string>>(new Set())
  const dealt = useRef(false)
  const [saved, setSaved] = useState<ReadonlySet<string>>(new Set())
  const [batchAt, setBatchAt] = useState<number | null>(null)
  const [spent, setSpent] = useState(false)

  const queue = (task: () => Promise<unknown>) => {
    chain.current = chain.current.then(task, task)
  }
  // Her não taken back: the cards that came in its place go, and a batch
  // she has not reached goes whole, to be worked out again.
  const undone = useEffectEvent((film: string, came: readonly string[]) => {
    setSaved((s) => new Set([...s].filter((f) => f !== film)))
    const reached = votes.length
    setFilms((now) => afterUndo(now, reached, batchAt, came).films)
    if (batchAt !== null && reached < batchAt) {
      setBatchAt(null)
      setSpent(false)
    }
  })
  const sync = useEffectEvent(
    (deck: readonly F[], answers: readonly Vote[]) => {
      if (!live) return
      const { save, undo } = noChanges(deck, answers, wanted.current)
      if (save.length === 0 && undo.length === 0) return
      const undoing = new Set(undo)
      wanted.current = new Set(
        [...wanted.current, ...save].filter((f) => !undoing.has(f)),
      )
      for (const film of save)
        queue(async () => {
          if (await live.no(film)) setSaved((s) => new Set([...s, film]))
        })
      for (const film of undo)
        queue(async () => {
          const came = await live.undo(film)
          if (came !== null) undone(film, came)
        })
    },
  )
  useEffect(() => {
    sync(films, votes)
  }, [films, votes])

  const ended = votes.length >= films.length && films.length > 0
  const next = live && ended ? afterDeck(votes, batchAt !== null) : 'send'
  const wantsBatch = next === 'batch' && !spent
  const batch = useEffectEvent((round: readonly F[]) => {
    dealt.current = false
    const more = batchOf(round, films)
    if (more.length === 0) {
      setSpent(true)
      return
    }
    setBatchAt(films.length)
    setFilms((now) => [...now, ...more])
  })
  const deal = useEffectEvent(() => {
    if (!live || dealt.current) return
    dealt.current = true
    queue(async () => batch(await live.round().catch(() => [])))
  })
  useEffect(() => {
    if (wantsBatch) deal()
  }, [wantsBatch])

  return { saved, dealing: wantsBatch, asking: next === 'ask' }
}
