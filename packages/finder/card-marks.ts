// What she says of a title from a card's sheet on the phone and the TV
// (#2806, #2968), as the site's does: Já vi, her Nota and Minha lista. They act
// as the profile that chooses. Nothing is read to open a sheet: a card brings
// her Já vi and the list of hers it is on (#2841).
import { useEffect, useMemo, useState } from 'react'
import { NOT_SAVED, type Told } from './announce'
import { actionFailed } from './app-failure-report'
import { CARD_MENU, importedFrom } from './card-menu-words'
import { NEW_LIST } from './new-list-words'
import type { finderClient, Profile } from './client'
import { isOnline } from './connection'
import { optimisticWrites } from './optimistic'
import type { Film } from './screens'
import { showStateNotice, type ShowState } from './show-state'
import type { SeenMark } from './title-card'
import { UNDO_MS, type TitleActionDone } from './title-page'

/** The row of the titles on her list, whose cards a page saved before
 * #2841 left without it. */
const LIST_ROW = 'da-sua-lista'

type Client = Pick<
  ReturnType<typeof finderClient>,
  | 'rateTitle'
  | 'seenTitle'
  | 'unseeTitle'
  | 'titleAction'
  | 'showState'
  | 'createList'
>

/** The app's shelves, whose Continuar assistindo follows a Pausado or a
 * Larguei (#4230). */
export type StatedShelves = {
  /** What to show now: what she said, or what is so once it was not saved. */
  say: (person: string, film: string, state: ShowState | null) => void
  /** The server has it. */
  saved: (person: string, state: ShowState | null) => void
}

/** Her Já vi as a card says it: `null` is Não vi. */
type Said = {
  seen: SeenMark | null
  /** Until when the site can bring back what a Não vi took (`before`). */
  undoUntil?: number
  before?: SeenMark
}

/** What she marked, and what the card said before
 * it (`over`, `from`): a card that comes back saying something else is newer
 * than the mark. */
type Mark = Partial<Said> & {
  over?: readonly (SeenMark | null)[]
  listed?: boolean
  from?: string | null
  /** Pausado, Larguei or neither, over what the cards said of it. */
  state?: ShowState | null
  stateOver?: readonly (ShowState | null)[]
}

export type CardMarks = {
  /** The card with the Já vi she has just given. */
  film: <F extends Film>(film: F) => F
  /** On her list, as far as the app knows. */
  listed: (film: Film, row: string) => boolean
  /** Puts it on her list, or takes it off; answers with what the site says. */
  list: (film: Film, on: boolean) => Promise<string>
  /** Puts it in a new Lista of hers (#2986); none for a child, who has no
   * Conta to keep it. Answers with what it did. */
  newList?: (film: Film, title: string) => Promise<string>
  /** A Nota, Já vi without one, or Não vi (null). The card says it at once,
   * and goes back if it is not saved (#3789). */
  see: (film: Film, said: SeenMark | null) => Promise<Told>
  /** Pausado, Larguei or neither, as far as the app knows (#4230). */
  aside: (film: Stated) => ShowState | null
  /** Says it, or takes it off with null: at once, on every card and in
   * Continuar assistindo, and back if it is not saved. `now`: how it is, for
   * a press that comes later, as Desfazer's. */
  putAside: (
    film: Stated,
    state: ShowState | null,
    now?: ShowState | null,
  ) => Promise<Told>
  /** What a page of the série has just said of it: she may have watched
   * another episode since. */
  learned: (film: string, state: ShowState | null) => void
  /** Brings back what a Não vi took (`before`). */
  restore: (film: Film, before: SeenMark) => Promise<Told>
  /** `restore`, while the site can still do it. */
  undo: (film: Film) => (() => Promise<Told>) | undefined
}

/** A série, as what says it is Pausado or Larguei knows it. */
export type Stated = { id: string; state?: ShowState | null }

/** The titles whose Pausado or Larguei is on its way: a page read before it
 * does not say how it is. */
