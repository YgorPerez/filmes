import type { DeckFilm } from '#/platform/session-votes'
import { useEffect, useState, useEffectEvent, useRef } from 'react'
import { openStorage } from './billboard-marks'
import { type Vote } from './vote-swipe'
import { VOTE_BATCH_SIZE } from '#/content/session-link-address'
import { useHydrated } from './post-form'

// The same N films for everyone (#1511): while she swipes, another
// Presente's não takes a film out and the Session is redone with the next
// one in its place. The cards she has not reached follow: a film that left
// the screen gives its place to a film of the screen her deck does not
// have yet, in the screen's order. The cards she already answered stay as
// they are, and the films that came in for them are the ones that "chegou
// depois" once she sends (#939). Every card she has not reached takes the
// screen's `match` too: whether her yes on it ends the voting.

/** Her deck with the cards from `reached` on following `screen`, the
 * current screen's films; the same array when nothing changed. */
export function refillDeck<F extends Pick<DeckFilm, 'id' | 'mine' | 'match'>>(
  deck: readonly F[],
  reached: number,
  screen: readonly F[],
): readonly F[] {
  const now = new Map(screen.map((film) => [film.id, film]))
  const held = new Set(deck.map((film) => film.id))
  const spare = screen.filter((film) => !held.has(film.id) && !film.mine)
  let changed = false
  const next = deck.map((film, i) => {
    if (i < reached) return film
    const current = now.get(film.id)
    const replaced = current ?? spare.shift()
    if (replaced === undefined) return film
    if (replaced.id !== film.id || replaced.match !== film.match) changed = true
    return replaced
  })
  return changed ? next : deck
}

// The swipe in progress on the Link da Sessão, kept in this browser's
// localStorage until she sends (#967): a reload mid-swipe used to start
// again at "Filme 1 de 5" with every Voto lost. Each film keeps its
// reveria too (#1211): the review showed "Já vi, mas reveria" kept, and a
// reload dropped it. Per Sessão and Presente (Mudar votos apart), by
// film: a redo between the reload and her next card keeps the Votos on
// the films still in the deck, in order. Storage
// that throws or is missing keeps nothing, and the deck works as before.
// Code, not a piece.

const VALID_VOTES: ReadonlySet<string> = new Set([
  'yes',
  'no',
  'like',
  'dislike',
  'never',
])

/** The key of one Presente's draft on one Session. */
export const draftKey = (session: string, person: string, revote: boolean) =>
  `filmes-votos:${session}:${person}${revote ? ':mudar' : ''}`

/** What a draft gives back: the Votos, as the deck's answers, and the
 * films she said she would rewatch (#401). */
type Draft = { votes: Vote[]; rewatch: string[] }

const NO_DRAFT: Draft = { votes: [], rewatch: [] }

/** One film's entry: the Vote alone, or `{ vote, rewatch: true }` when she
 * marked the reveria (the vote may be missing: marked on the card she is
 * on, before she answers it). */
function entryOf(kept: unknown): { vote?: Vote; rewatch: boolean } {
  const isVote = (v: unknown): v is Vote =>
    typeof v === 'string' && VALID_VOTES.has(v)
  if (isVote(kept)) return { vote: kept, rewatch: false }
  if (typeof kept !== 'object' || kept === null) return { rewatch: false }
  const { vote, rewatch } = kept as Record<string, unknown>
  return { vote: isVote(vote) ? vote : undefined, rewatch: rewatch === true }
}

/** The draft kept under `key`: the Votos of the longest run of `films`,
 * from the first, that each has one, and the reveria on any of `films`. */
export function readDraft(key: string, films: readonly string[]): Draft {
  try {
    const kept: unknown = JSON.parse(openStorage()?.getItem(key) ?? '{}')
    if (typeof kept !== 'object' || kept === null) return NO_DRAFT
    const byFilm = kept as Record<string, unknown>
    const votes: Vote[] = []
    let running = true
    const rewatch: string[] = []
    for (const film of films) {
      const { vote, rewatch: again } = entryOf(byFilm[film])
      if (again) rewatch.push(film)
      if (running && vote) votes.push(vote)
      else running = false
    }
    return { votes, rewatch }
  } catch {
    return NO_DRAFT
  }
}

/** Keeps `votes` on `films`, and the reveria on `rewatch`, under `key`;
 * none of either, the draft goes. */
