import type { StatsOrder } from './stats-lists.ts'
import type { StatsWhole } from './stats-parts.ts'
import type {
  AppStatsPage,
  StatsFace,
  StatsOpening,
  StatsPeriodAsked,
  StatsPoster,
  StatsReads,
} from './stats-reads.ts'

// What the Estatísticas of the phone and the TV hold while she is there (#3195, spec #3166, D26): the page of the cut
// she chose, its lists a page at a time and what she chose in each part. It outlives the drawing: the TV drops a page
// when she opens a title, and Back finds the same bar and the same posters.

type Status = 'idle' | 'waiting' | 'ready' | 'failed'

export interface ListState<T> {
  readonly items: readonly T[]
  /** Null until it is known. */
  readonly total: number | null
  readonly kinds: readonly string[]
  readonly status: Status
  readonly ended: boolean
}

/** A list as a screen follows it. */
export interface PagedList<T> {
  readonly get: () => ListState<T>
  readonly subscribe: (changed: () => void) => () => void
  /** Its first page, unless it came with the screen or was read already. */
  readonly start: () => Promise<void>
  readonly more: () => Promise<void>
  /** After a failure, the page that did not come. */
  readonly retry: () => Promise<void>
}

/** A whole list, open over the page. */
export type WholeList =
  | {
      readonly list: 'titles'
      readonly of: string
      readonly caption: string
    }
  | {
      readonly list: 'entries'
      readonly of: string
      readonly order: StatsOrder
      readonly title: string
    }
  /** The whole list of each of several, one at a time. */
  | {
      readonly list: 'each'
      readonly title: string
      readonly all: readonly StatsWhole[]
    }
  /** A list of her progress: what is left of it and what she saw. */
  | { readonly list: 'sides'; readonly entry: StatsFace }

/** What a visit knows of the page it is of: the lists that came with it. */
export interface VisitPage {
  readonly opening: Pick<StatsOpening, 'titles' | 'lists'> &
    Partial<Pick<StatsOpening, 'values'>>
}

export interface VisitState<Page extends VisitPage = VisitPage> {
  readonly asked: StatsPeriodAsked
  readonly status: Status
  /** The page of the cut before stays until the next one comes. */
  readonly page: Page | null
  /** What she chose in each part, by the part's name. */
  readonly picks: Readonly<Record<string, string>>
  /** The whole lists open over the page, each over the one before. */
  readonly levels: readonly (WholeList & { readonly from: string })[]
  /** The piece she left the page or the list by, where the remote stands when she is back. */
  readonly left: string | null
}

interface ListPage<T> {
  readonly total: number
  readonly items: readonly T[]
  readonly kinds: readonly string[]
  readonly late: boolean
}

export function store<T>(first: T) {
  let state = first
  const watchers = new Set<() => void>()
  return {
    get: () => state,
    set: (next: Partial<T>) => {
      state = { ...state, ...next }
      for (const changed of watchers) changed()
    },
    subscribe: (changed: () => void) => {
      watchers.add(changed)
      return () => {
        watchers.delete(changed)
      }
    },
  }
}

const listOf = <T>(page: ListPage<T>, before: readonly T[]): ListState<T> => {
  const items = [...before, ...page.items]
  return {
    items,
    total: page.total,
    kinds: page.kinds,
    status: 'ready',
    ended: page.items.length === 0 || items.length >= page.total,
  }
}

const NOTHING = {
  items: [],
  total: null,
  kinds: [],
  status: 'idle',
  ended: false,
} as const