function onTheWay() {
  const count = new Map<string, number>()
  return {
    has: (key: string) => !!count.get(key),
    add: (key: string, by: 1 | -1) =>
      void count.set(key, (count.get(key) ?? 0) + by),
  }
}

type Writes = ReturnType<typeof optimisticWrites<Said>>

/** Marks a film: the card has it at once, and then what the site says. */
function sayer(
  write: Writes,
  key: (id: string) => string,
  mark: (id: string, next: (mark?: Mark) => Mark) => void,
) {
  /** Has the card say `wanted` at once, then what her page says after it. */
  async function say(
    film: Film,
    now: Said,
    wanted: SeenMark | null,
    ask: () => Promise<TitleActionDone>,
  ): Promise<Told> {
    // A second mark still covers what the server's card said before the
    // first, and the first itself.
    mark(film.id, (kept) => ({
      over: [...(kept?.over ?? []), film.seen ?? null],
    }))
    const before = wanted === null ? (now.seen ?? undefined) : undefined
    const undoing = (ms?: number) =>
      ms && before !== undefined
        ? { undoUntil: Date.now() + ms, before }
        : undefined
    const next = { seen: wanted, ...undoing(UNDO_MS) }
    let answer: { notice: string; seen: SeenMark | null } | undefined
    const { saved, passed, sure } = await write(
      key(film.id),
      now,
      next,
      async () => {
        const { page, notice, undoMs } = await ask()
        const { you } = page
        if (!you) return next
        const seen = you.rating ?? (you.watched ? 'seen' : null)
        answer = { notice, seen }
        return { seen, ...undoing(undoMs) }
      },
    )
    if (passed) return { notice: '' }
    if (!saved)
      return { notice: NOT_SAVED, retry: () => say(film, sure, wanted, ask) }
    return {
      notice: answer?.notice ?? '',
      refused: !!answer && answer.seen !== wanted,
    }
  }
  return say
}

/** Says a série is Pausado, Larguei or neither: the cards and Continuar
 * assistindo have it at once, and then what the site says. */
function stater({
  client,
  person,
  key,
  mark,
  write,
  sending,
  shelves,
}: {
  client: Pick<Client, 'showState'>
  person: string
  key: (id: string) => string
  mark: (id: string, next: (mark?: Mark) => Mark) => void
  write: ReturnType<typeof optimisticWrites<ShowState | null>>
  sending: ReturnType<typeof onTheWay>
  shelves?: StatedShelves
}) {
  const send = (film: string, state: ShowState | null) =>
    client.showState(person, film, state).then(
      ({ page }) => page.you?.showState ?? null,
      (error: unknown) => {
        // With no connection there is nothing wrong to report.
        if (isOnline()) actionFailed('show_state', error, [person])
        throw error
      },
    )
  async function put(
    film: Stated,
    state: ShowState | null,
    now: ShowState | null,
  ): Promise<Told> {
    const at = key(film.id)
    mark(film.id, (kept) => ({
      stateOver: [...(kept?.stateOver ?? []), film.state ?? null],
    }))
    shelves?.say(person, film.id, state)
    sending.add(at, 1)
    const { saved, passed, sure } = await write(at, now, state, () =>
      send(film.id, state),
    )
    sending.add(at, -1)
    if (passed) return { notice: '' }
    shelves?.say(person, film.id, sure)
    if (!saved)
      return { notice: NOT_SAVED, retry: () => put(film, state, sure) }
    shelves?.saved(person, sure)
    return { notice: showStateNotice(sure) }
  }
  return put
}

