import { vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type ServiceConnection,
  type SyncRecord,
} from '../../src/index.ts'

// Simkl's API in memory (#4197), by its official documentation of 2026-12-27 (api.simkl.org: guides/sync, openapi.json,
// conventions/errors): the shapes of its answers, what each parameter adds, which stamp moves with what, and that a removal and
// a changed rating are in no list of changes. The titles are made up. `site.fetch` stands in for the network.

type Kind = 'shows' | 'movies' | 'anime'
type Status = 'watching' | 'plantowatch' | 'hold' | 'completed' | 'dropped'

export interface SimklItem {
  kind: Kind
  simkl: number
  /** Besides `simkl`: strings, as it answers them. */
  ids?: Record<string, string>
  title: string
  year?: number
  status: Status
  rating?: number | null
  ratedAt?: string
  addedAt?: string
  watchedAt?: string | null
  /** `[season, number, watched_at]`. */
  watched_episodes_count?: number
  episodes?: [number, number, string][]
  anime_type?: string
}

const SHOW = { shows: 'show', movies: 'movie', anime: 'show' } as const
const ACTIVITY = {
  shows: 'tv_shows',
  movies: 'movies',
  anime: 'anime',
} as const
const BUCKETS: Status[] = [
  'watching',
  'plantowatch',
  'hold',
  'completed',
  'dropped',
]

export const refusal = (
  status: number,
  word: string,
  headers: Record<string, string> = {},
) => Response.json({ error: word, code: status }, { status, headers })

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let installed: typeof fetch | undefined
const network: typeof fetch = (address, init) => installed!(address, init)

export class SimklSite {
  /** The path and query of each request, without the app's own parameters. */
  readonly asked: string[] = []
  /** What the Finder wrote there. It takes it all, and lists none of it. */
  readonly sent: { readonly path: string; readonly body: unknown }[] = []
  /** Answers given before the real one, in order. */
  readonly answers: Response[] = []
  token = 'simkl_at_1'
  /** The lists whose answer with every Episódio is too long. */
  readonly tooLong = new Set<string>()
  private readonly items = new Map<
    number,
    SimklItem & { changed: string; ratingChanged: string }
  >()
  private readonly stamps: Record<string, Record<string, string>> = {
    tv_shows: {},
    movies: {},
    anime: {},
  }
  private clock = Date.parse('2026-11-01T10:00:00Z')

  private tick(kind: Kind, bucket: string) {
    this.clock += 60_000
    const now = new Date(this.clock).toISOString().replace('.000Z', 'Z')
    this.stamps[ACTIVITY[kind]]![bucket] = now
    return now
  }

  /** She adds a title, or changes its list and what she watched of it. */
  put(...items: SimklItem[]) {
    for (const item of items) {
      const now = this.tick(item.kind, item.status)
      this.items.set(item.simkl, {
        ...item,
        changed: now,
        ratingChanged: now,
      })
    }
    return this
  }

  /** She rates a title already there, or takes the rating out. */
  rate(simkl: number, rating: number | null) {
    const item = this.items.get(simkl)!
    item.rating = rating
    item.ratingChanged = this.tick(item.kind, 'rated_at')
    item.ratedAt = item.ratingChanged
  }

  remove(simkl: number) {
    this.tick(this.items.get(simkl)!.kind, 'removed_from_list')
    this.items.delete(simkl)
  }

  activities() {
    const all = Object.values(this.stamps)
      .flatMap((block) => Object.values(block))
      .toSorted()
      .at(-1)
    const block = (kind: string) => {
      const stamps = this.stamps[kind]!
      const lists =
        kind === 'movies' ? ['plantowatch', 'completed', 'dropped'] : BUCKETS
      const names = [...lists, 'rated_at', 'playback', 'removed_from_list']
      return Object.fromEntries(
        names.map((name) => [name, stamps[name] ?? null]),
      )
    }
    return {
      all: all ?? null,
      settings: { all: null },
      tv_shows: block('tv_shows'),
      movies: block('movies'),
      anime: block('anime'),
    }
  }

  private row(item: SimklItem, query: URLSearchParams) {
    const slug = item.title.toLowerCase().replaceAll(' ', '-')
    const ids = { simkl: item.simkl, slug }
    if (query.get('extended') === 'simkl_ids_only')
      return { [SHOW[item.kind]]: { ids } }
    const every = query.has('include_all_episodes')
    const listed = every || !['completed', 'dropped'].includes(item.status)
    const episodes =
      query.get('extended') === 'full' && listed ? (item.episodes ?? []) : []
    const seasons = [...Map.groupBy(episodes, ([season]) => season)].map(
      ([number, own]) => ({
        number,
        episodes: own.map(([, episode, at]) => ({
          number: episode,
          ...(query.get('episode_watched_at') === 'yes' && { watched_at: at }),
        })),
      }),
    )
    return {
      added_to_watchlist_at: item.addedAt ?? null,
      last_watched_at: item.watchedAt ?? null,
      user_rated_at: item.rating ? (item.ratedAt ?? null) : null,
      user_rating: item.rating ?? null,
      status: item.status,
      watched_episodes_count:
        item.watched_episodes_count ?? item.episodes?.length,
      ...(item.anime_type && { anime_type: item.anime_type }),
      [SHOW[item.kind]]: {
        title: item.title,
        year: item.year ?? 2020,
        ids: { ...ids, ...item.ids },
      },
      ...(seasons.length > 0 && { seasons }),
    }
  }

