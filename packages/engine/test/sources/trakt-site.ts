import type { SyncRecord, TraktConnection } from '../../src/index.ts'

// Trakt's API in memory (#4196), by its documentation: each `/sync/history` adds a play with a number of its own, even the
// same one again; `/sync/history/remove` takes every play of a title, or only the ones in `ids`; a watched title leaves the
// watchlist. `site.fetch` stands in for the network. The titles are made up.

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
}
type Body = Partial<Record<Kind, Item[]>> & { ids?: number[] }

const ONE = { movies: 'movie', episodes: 'episode', shows: 'show' } as const
/** When every title here came out. */
export const RELEASED = '2001-05-04T00:00:00.000Z'

/** Its answer is lost: before the write got there, after it, or with the
 * write landing only on `land()`. */
type Loss = 'before' | 'after' | 'late'

export class TraktSite {
  plays: TraktPlay[] = []
  readonly ratings = new Map<string, number>()
  readonly watchlist = new Map<string, Kind>()
  /** The show of each Episódio, for its watchlist. */
  readonly showOf = new Map<string, string>()
  readonly sent: { path: string; body: Body }[] = []
  /** What happens to the next `/sync/history`. */
  loses: Loss | null = null
  /** A list that does not answer. */
  readonly silent = new Set<string>()
  watchlistFull = false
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
        else if (path === 'ratings') this.ratings.set(imdb, item.rating!)
        else if (path === 'ratings/remove') this.ratings.delete(imdb)
        else if (path === 'watchlist') this.watchlist.set(imdb, kind)
        else if (path === 'watchlist/remove') this.watchlist.delete(imdb)
      }
  }

  private list(path: string): unknown[] | null {
    const [, list, kind] = /\/users\/me\/(\w+)\/(\w+)/.exec(path) ?? []
    if (this.silent.has(`${list}/${kind}`)) return null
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
        ? [{ listed_at: '2026-01-02T12:00:00.000Z', [one]: { ids: { imdb } } }]
        : [],
    )
  }

  readonly fetch: typeof globalThis.fetch = async (input, init) => {
    const { pathname, searchParams } = new URL(String(input))
    if (init?.method !== 'POST') {
      const list = this.list(pathname)
      if (list === null) return new Response(null, { status: 418 })
      const page = Number(searchParams.get('page') ?? 1)
      return Response.json(list.slice((page - 1) * 1000, page * 1000))
    }
    const path = pathname.slice('/sync/'.length)
    const body = JSON.parse(String(init.body)) as Body
    const before = this.beforeWrite
    this.beforeWrite = null
    await before?.()
    this.sent.push({ path, body })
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
