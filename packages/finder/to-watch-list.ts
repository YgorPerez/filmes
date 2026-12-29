// Para ver on the phone and the TV (#3684): the titles as far as she read them, under her filters and order. It stays
// while the app is open, out of the page, which the TV draws anew each time she comes back from a title. One owner at a
// time: another profile, Casa or Conta starts over.
import { actionFailed } from './app-failure-report.ts'
import { OWN_LIST } from './card-menu-words.ts'
import type { CardMarks } from './card-marks.ts'
import { isOnline } from './connection.ts'
import { afterSheet } from './to-watch-words.ts'
import type { ToWatchCard, ToWatchFields, ToWatchView } from './to-watch.ts'

export type ReadToWatch = (
  fields: ToWatchFields,
  cursor?: string,
) => Promise<ToWatchView>

type Touched = {
  removed: boolean
  /** The card left with what she did, and the server may not have it yet. */
  left?: true
}

export type ToWatchState = {
  /** Whose titles these are. */
  owner?: string
  fields: ToWatchFields
  /** None while the first page is on its way, or when it did not come. */
  view?: ToWatchView
  failed?: true
  /** The page after the last one: on its way, or it did not come. */
  more?: 'busy' | 'failed'
  /** The cards whose sheet she opened, and whether she took each one out of
   * Continuar assistindo. The next answer of the server settles them; for one
   * that `left`, the first that no longer has the card as it was. */
  touched: Readonly<Record<string, Touched>>
  /** The card whose sheet is open: it stays, whatever she says there. */
  open?: string
  /** Where the remote is about to land: on the card named, or on the first
   * piece of the page. None once it is on a card. */
  landing?: { id?: string }
}

/** A page that opens: the remote goes to its first card. */
export const OPENING: ToWatchState = { fields: {}, touched: {}, landing: {} }

/** `a` with the page after it. A title that moved meanwhile stays where she
 * saw it first. */
function joined(a: ToWatchView, b: ToWatchView): ToWatchView {
  const seen = new Set(a.films.map(({ id }) => id))
  return {
    ...b,
    films: [...a.films, ...b.films.filter((f) => !seen.has(f.id))],
  }
}

/** Whether the server's `next` still has the card as `before`: what she said
 * of it had not arrived. */
const asItWas = (before?: ToWatchCard, next?: ToWatchCard) =>
  !!before &&
  !!next &&
  before.seen === next.seen &&
  before.watchlist === next.watchlist &&
  before.state === next.state &&
  before.started === next.started &&
  before.position === next.position

/** Her page says that a read failed, or keeps what it had; the report says
 * why. With no connection there is nothing to say. */
function readFailed(step: string, error: unknown) {
  if (isOnline()) actionFailed(step, error, [])
}