function pagedList<T>(
  here: ListPage<T> | null,
  read: (offset: number) => Promise<ListPage<T>>,
): PagedList<T> {
  const list = store<ListState<T>>(here ? listOf(here, []) : NOTHING)
  // One that did not wait for its pictures asks for them once.
  let late = here?.late ?? false
  let going: Promise<void> | null = null

  /** One read at a time; the pages before `from` stay. */
  const load = (from: number) => {
    going ??= (async () => {
      list.set({ status: 'waiting' })
      try {
        const page = await read(from)
        list.set(listOf(page, list.get().items.slice(0, from)))
      } catch {
        list.set({ status: 'failed' })
      }
      going = null
    })()
    return going
  }

  /** The pictures alone: what is on the screen stays if they do not come. */
  const refresh = async () => {
    late = false
    const page = await read(0).catch(() => null)
    const { items } = list.get()
    if (page && page.items.length >= items.length) list.set(listOf(page, []))
  }

  const more = async () => {
    const { ended, items } = list.get()
    if (!ended) await load(items.length)
  }
  return {
    get: list.get,
    subscribe: list.subscribe,
    start: async () => {
      if (late) await refresh()
      else if (list.get().status === 'idle') await load(0)
      else await going
    },
    more: async () => {
      if (list.get().status !== 'failed') await more()
    },
    retry: more,
  }
}

const EVER: StatsPeriodAsked = { year: null, kind: 'all' }

/** Where a visit's page and its lists come from. */
type VisitReads<Page> = Pick<StatsReads, 'titles' | 'entries'> & {
  readonly page: (asked: StatsPeriodAsked) => Promise<Page>
}

export function statsVisit<Page extends VisitPage = AppStatsPage>(
  reads: VisitReads<Page>,
  from = EVER,
) {
  const visit = store<VisitState<Page>>({
    asked: from,
    status: 'idle',
    page: null,
    picks: {},
    levels: [],
    left: null,
  })
  let titles = new Map<string, PagedList<StatsPoster>>()
  let entries = new Map<string, PagedList<StatsFace>>()

  const kept = <T>(
    lists: Map<string, PagedList<T>>,
    key: string,
    make: () => PagedList<T>,
  ) => {
    const list = lists.get(key) ?? make()
    lists.set(key, list)
    return list
  }

  return {
    get: visit.get,
    subscribe: visit.subscribe,
    /** Another cut of the page, which starts from its own most telling
     * parts. */
    open: async (asked: StatsPeriodAsked) => {
      visit.set({ asked, status: 'waiting', picks: {}, levels: [], left: null })
      const page = await reads.page(asked).catch(() => null)
      // She chose another one meanwhile.
      if (visit.get().asked !== asked) return
      titles = new Map()
      entries = new Map()
      visit.set(page ? { page, status: 'ready' } : { status: 'failed' })
    },
    pick: (part: string, value: string) => {
      visit.set({ picks: { ...visit.get().picks, [part]: value } })
    },
    /** Opens a whole list by the piece `from`. */
    enter: (list: WholeList, from: string) => {
      const { levels } = visit.get()
      visit.set({ levels: [...levels, { ...list, from }], left: null })
    },
    leave: () => {
      const { levels } = visit.get()
      visit.set({
        levels: levels.slice(0, -1),
        left: levels.at(-1)?.from ?? null,
      })
    },
    /** She opens a title by the piece `name`; null once the remote is back on it. */
    leaveAt: (name: string | null) => {
      if (visit.get().left !== name) visit.set({ left: name })
    },
    /** The titles behind a value, by its key. */
    titles: (of: string) =>
      kept(titles, of, () => {
        const { asked, page } = visit.get()
        const paged = (one: Awaited<ReturnType<StatsReads['titles']>>) => ({
          ...one,
          items: one.titles,
          kinds: [],
        })
        const here = page?.opening.titles[of]
        return pagedList(here ? paged(here) : null, async (offset) =>
          paged(await reads.titles(asked, of, offset)),
        )
      }),
    entries: (of: string, order: StatsOrder) =>
      kept(entries, `${order} ${of}`, () => {
        const { asked, page } = visit.get()
        const here = order === 'watched' ? page?.opening.lists[of] : undefined
        return pagedList<StatsFace>(
          here ? { ...here, items: here.entries } : null,
          async (offset) => {
            const one = await reads.entries(asked, of, order, offset)
            return { ...one, items: one.entries }
          },
        )
      }),
  }
}

export type StatsVisit<Page extends VisitPage = VisitPage> = ReturnType<
  typeof statsVisit<Page>
>
