import type { SyncRecord, TraktConnection } from '../../src/index.ts'
import { traktPage } from './trakt-paging.ts'

// Trakt's API in memory (#4196), by its documentation: each `/sync/history` adds a play with a number of its own, even the
// same one again; `/sync/history/remove` takes every play of a title, or only the ones in `ids`; a watched title leaves the
// watchlist. Each list comes in pages (`trakt-paging.ts`). `site.fetch` stands in for the network. The titles are made up.

type Kind = 'movies' | 'episodes' | 'shows'

export interface TraktPlay {
  id: number
  kind: 'movies' | 'episodes'
  imdb: string
  at: string
}

interface Item {
  ids: { imdb?: string }
  watched_at?: string
  rating?: number
  hidden_at?: string
}
type Body = Partial<Record<Kind, Item[]>> & { ids?: number[] }

const ONE = { movies: 'movie', episodes: 'episode', shows: 'show' } as const
/** When every title here came out. */
export const RELEASED = '2001-05-04T00:00:00.000Z'

/** When what a test puts on the watchlist got there. */
const LISTED = '2026-01-02T12:00:00.000Z'
const LISTS = [
  'history/movies',
  'history/episodes',
  'ratings/movies',
  'ratings/shows',
  'ratings/episodes',
  'watchlist/movies',
  'watchlist/shows',
  'hidden/dropped',
]

/** Of a film it is its number alone. */
const ratingKey = (kind: Kind, imdb: string) =>
  kind === 'movies' ? imdb : `${kind} ${imdb}`

/** Its answer is lost: before the write got there, after it, or with the
 * write landing only on `land()`. */
type Loss = 'before' | 'after' | 'late'

export class TraktSite {
  plays: TraktPlay[] = []
  readonly ratings = new Map<string, number>()
  readonly watchlist = new Map<string, Kind>()
  /** When each title went to the watchlist, for one not of `LISTED`. */
  readonly listedAt = new Map<string, string>()
  /** The shows she dropped, each with when. */
  readonly dropped = new Map<string, string>()
  /** The show of each Episódio, for its watchlist. */
  readonly showOf = new Map<string, string>()
  readonly sent: { path: string; body: Body }[] = []
  /** What happens to the next `/sync/history`. */
  loses: Loss | null = null
  /** The status it answers each write with, or some, taking nothing. */
  refuses: number | ((path: string, body: Body) => number | null) | null = null
  /** A list that does not answer. */
  readonly silent = new Set<string>()
  /** How it answers a page of a list instead, by its path and page. */
  answers: (
    list: string,
    page: number,
    url: URL,
    items: readonly unknown[],
  ) => Response | undefined = () => undefined
  /** Its lists as they were, which a cache still answers with. */
  private cached: Map<string, unknown[]> | null = null
  watchlistFull = false
  /** Runs before each page of a list is read. */
  beforeRead: ((list: string, page: number) => Promise<void>) | null = null
  /** Runs before the next write is taken. */
  beforeWrite: (() => Promise<void>) | null = null
  private readonly late: Body[] = []
  private lastId = 7000

  watch(kind: TraktPlay['kind'], imdb: string, at: string) {
    const play = { id: ++this.lastId, kind, imdb, at }
    this.plays.unshift(play)
    this.watchlist.delete(this.showOf.get(imdb) ?? imdb)
    return play
  }

  of(imdb: string) {
    return this.plays.filter((play) => play.imdb === imdb)
  }

  posts(path: string) {
    return this.sent.filter((one) => one.path === path)
  }

  /** The writes that were on their way get there. */
  land() {
    for (const body of this.late.splice(0)) this.take('history', body)
  }

  /** From now on a read tells what is there now, whatever is written, until
   * `clears`. */
  caches() {
    this.cached = new Map(LISTS.map((list) => [list, this.list(list)]))
  }

  clears() {
    this.cached = null
  }