export function toWatchList() {
  let state = OPENING
  let read: ReadToWatch | undefined
  /** The card she was on, and its place among the ones shown. */
  let at: { id: string; index: number } | undefined
  // An answer of an earlier turn is of other filters, of another profile, or
  // of before what she has just done.
  let turn = 0
  /** An answer came with a sheet open, and could have closed it. */
  let late = false
  const listeners = new Set<() => void>()
  const set = (next: ToWatchState) => {
    state = next
    for (const listener of listeners) listener()
  }

  /** The first pages again, as many titles as she had. What is on the page
   * stays until they come, and stays when they do not. The cards of `left`
   * are out of it by what she did: her Já vi shows before the server has it,
   * so an answer from before it does not bring the card back. */
  async function renew(left: readonly string[] = []) {
    const mine = ++turn
    const ask = read
    if (!ask) return
    if (left.length)
      set({
        ...state,
        touched: Object.fromEntries(
          Object.entries(state.touched).map(([id, said]) => [
            id,
            left.includes(id) ? { ...said, left: true as const } : said,
          ]),
        ),
      })
    const { fields, touched, view } = state
    const count = view?.films.length ?? 0
    try {
      let next = await ask(fields)
      while (mine === turn && next.next && next.films.length < count)
        next = joined(next, await ask(fields, next.next))
      if (mine !== turn) return
      if (state.open !== undefined) return void (late = true)
      const same = JSON.stringify(next) === JSON.stringify(state.view)
      const cardIn = (page: ToWatchView | undefined, id: string) =>
        page?.films.find((film) => film.id === id)
      set({
        owner: state.owner,
        fields,
        landing: state.landing,
        view: same ? state.view : next,
        // What she did in a sheet since is newer than this answer.
        touched: Object.fromEntries(
          Object.entries(state.touched).filter(
            ([id, now]) =>
              touched[id] !== now ||
              (now.left && asItWas(cardIn(state.view, id), cardIn(next, id))),
          ),
        ),
      })
    } catch (error) {
      // The page says that it did not open, or, with titles on it, the shell
      // says that there is no connection.
      if (mine !== turn) return
      readFailed('renew_to_watch', error)
      const { more: _, ...rest } = state
      set(view ? rest : { ...rest, failed: true })
    }
  }

  /** Other titles: nothing of the ones before stays. */
  function start(
    owner: string | undefined,
    fields: ToWatchFields,
    landing?: ToWatchState['landing'],
  ) {
    at = undefined
    set({ owner, fields, touched: {}, landing })
    return renew()
  }

  return {
    listen(this: void, listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    now: (): ToWatchState => state,
    fromHome() {
      turn++
      read = undefined
      at = undefined
      set({ ...OPENING, fields: { situacao: 'comecados' } })
    },
    /** The page of `owner` opens, or she is back on it. */
    open(owner: string, reads: ReadToWatch) {
      read = reads
      return state.owner === owner && state.view
        ? renew()
        : start(
            owner,
            !state.owner || state.owner === owner ? state.fields : {},
            {},
          )
    },
    renew,
    /** Other filters or another order, where the remote stays on what she
     * pressed, unless that leaves the page (`leaves`). */
    choose: (fields: ToWatchFields, leaves = false) =>
      start(state.owner, fields, leaves ? {} : undefined),
    /** Again from its skeleton. */
    again: () => start(state.owner, state.fields, {}),
    /** The page after the last one. One that did not come waits for her press
     * (`pressed`), not for the next step of the remote. */
    async next(pressed = false) {
      const { fields, view, more } = state
      if (!read || !view?.next || more === 'busy') return
      if (more === 'failed' && !pressed) return
      const mine = turn
      set({ ...state, more: 'busy' })
      try {
        const page = await read(fields, view.next)
        if (mine !== turn) return
        const { more: _, ...rest } = state
        set({ ...rest, view: joined(view, page) })
      } catch (error) {
        if (mine !== turn) return
        // The foot says so, with the way to ask again.
        set({ ...state, more: 'failed' })
        readFailed('next_to_watch', error)
      }
    },
    /** The sheet of `id` opened, or, with none, the open one closed. */
    sheet(id?: string) {
      const { open: _, ...rest } = state
      if (id === undefined) {
        set(rest)
        if (late) void renew()
        late = false
        return
      }
      const removed = !!state.touched[id]?.removed
      set({
        ...rest,
        open: id,
        touched: { ...state.touched, [id]: { removed } },
      })
    },
    /** `id` is out of Continuar assistindo. */
    removed(id: string) {
      set({ ...state, touched: { ...state.touched, [id]: { removed: true } } })
    },
    /** She is on a card, or, with none, on another piece of the page. */
    place(id?: string, index = 0) {
      at = id === undefined ? undefined : { id, index }
    },
    /** The cards as they stand now. The remote goes after its own when they
     * changed under it. */
    follow(films: readonly { id: string }[]) {
      const next = relanding(films, at)
      if (!next) return
      at =
        next.id === undefined ? undefined : { id: next.id, index: next.index }
      set({ ...state, landing: { id: next.id } })
    },
    /** It is on a card: a list draws a card anew when she comes back near it,
     * which would take the remote from where she is (#3473). */
    landed(this: void) {
      if (state.landing) set({ ...state, landing: undefined })
    },
    /** She leaves the page, and comes back to the card she was on. */
    leave() {
      const { open: _, ...rest } = state
      set({ ...rest, landing: { id: at?.id } })
    },
    /** Whoever was in left. */
    forget() {
      turn++
      read = undefined
      at = undefined
      if (state !== OPENING) set(OPENING)
    },
  }
}

export type ToWatchList = ReturnType<typeof toWatchList>

/** A card's row, for its sheet: Para ver is no row of Início. */
export const TO_WATCH_ROW = 'para-ver'

type Marks = Pick<CardMarks, 'film' | 'listed' | 'aside'>

/** The cards as she has left them: one that left with what she did in its
 * sheet is out, but not while the sheet is open, so that the same button brings
 * it back. `changed` names what the server still has to say. */
export function shownToWatch(
  { fields, touched, view, open }: ToWatchState,
  marks?: Marks,
) {
  const changed: string[] = []
  const films = (view?.films ?? []).flatMap((card): ToWatchCard[] => {
    const marked = marks?.film(card) ?? card
    const said = touched[card.id]
    if (!said || card.id === open) return [marked]
    const listed = marks ? marks.listed(card, TO_WATCH_ROW) : !!card.watchlist
    const became = afterSheet(
      card,
      {
        seen: marked.seen != null && marked.seen !== card.seen,
        watchlist: listed ? (card.watchlist ?? OWN_LIST) : null,
        removed: said.removed,
        state: marks?.aside(card),
      },
      fields,
    )
    if (became !== 'stays') changed.push(card.id)
    if (became === 'leaves') return []
    if (became === 'stays') return [marked]
    const { started: _, position: __, episode: ___, ...rest } = marked
    return [rest]
  })
  const gone = (view?.films.length ?? 0) - films.length
  return {
    films,
    total: Math.max(0, (view?.total ?? 0) - gone),
    changed: changed.join(' '),
  }
}

/** Where the remote goes when the cards change under it: to its own card in
 * its new place, or, once that one left, to the card that took its place, or
 * the last. No `id` with no card left; nothing at all while hers is where it
 * was. */
export function relanding(
  films: readonly { id: string }[],
  at: { id: string; index: number } | undefined,
): { id?: string; index: number } | undefined {
  if (!at) return undefined
  const own = films.findIndex(({ id }) => id === at.id)
  if (own === at.index) return undefined
  const index = own < 0 ? Math.min(at.index, films.length - 1) : own
  return { id: films[index]?.id, index }
}