  private lists(
    query: URLSearchParams,
    since: 'changed' | 'ratingChanged',
    kind?: string,
    status?: string,
  ) {
    const from = query.get('date_from')
    const found = [...this.items.values()].filter(
      (item) =>
        (kind === undefined || item.kind === kind) &&
        (status === undefined || item.status === status) &&
        // Strictly after, as it says.
        (from === null || item[since] > from),
    )
    // Deltas omit empty lists.
    const rows = Object.fromEntries(
      [...Map.groupBy(found, (item) => item.kind)].map(([of, items]) => [
        of,
        items.map((item) => this.row(item, query)),
      ]),
    )
    if (query.get('extended') !== 'simkl_ids_only') return rows
    return kind
      ? { [kind]: [], ...rows }
      : { movies: [], shows: [], anime: [], ...rows }
  }

  readonly fetch = async (
    address: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(address instanceof Request ? address.url : address)
    const { origin, pathname, searchParams: query } = url
    if (origin !== 'https://api.simkl.com')
      throw new Error(`no network in a test: ${origin}`)
    const app = {
      client_id: 'app',
      'app-name': 'finder',
      'app-version': '1.0',
    }
    for (const [name, value] of Object.entries(app)) {
      if (query.get(name) !== value) return refusal(412, 'client_id_failed')
      query.delete(name)
    }
    if (init?.method !== 'POST')
      this.asked.push(
        `${pathname}${query.size > 0 ? `?${decodeURIComponent(query.toString())}` : ''}`,
      )
    const next = this.answers.shift()
    if (next) return next
    const { authorization } = Object.fromEntries(new Headers(init?.headers))
    if (authorization !== `Bearer ${this.token}`)
      return refusal(401, 'invalid_token')
    if (init?.method === 'POST') {
      const body: unknown = await new Request(url, init).json()
      this.sent.push({ path: pathname, body })
      const missing = { movies: [], shows: [], episodes: [] }
      return Response.json({ added: {}, not_found: missing }, { status: 201 })
    }
    if (pathname === '/sync/activities') return Response.json(this.activities())
    const [, , list, kind, status] = pathname.split('/')
    if (
      query.get('include_all_episodes') === 'yes' &&
      this.tooLong.has(status ?? kind ?? 'all')
    )
      return refusal(400, 'max_items')
    if (list === 'all-items')
      return Response.json(this.lists(query, 'changed', kind, status))
    if (list === 'ratings')
      return Response.json(this.lists(query, 'ratingChanged', kind))
    return refusal(404, 'id_err')
  }

  /** Nothing in the test reaches another address. */
  install() {
    installed = this.fetch
    vi.stubGlobal('fetch', network)
    return this
  }
}

/** The app's side of a connection: a login of each, renewed as Simkl does. */
export class SimklLogins {
  readonly records = new Map<string, SyncRecord>()
  readonly people: Set<string>
  revoked = false
  renewals = 0
  running: string | null = null
  private serial = 0

  constructor(
    private readonly site: SimklSite,
    ...people: string[]
  ) {
    this.people = new Set(people)
  }

  readonly connection: ServiceConnection = {
    clientId: 'app',
    accessToken: async (person, _signal, refused) => {
      if (this.revoked) {
        this.people.delete(person)
        return ACCESS_REVOKED
      }
      if (!this.people.has(person)) return null
      if (refused === undefined) return 'simkl_at_1'
      this.renewals += 1
      return this.site.token
    },
    connected: async (person) => this.people.has(person),
    lastSync: async (person, lease) =>
      lease && lease !== this.running
        ? null
        : (this.records.get(person) ??
          (lease ? { cursor: null, syncedAt: null, failure: null } : null)),
    keepSync: async (person, record) => {
      if (this.people.has(person)) this.records.set(person, record)
    },
    startSync: async () => {
      if (this.running) return null
      this.running = String(++this.serial)
      return this.running
    },
    stageSync: async (person, lease, record) => {
      if (this.running !== lease || !this.people.has(person)) return null
      return (commit) => {
        if (commit) this.records.set(person, record)
      }
    },
    endSync: async (_person, lease) => {
      if (this.running === lease) this.running = null
    },
  }
}
