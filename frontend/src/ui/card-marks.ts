import { useEffect, useState } from 'react'
import { NEW_LIST } from '@filmes/finder/new-list-words'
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

export type CardSends = {
  /** Já vi, or a Nota. */
  readonly seen: (film: MarkedFilm, said: SeenSaid) => Sent<SeenAnswer>
  readonly undo: (
    film: MarkedFilm,
    tokens: readonly UndoToken[],
  ) => Sent<SeenAnswer>
  /** Não vi: everything she registered of it goes, until `due`. */
  readonly unsee: (film: MarkedFilm) => Sent<{ due: number }>
  readonly restore: (film: MarkedFilm) => Sent<object>
  readonly list: (film: MarkedFilm, on: boolean) => Sent<WatchlistAnswer>
  /** A new Lista of hers with the film (#2986); none where she has no
   * Listas (`/perfis`). */
  readonly newList?: (film: MarkedFilm, title: string) => Sent<object>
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
  list: (film: MarkedFilm, on: boolean) => Sent<WatchlistAnswer>
}

type Next = Omit<Said, 'over'>

/** What she has said since the page was read, by film. */
function useSaid(same: SameCard, keep: CardSends['keep']) {
  const [all, setAll] = useState<Readonly<Record<string, Said>>>({})
  const [held, hold] = useState<{ film: string; due: number } | null>(null)
  // "Desfazer" of a Não vi goes when the server lets the removal go.
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(
      () => {
        setAll((now) => expired(now, held.film))
        hold(null)
      },
      Math.max(0, held.due - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [held])
  const of = (film: MarkedFilm, marks = all) => {
    const said = marks[film.id]
    return said && same(said.over, film) ? said : undefined
  }
  return {
    hold,
    of,
    /** The card with it. */
    now: <F extends MarkedFilm>(film: F): F => {
      const said = of(film)
      if (!said) return film
      return {
        ...film,
        ...(said.seen !== undefined && { seen: said.seen }),
        ...(said.watchlist !== undefined && { watchlist: said.watchlist }),
      }
    },
    say: (film: MarkedFilm, next: Next) => {
      keep?.(film.id, next)
      setAll((marks) => ({
        ...marks,
        [film.id]: { ...of(film, marks), notice: null, ...next, over: film },
      }))
    },
  }
}

type SaidState = ReturnType<typeof useSaid>

/** Já vi, her stars, Não vi and Desfazer of a card. */
function seenActions(sends: CardSends, { of, now, say, hold }: SaidState) {
  /** Sends, then says what the answer does; the card stays as it was when
   * there is none. */
  const answer = async <T extends object>(
    film: MarkedFilm,
    sent: Sent<T>,
    then: (done: T) => Next,
  ): MarkAnswer => {
    const done = await sent
    if (done === undefined) return 'close'
    say(
      film,
      'notice' in done ? { notice: String(done.notice) } : then(done as T),
    )
  }
  return {
    mark: (film: MarkedFilm, said: SeenSaid) => {
      const kept = of(film)
      const tokens = typeof kept?.undo === 'object' ? kept.undo : []
      // Two in a row (Já vi, then her stars) are taken back together.
      const before = tokens.length ? kept?.before : (now(film).seen ?? null)
      return answer(film, sends.seen(now(film), said), (done) => ({
        seen: done.mark,
        undo: [...tokens, ...done.undo],
        before,
      }))
    },
    unsee: (film: MarkedFilm) => {
      const before = now(film).seen ?? null
      return answer(film, sends.unsee(now(film)), ({ due }) => {
        hold({ film: film.id, due })
        return { seen: null, undo: 'unsee', before }
      })
    },
    undo: (film: MarkedFilm) => {
      const kept = of(film)
      if (!kept?.undo?.length) return undefined
      const taken = kept.undo
      const back = () => ({ seen: kept.before, undo: undefined })
      return () =>
        typeof taken === 'string'
          ? answer(film, sends.restore(now(film)), back)
          : answer(film, sends.undo(now(film), taken), back)
    },
  }
}

/** None without `sends`: a visitor's page. */
export function useCardMarks(
  sends: CardSends | undefined,
  same: SameCard,
): CardMarks | undefined {
  const said = useSaid(same, sends?.keep)
  if (!sends) return undefined
  const { of, now, say } = said
  const { mark, unsee, undo } = seenActions(sends, said)
  const list = async (film: MarkedFilm, on: boolean) => {
    const done = await sends.list(now(film), on)
    if (done && 'watchlist' in done) say(film, { watchlist: done.watchlist })
    return done
  }
  return {
    film: now,
    list,
    menu: (film) => ({
      onSeen: () => (now(film).seen == null ? mark(film, 'seen') : unsee(film)),
      onRate: (rating) => mark(film, rating),
      onList: async () => {
        const done = await list(film, now(film).watchlist == null)
        if (done === undefined) return 'close'
        if ('notice' in done) say(film, { notice: done.notice })
      },
      onNewList:
        sends.newList &&
        (async (title) => {
          const done = await sends.newList!(now(film), title)
          if (done === undefined) return 'close'
          if ('notice' in done) return 'failed'
          say(film, { notice: NEW_LIST.made(title) })
        }),
      onUndo: undo(film),
      notice: of(film)?.notice,
    }),
  }
}

/** The Não vi of `film` can no longer be taken back. */
const expired = (all: Readonly<Record<string, Said>>, film: string) =>
  all[film]?.undo === 'unsee'
    ? { ...all, [film]: { ...all[film], undo: undefined } }
    : all