  private take(path: string, body: Body) {
    if (path === 'history/remove') {
      const ids = new Set(body.ids)
      const titles = new Set(
        [...(body.movies ?? []), ...(body.episodes ?? [])].map(
          (item) => item.ids.imdb,
        ),
      )
      this.plays = this.plays.filter(
        ({ id, imdb }) => !ids.has(id) && !titles.has(imdb),
      )
      return
    }
    for (const kind of ['movies', 'shows', 'episodes'] as const)
      for (const item of body[kind] ?? []) {
        const imdb = item.ids.imdb!
        const at = item.watched_at
        if (path === 'history' && kind !== 'shows')
          this.watch(kind, imdb, !at || at === 'released' ? RELEASED : at)
        else if (path === 'ratings')
          this.ratings.set(ratingKey(kind, imdb), item.rating!)
        else if (path === 'ratings/remove')
          this.ratings.delete(ratingKey(kind, imdb))
        else if (path === 'watchlist') {
          if (this.watchlist.has(imdb)) continue
          this.watchlist.set(imdb, kind)
          this.listedAt.set(imdb, new Date().toISOString())
        } else if (path === 'watchlist/remove') this.watchlist.delete(imdb)
        else if (path === 'hidden/dropped')
          this.dropped.set(imdb, item.hidden_at ?? new Date().toISOString())
        else if (path === 'hidden/dropped/remove') this.dropped.delete(imdb)
      }
  }

  private list(path: string): unknown[] {
    if (path === 'hidden/dropped')
      return [...this.dropped].map(([imdb, at]) => ({
        hidden_at: at,
        type: 'show',
        show: { ids: { imdb } },
      }))
    const [list, kind] = path.split('/')
    const one = ONE[kind as Kind]
    if (list === 'history')
      return this.plays
        .filter((play) => play.kind === kind)
        .map(({ id, imdb, at }) => ({
          id,
          watched_at: at,
          [one]: { ids: { imdb } },
        }))
    if (list === 'ratings')
      return [...this.ratings].flatMap(([key, rating]) => {
        const [of, imdb] = key.includes(' ') ? key.split(' ') : ['movies', key]
        return of === kind
          ? [
              {
                rating,
                rated_at: '2026-01-02T12:00:00.000Z',
                [one]: { ids: { imdb } },
              },
            ]
          : []
      })
    return [...this.watchlist].flatMap(([imdb, of]) =>
      of === kind
        ? [
            {
              listed_at: this.listedAt.get(imdb) ?? LISTED,
              [one]: { ids: { imdb } },
            },
          ]
        : [],
    )
  }

  readonly fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const { pathname, searchParams } = url
    if (init?.method !== 'POST') {
      const path = pathname.replace(/^\/users\/(me\/)?/, '')
      if (this.silent.has(path)) return new Response(null, { status: 418 })
      const page = Number(searchParams.get('page') ?? 1)
      await this.beforeRead?.(path, page)
      const items = this.cached?.get(path) ?? this.list(path)
      return this.answers(path, page, url, items) ?? traktPage(url, items)
    }
    const path = pathname.replace(/^\/(sync|users)\//, '')
    const body = JSON.parse(init.body as string) as Body
    const before = this.beforeWrite
    this.beforeWrite = null
    await before?.()
    this.sent.push({ path, body })
    const status =
      typeof this.refuses === 'function'
        ? this.refuses(path, body)
        : this.refuses
    if (status)
      return new Response(null, { status, headers: { 'retry-after': '60' } })
    if (path === 'watchlist' && this.watchlistFull)
      return new Response(null, { status: 420 })
    const lost = path === 'history' ? this.loses : null
    if (lost !== null) {
      this.loses = null
      if (lost === 'after') this.take(path, body)
      if (lost === 'late') this.late.push(body)
      throw new TypeError('fetch failed')
    }
    this.take(path, body)
    return Response.json({ not_found: { movies: [], shows: [], episodes: [] } })
  }
}

/** The app's connection to it, whose consent is to send everything: one
 * lease at a time, as the site keeps it. */
export const traktConnectionOf = (people: readonly string[]) => {
  const syncs = new Map<string, SyncRecord>()
  const running = new Map<string, string>()
  let leases = 0
  const connection: TraktConnection = {
    clientId: 'trakt-app',
    sendsAll: true,
    accessToken: async (person) =>
      people.includes(person) ? `token-of-${person}` : null,
    connected: async (person) => people.includes(person),
    startSync: async (person) => {
      if (running.has(person) || !people.includes(person)) return null
      const lease = String(++leases)
      running.set(person, lease)
      return lease
    },
    endSync: async (person, lease) => {
      if (running.get(person) === lease) running.delete(person)
    },
    lastSync: async (person, lease) =>
      lease && running.get(person) !== lease
        ? null
        : (syncs.get(person) ?? {
            cursor: null,
            syncedAt: null,
            failure: null,
          }),
    keepSync: async (person, record) => void syncs.set(person, record),
  }
  return { connection, running }
}