/** None without a profile, or with one still locked by its PIN. */
export function useCardMarks(
  client: Client,
  profile?: Profile,
  shelves?: StatedShelves,
): CardMarks | undefined {
  const [all, setAll] = useState<Record<string, Mark>>({})
  const [write] = useState(() =>
    optimisticWrites<Said>((at, { seen, undoUntil, before }) =>
      setAll((marks) => ({
        ...marks,
        [at]: { ...marks[at], seen, undoUntil, before },
      })),
    ),
  )
  const [writeState] = useState(() =>
    optimisticWrites<ShowState | null>((at, state) =>
      setAll((marks) => ({ ...marks, [at]: { ...marks[at], state } })),
    ),
  )
  const [sending] = useState(onTheWay)
  // Desfazer goes when the site lets the removal go.
  useEffect(() => {
    const held = Object.entries(all).filter(([, mark]) => mark.undoUntil)
    if (!held.length) return
    const [key, mark] = held[0]!
    const timer = setTimeout(
      () =>
        setAll((marks) => ({
          ...marks,
          [key]: { ...marks[key], undoUntil: undefined },
        })),
      Math.max(0, mark.undoUntil! - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [all])
  return useMemo(() => {
    if (!profile || profile.locked) return undefined
    const { person } = profile
    const key = (id: string) => person + '/' + id
    const mark = (id: string, next: (mark?: Mark) => Mark) => {
      const at = key(id)
      setAll((marks) => ({
        ...marks,
        [at]: { ...marks[at], ...next(marks[at]) },
      }))
    }
    const say = sayer(write, key, mark)
    const restore = (film: Film, before: SeenMark) =>
      say(film, { seen: null }, before, () =>
        client.unseeTitle(person, film.id, true),
      )
    const aside = (film: Stated) => {
      const said = film.state ?? null
      const kept = all[key(film.id)]
      return kept?.state !== undefined && kept.stateOver?.includes(said)
        ? kept.state
        : said
    }
    const put = stater({
      client,
      person,
      key,
      mark,
      write: writeState,
      sending,
      shelves,
    })
    return {
      aside,
      putAside: (film, state, now = aside(film)) => put(film, state, now),
      learned: (film, state) => {
        const at = key(film)
        if (sending.has(at)) return
        setAll((marks) => {
          const kept = marks[at]
          return kept?.state === undefined || kept.state === state
            ? marks
            : { ...marks, [at]: { ...kept, state } }
        })
      },
      film: (film) => {
        const kept = all[key(film.id)]
        return kept?.seen !== undefined &&
          kept.over?.includes(film.seen ?? null)
          ? { ...film, seen: kept.seen }
          : film
      },
      listed: (film, row) => {
        const kept = all[key(film.id)]
        if (
          kept?.listed !== undefined &&
          (kept.from ?? null) === (film.watchlist ?? null)
        )
          return kept.listed
        return !!film.watchlist || row === LIST_ROW
      },
      list: async (film, on) => {
        // As on the site: an import's list is changed at its service.
        const service = importedFrom(film.watchlist)
        if (!on && service)
          return `${CARD_MENU.onImported(service)}. ${CARD_MENU.removeAt(service)}`
        const { page, notice } = await client.titleAction(person, film.id, {
          kind: on ? 'want' : 'unwant',
        })
        // The page offers Quero ver while the title is on no list of hers.
        const listed = !page.you?.actions.some(({ kind }) => kind === 'want')
        mark(film.id, () => ({ listed, from: film.watchlist }))
        return notice
      },
      ...(!profile.child && {
        newList: async (film: Film, title: string) => {
          await client.createList(person, title, film.id)
          return NEW_LIST.made(title)
        },
      }),
      see: (film, said) =>
        say(film, { seen: film.seen ?? null }, said, () =>
          said === null
            ? client.unseeTitle(person, film.id)
            : said === 'seen'
              ? client.seenTitle(person, film.id)
              : client.rateTitle(person, film.id, said),
        ),
      restore,
      undo: (film) => {
        const { undoUntil, before } = all[key(film.id)] ?? {}
        return undoUntil && before !== undefined
          ? () => restore(film, before)
          : undefined
      },
    }
  }, [all, client, profile, sending, shelves, write, writeState])
}
