import { useEffect, useState } from 'react'
import type { SeenMark } from '@filmes/finder/title-card'
import type {
  SeenAnswer,
  SeenSaid,
  UndoToken,
  WatchlistAnswer,
} from '#/content/gallery-search'
import type { CardMenuMarks, MarkAnswer } from './ds/card-menu'

// What she says of the titles of a page from their cards (#562, #566, #2968): her Já vi, her Nota and Minha lista. Each
// card says what it came with, or what she has just said of it. Início and Explorar share it, so it brings no queue nor
// server call of its own: the page gives them (`CardSends`), and Início's come with the first mark.

export type CardFacts = {
  seen?: SeenMark | null
  watchlist?: string | null
}

export type MarkedFilm = CardFacts & { id: string; title: string }

/** Nothing when the edit waits on this device. */
type Sent<T> = Promise<T | { notice: string } | undefined>

export type SeenSent = Exclude<SeenAnswer, { error: unknown }>
export type ListSent = Exclude<WatchlistAnswer, { error: unknown }>

export type CardSends = {
  /** Já vi, or a Nota. */
  readonly seen: (film: MarkedFilm, said: SeenSaid) => Sent<SeenSent>
  readonly undo: (
    film: MarkedFilm,
    tokens: readonly UndoToken[],
  ) => Sent<SeenSent>
  /** Não vi: everything she registered of it goes, until `due`. */
  readonly unsee: (film: MarkedFilm) => Sent<{ due: number }>
  readonly restore: (film: MarkedFilm) => Sent<object>
  readonly list: (film: MarkedFilm, on: boolean) => Sent<ListSent>
  /** Hears what each card says after a mark. */
  readonly keep?: (film: string, facts: CardFacts) => void
}

type Said = {
  readonly over: MarkedFilm
  readonly seen?: SeenMark | null
  /** What Desfazer takes back, and the mark it gives back. */
  readonly undo?: readonly UndoToken[] | 'unsee'
  readonly before?: SeenMark | null
  readonly watchlist?: string | null
  readonly notice?: string | null
}

/** Whether a mark said over one card holds for another of the same film. */
export type SameCard = (said: MarkedFilm, now: MarkedFilm) => boolean

/** Explorar's: a card read again is newer than what she said of the one
 * before it (the film's sheet stamped it, #1695). */
export const sameRead: SameCard = (said, now) => said === now

/** Início's, where a film stands in many rows. */
export const sameFacts: SameCard = (said, now) =>
  (said.seen ?? null) === (now.seen ?? null) &&
  (said.watchlist ?? null) === (now.watchlist ?? null)

export type CardMarks = {
  /** The card with what she has said since. */
  film: <F extends MarkedFilm>(film: F) => F
  menu: (film: MarkedFilm) => CardMenuMarks
  list: (film: MarkedFilm, on: boolean) => Sent<ListSent>
}

/** None without `sends`: a visitor's page. */
export function useCardMarks(
  sends: CardSends | undefined,
  same: SameCard,
): CardMarks | undefined {
  const [all, setAll] = useState<Readonly<Record<string, Said>>>({})
  const [held, setHeld] = useState<{ film: string; due: number } | null>(null)
  // "Desfazer" of a Não vi goes when the server lets the removal go.
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(
      () => {
        setAll((now) => expired(now, held.film))
        setHeld(null)
      },
      Math.max(0, held.due - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [held])
  if (!sends) return undefined

  const saidOf = (film: MarkedFilm) => {
    const said = all[film.id]
    return said && same(said.over, film) ? said : undefined
  }
  const now = <F extends MarkedFilm>(film: F): F => {
    const said = saidOf(film)
    if (!said) return film
    return {
      ...film,
      ...(said.seen !== undefined && { seen: said.seen }),
      ...(said.watchlist !== undefined && { watchlist: said.watchlist }),
    }
  }
  const say = (film: MarkedFilm, next: Omit<Said, 'over'>) => {
    sends.keep?.(film.id, next)
    setAll((marks) => {
      const said = marks[film.id]
      const kept = said && same(said.over, film) ? said : undefined
      return {
        ...marks,
        [film.id]: { ...kept, notice: null, ...next, over: film },
      }
    })
  }
  /** Sends, then says what the answer does; the card stays as it was when
   * there is none. */
  const answer = async <T extends object>(
    film: MarkedFilm,
    sent: Sent<T>,
    then: (done: T) => Omit<Said, 'over'>,
  ): MarkAnswer => {
    const done = await sent
    if (done === undefined) return 'close'
    say(film, 'notice' in done ? { notice: String(done.notice) } : then(done as T))
  }

  const mark = (film: MarkedFilm, said: SeenSaid) => {
    const kept = saidOf(film)
    const tokens = typeof kept?.undo === 'object' ? kept.undo : []
    // Two in a row (Já vi, then her stars) are taken back together.
    const before = tokens.length ? kept?.before : (now(film).seen ?? null)
    return answer(film, sends.seen(now(film), said), (done) => ({
      seen: done.mark,
      undo: [...tokens, ...done.undo],
      before,
    }))
  }
  const unsee = (film: MarkedFilm) => {
    const before = now(film).seen ?? null
    return answer(film, sends.unsee(now(film)), ({ due }) => {
      setHeld({ film: film.id, due })
      return { seen: null, undo: 'unsee', before }
    })
  }
  const undo = (film: MarkedFilm) => {
    const kept = saidOf(film)
    if (!kept?.undo?.length) return undefined
    const taken = kept.undo
    const back = () => ({ seen: kept.before, undo: undefined })
    return () =>
      typeof taken === 'string'
        ? answer(film, sends.restore(now(film)), back)
        : answer(film, sends.undo(now(film), taken), back)
  }
  const list = async (film: MarkedFilm, on: boolean) => {
    const done = await sends.list(now(film), on)
    if (done && 'watchlist' in done)
      say(film, { watchlist: done.watchlist })
    return done
  }
  return {
    film: now,
    list,
    menu: (film) => ({
      onSeen: () =>
        now(film).seen == null ? mark(film, 'seen') : unsee(film),
      onRate: (rating) => mark(film, rating),
      onList: async () => {
        const done = await list(film, now(film).watchlist == null)
        if (done === undefined) return 'close'
        if ('notice' in done) say(film, { notice: done.notice })
      },
      onUndo: undo(film),
      notice: saidOf(film)?.notice,
    }),
  }
}

/** The Não vi of `film` can no longer be taken back. */
const expired = (all: Readonly<Record<string, Said>>, film: string) =>
  all[film]?.undo === 'unsee'
    ? { ...all, [film]: { ...all[film], undo: undefined } }
    : all