export function writeDraft(
  key: string,
  films: readonly string[],
  votes: readonly Vote[],
  rewatch: ReadonlySet<string> = new Set(),
): void {
  try {
    const store = openStorage()
    const marked = films.filter((film) => rewatch.has(film))
    if (votes.length === 0 && marked.length === 0) {
      store?.removeItem(key)
      return
    }
    const byFilm: Record<string, unknown> = Object.fromEntries(
      votes.map((vote, i) => [films[i], vote]),
    )
    for (const film of marked) {
      const vote = byFilm[film]
      byFilm[film] =
        vote === undefined ? { rewatch: true } : { vote, rewatch: true }
    }
    store?.setItem(key, JSON.stringify(byFilm))
  } catch {
    // Full or blocked: the draft is only a convenience.
  }
}

/** The draft's place in the deck: once the page hydrates, the Votos kept
 * come back (`restore`, during that render, as React derives state), and
 * from then on each change is kept. Before that, nothing is written: the
 * deck's first render, empty, would erase the draft. */
export function useDraft(
  key: string | null,
  films: readonly string[],
  votes: readonly Vote[],
  rewatch: ReadonlySet<string>,
  /** Sets the deck's Votos and reveria: the state setters of the component
   * that calls this hook. */
  restore: (draft: Draft) => void,
) {
  const hydrated = useHydrated()
  const ids = films.join(',')
  const deck = key === null ? null : `${key}|${ids}`
  const [read, setRead] = useState<string | null>(null)
  if (hydrated && deck !== null && read !== deck) {
    setRead(deck)
    const kept = readDraft(key!, films)
    if (kept.votes.length > 0 || kept.rewatch.length > 0) restore(kept)
  }
  useEffect(() => {
    if (key !== null && read === `${key}|${ids}`)
      writeDraft(key, ids.split(','), votes, rewatch)
  }, [key, ids, votes, rewatch, read])
}

// Each não saved at once, and the refill when her deck ends (#1586, map
// #1503). Her não is her Trocado the moment she taps it, and the Session
// is redone in the background; her sims and Vis still go when she sends.
// Her own cards don't move while she swipes: only once her deck ends with
// no sim does a batch of 5 films come at its end, from the rebuilt list,
// without what she already has. A batch that also ends with no sim asks
// "Nada agradou?" instead of a third. Desfazer of a saved não takes it
// back on the server: the card that came in its place and that she has
// not reached goes, and a batch not shown yet is worked out again.

/** The films a batch brings. */
export const BATCH_SIZE = VOTE_BATCH_SIZE

/** What comes once she answered her last card: send (she gave a sim),
 * a batch (her first deck had none), or Nada agradou? (her batch had
 * none either). Without saving each não (no `live`), always send. */
export function afterDeck(
  votes: readonly Vote[],
  batched: boolean,
): 'send' | 'batch' | 'ask' {
  if (votes.includes('yes')) return 'send'
  return batched ? 'ask' : 'batch'
}

/** The batch out of her next round, up to `BATCH_SIZE` films she does not
 * have yet, in the round's order. */
export function batchOf<F extends { id: string }>(
  round: readonly F[],
  held: readonly { id: string }[],
): F[] {
  const have = new Set(held.map((film) => film.id))
  return round.filter((film) => !have.has(film.id)).slice(0, BATCH_SIZE)
}

/** Her nãos to save and to take back: the nãos she has now against those
 * already saved. A Nunca mais is no não here: it goes when she sends. */
export function noChanges(
  films: readonly { id: string }[],
  votes: readonly Vote[],
  saved: ReadonlySet<string>,
): { save: string[]; undo: string[] } {
  const now = new Set(
    films.filter((_, i) => votes[i] === 'no').map((film) => film.id),
  )
  return {
    save: [...now].filter((film) => !saved.has(film)),
    undo: [...saved].filter((film) => !now.has(film)),
  }
}

/** Her deck once she took a saved não back: the cards from `reached` on
 * whose film came in in its place go, and a batch she has not reached
 * yet (`batchAt`, where it starts) goes whole, to be worked out again. */
export function afterUndo<F extends { id: string }>(
  films: readonly F[],
  reached: number,
  batchAt: number | null,
  replacements: readonly string[],
): { films: readonly F[]; batchAt: number | null } {
  if (batchAt !== null && reached < batchAt)
    return { films: films.slice(0, batchAt), batchAt: null }
  const gone = new Set(replacements)
  const next = films.filter((film, i) => i < reached || !gone.has(film.id))
  return {
    films: next.length === films.length ? films : next,
    batchAt,
  }
}

// The swipe's nãos saved as she taps them, and her batch (#1586, map
// #1503): the rules are `session-votes.tsx`; this keeps the calls one after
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
