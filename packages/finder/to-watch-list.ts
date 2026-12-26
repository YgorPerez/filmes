// Para ver on the phone and the TV (#3684): the titles as far as she read them, under her filters and order. It stays
// while the app is open, out of the page, which the TV draws anew each time she comes back from a title. One owner at a
// time: another profile, Casa or Conta starts over.
import { OWN_LIST } from './card-menu-words.ts'
import type { CardMarks } from './card-marks.ts'
import { afterSheet } from './to-watch-words.ts'
import type { ToWatchCard, ToWatchFields, ToWatchView } from './to-watch.ts'

export type ReadToWatch = (
  fields: ToWatchFields,
  cursor?: string,
) => Promise<ToWatchView>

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
   * Continuar assistindo. The next answer of the server settles them. */
  touched: Readonly<Record<string, { removed: boolean }>>
}

const NOBODY: ToWatchState = { fields: {}, touched: {} }

/** `a` with the page after it. A title that moved meanwhile stays where she
 * saw it first. */
function joined(a: ToWatchView, b: ToWatchView): ToWatchView {
  const seen = new Set(a.films.map(({ id }) => id))
  return { ...b, films: [...a.films, ...b.films.filter((f) => !seen.has(f.id))] }
}

export function toWatchList() {
  let state = NOBODY
  let read: ReadToWatch | undefined
  /** The card she was on, and its place among the ones shown. */
  let at: { id: string; index: number } | undefined
  // An answer of an earlier turn is of other filters, of another profile, or
  // of before what she has just done.
  let turn = 0
  const listeners = new Set<() => void>()
  const set = (next: ToWatchState) => {
    state = next
    for (const listener of listeners) listener()
  }

  /** The first pages again, as many titles as she had. What is on the page
   * stays until they come, and stays when they do not. */
  async function renew() {
    const mine = ++turn
    const ask = read
    if (!ask) return
    const { fields, touched, view } = state
    const count = view?.films.length ?? 0
    try {
      let next = await ask(fields)
      while (mine === turn && next.next && next.films.length < count)
        next = joined(next, await ask(fields, next.next))
      if (mine !== turn) return
      const same = JSON.stringify(next) === JSON.stringify(state.view)
      set({
        owner: state.owner,
        fields,
        view: same ? state.view : next,
        // What she did in a sheet since is newer than this answer.
        touched: Object.fromEntries(
          Object.entries(state.touched).filter(
            ([id, now]) => touched[id] !== now,
          ),
        ),
      })
    } catch {
      // The page says that it did not open, or, with titles on it, the shell
      // says that there is no connection.
      if (mine !== turn) return
      const { more: _, ...rest } = state
      set(view ? rest : { ...rest, failed: true })
    }
  }

  /** Other titles: nothing of the ones before stays. */
  function start(owner: string | undefined, fields: ToWatchFields) {
    at = undefined
    set({ owner, fields, touched: {} })
    return renew()
  }

  return {
    listen(this: void, listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    now: (): ToWatchState => state,
    /** The page of `owner` opens, or she is back on it. */
    open(owner: string, reads: ReadToWatch) {
      read = reads
      return state.owner === owner && state.view
        ? renew()
        : start(owner, state.owner === owner ? state.fields : {})
    },
    renew,
    choose: (fields: ToWatchFields) => start(state.owner, fields),
    /** Again from its skeleton. */
    again: () => start(state.owner, state.fields),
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
      } catch {
        // The foot says so, with the way to ask again.
        if (mine === turn) set({ ...state, more: 'failed' })
      }
    },
    /** She opened the sheet of `id`. */
    touch(id: string) {
      if (!state.touched[id])
        set({ ...state, touched: { ...state.touched, [id]: { removed: false } } })
    },
    /** `id` is out of Continuar assistindo. */
    removed(id: string) {
      set({ ...state, touched: { ...state.touched, [id]: { removed: true } } })
    },
    /** She is on a card, or, with none, on another piece of the page. */
    place(id?: string, index = 0) {
      at = id === undefined ? undefined : { id, index }
    },
    at: () => at,
    /** Whoever was in left. */
    forget() {
      turn++
      read = undefined
      at = undefined
      if (state !== NOBODY) set(NOBODY)
    },
  }
}

export type ToWatchList = ReturnType<typeof toWatchList>

/** A card's row, for its sheet: Para ver is no row of Início. */
export const TO_WATCH_ROW = 'para-ver'

type Marks = Pick<CardMarks, 'film' | 'listed'>

/** The cards as she has left them: one that left with what she did in its
 * sheet is out, while the sheet of `open` changes nothing on the page, so that
 * the same button brings it back. `changed` names what the server still has to
 * say. */
export function shownToWatch(
  { fields, touched, view }: Pick<ToWatchState, 'fields' | 'touched' | 'view'>,
  marks?: Marks,
  open?: string,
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

/** The card the remote goes to when the one it was on leaves: the one that
 * took its place, or the last. None while hers is still there. */
export function neighbour(
  films: readonly { id: string }[],
  at: { id: string; index: number } | undefined,
): string | undefined {
  if (!at || films.some(({ id }) => id === at.id)) return undefined
  return films[Math.min(at.index, films.length - 1)]?.id
}
