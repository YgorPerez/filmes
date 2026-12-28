import { vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type ServiceConnection,
  type SyncRecord,
} from '../../src/index.ts'

// Kitsu's API in memory (#4200), by its server's source as it was on 2026-12-28 (hummingbird-me/kitsu-server:
// `library_entry.rb`, `library_entry_resource.rb`, `media_resource.rb`): what each list and filter answers, one entry for each
// anime, what a save changes by itself, and that a deletion is told nowhere. The titles are made up. `site.fetch` stands in
// for the network.

type Status = 'current' | 'planned' | 'completed' | 'on_hold' | 'dropped'

export interface KitsuAnime {
  id: number
  title: string
  episodes?: number | null
  subtype?: 'TV' | 'movie' | 'OVA'
  ageRating?: 'G' | 'PG' | 'R' | 'R18' | null
  /** By the site's own name: `myanimelist/anime`. */
  mappings?: Record<string, string>
}

export interface KitsuEntry {
  id: number
  anime: number
  status: Status
  progress: number
  ratingTwenty: number | null
  notes: string | null
  private: boolean
  reconsuming: boolean
  reconsumeCount: number
  startedAt: string | null
  finishedAt: string | null
  progressedAt: string | null
  createdAt: string
  updatedAt: string
}

type Attributes = Partial<
  Pick<
    KitsuEntry,
    | 'status'
    | 'progress'
    | 'ratingTwenty'
    | 'startedAt'
    | 'finishedAt'
    | 'progressedAt'
  >
>

interface Written {
  readonly method: string
  readonly path: string
  readonly attributes: Attributes
}

export const refusal = (
  status: number,
  title: string,
  headers: Record<string, string> = {},
) =>
  Response.json(
    { errors: [{ title, status: String(status) }] },
    { status, headers },
  )

interface Row {
  readonly id: string
  readonly type: string
  readonly attributes: object
  readonly relationships: object
}

/** With `fields[type]`, only those attributes and relationships come. */
const only = (query: URLSearchParams | undefined, row: Row): Row => {
  const fields = query?.get(`fields[${row.type}]`)?.split(',')
  if (!fields) return row
  const pick = (of: object) =>
    Object.fromEntries(
      Object.entries(of).filter(([name]) => fields.includes(name)),
    )
  return {
    ...row,
    attributes: pick(row.attributes),
    relationships: pick(row.relationships),
  }
}

const JSON_API = 'application/vnd.api+json'

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let installed: typeof fetch | undefined
const network: typeof fetch = (address, init) => installed!(address, init)

export class KitsuSite {
  /** Each question, by its path and query. */
  readonly asked: string[] = []
  readonly written: Written[] = []
  /** Answers given before the real one, in order. */
  readonly answers: Response[] = []
  /** What happens there right before it answers the next question. */
  readonly before: Array<(asked: string) => void> = []
  token = 'kitsu_at_1'
  account = 4200
  /** Her setting there: adult titles do not come at all. */
  hidesAdult = false
  /** Another writer's answer to the next write. */
  readonly refusesWrites: Response[] = []
  readonly anime = new Map<number, KitsuAnime>()
  private readonly library = new Map<number, KitsuEntry>()
  private lastId = 9000
  private clock = Date.parse('2026-11-01T10:00:00Z')

  /** What it dates from here on is no older than this. */
  runUntil(time: number) {
    this.clock = Math.max(this.clock, time)
  }

  private now() {
    this.clock += 1000
    return new Date(this.clock).toISOString()
  }

  /** Titles of its catalogue. */
  knows(...all: KitsuAnime[]) {
    for (const one of all) this.anime.set(one.id, one)
    return this
  }

  of(anime: number) {
    return [...this.library.values()].find((entry) => entry.anime === anime)
  }

  get entries(): readonly KitsuEntry[] {
    return [...this.library.values()]
  }

  /** She adds an entry, or changes it. */
  put(anime: number, change: Partial<KitsuEntry>) {
    const now = this.now()
    const has = this.of(anime)
    const entry: KitsuEntry = {
      id: has?.id ?? ++this.lastId,
      anime,
      status: 'current',
      progress: 0,
      ratingTwenty: null,
      notes: null,
      private: false,
      reconsuming: false,
      reconsumeCount: 0,
      startedAt: null,
      finishedAt: null,
      progressedAt: now,
      createdAt: now,
      ...has,
      ...(change.progress !== undefined && { progressedAt: now }),
      ...change,
      updatedAt: change.updatedAt ?? now,
    }
    this.library.set(entry.id, entry)
    return this
  }

  remove(anime: number) {
    const has = this.of(anime)
    if (has) this.library.delete(has.id)
  }

  /** She has another account there, with a list of its own. */
  switchTo(account: number) {
    this.account = account
    this.library.clear()
    return this
  }

  /** A save, by the callbacks of `library_entry.rb`; null when it refuses. */
  private save(before: KitsuEntry | null, anime: number, sent: Attributes) {
    const cap = this.anime.get(anime)?.episodes ?? null
    const now = this.now()
    const entry: KitsuEntry = {
      id: before?.id ?? ++this.lastId,
      anime,
      status: 'current',
      progress: 0,
      ratingTwenty: null,
      notes: null,
      private: false,
      reconsuming: false,
      reconsumeCount: 0,
      startedAt: null,
      finishedAt: null,
      progressedAt: null,
      createdAt: now,
      ...before,
      ...sent,
      updatedAt: now,
    }
    const { ratingTwenty } = entry
    if (
      entry.progress < 0 ||
      entry.progress > (cap ?? 50) ||
      (ratingTwenty !== null && (ratingTwenty < 2 || ratingTwenty > 20)) ||
      (!before && sent.status === undefined)
    )
      return null
    // In the order of its `before_save`. A status sent as it already was is no
    // change of status.
    const moved = () => before?.status !== entry.status
    const went = (before?.progress ?? 0) !== entry.progress
    if (!moved() && entry.progress === cap) entry.status = 'completed'
    if (moved() && entry.status === 'completed' && cap !== null)
      entry.progress = cap
    if (moved() || went) entry.progressedAt = now
    if (moved() && ['current', 'completed'].includes(entry.status))
      entry.startedAt ??= now
    if (moved() && entry.status === 'completed') entry.finishedAt ??= now
    if (went && !moved()) entry.status = 'current'
    this.library.set(entry.id, entry)
    return entry
  }

  private row(
    { id, anime, ...attributes }: KitsuEntry,
    query?: URLSearchParams,
  ) {
    return only(query, {
      id: String(id),
      type: 'libraryEntries',
      attributes: {
        ...attributes,
        rating: String(Math.floor((attributes.ratingTwenty ?? 0) / 2) / 2),
      },
      relationships: {
        anime: { data: { type: 'anime', id: String(anime) } },
      },
    })
  }

  private animeRow(id: number, query?: URLSearchParams) {
    const { title, episodes, subtype, ageRating, mappings } =
      this.anime.get(id)!
    return only(query, {
      id: String(id),
      type: 'anime',
      attributes: {
        slug: title.toLowerCase().replaceAll(' ', '-'),
        canonicalTitle: title,
        episodeCount: episodes ?? null,
        subtype: subtype ?? 'TV',
        ageRating: ageRating ?? null,
        nsfw: ageRating === 'R18',
        startDate: '2020-01-05',
      },
      relationships: {
        mappings: {
          data: Object.keys(mappings ?? {}).map((site) => ({
            type: 'mappings',
            id: `${id}-${site}`,
          })),
        },
      },
    })
  }

  private visible() {
    return this.entries.filter(
      ({ anime }) =>
        !this.hidesAdult || this.anime.get(anime)?.ageRating !== 'R18',
    )
  }

  /** `library-entries`, by its filters, sort and pages. */
  private list(query: URLSearchParams) {
    if (query.get('filter[userId]') !== String(this.account))
      return Response.json({ data: [], meta: { count: 0 }, links: {} })
    const wanted = query.get('filter[animeId]')?.split(',')
    const since = query.get('filter[since]')
    const found = this.visible()
      .filter(
        ({ anime, updatedAt }) =>
          (!wanted || wanted.includes(String(anime))) &&
          (since === null || updatedAt >= since),
      )
      .toSorted((a, b) =>
        query.get('sort') === '-updatedAt'
          ? b.updatedAt.localeCompare(a.updatedAt)
          : a.id - b.id,
      )
    const limit = Number(query.get('page[limit]') ?? 10)
    const offset = Number(query.get('page[offset]') ?? 0)
    if (limit > 500) return refusal(400, 'Page size too large')
    const page = found.slice(offset, offset + limit)
    const include = query.get('include') ?? ''
    const anime = [...new Set(page.map((entry) => entry.anime))]
    return Response.json({
      data: page.map((entry) => this.row(entry, query)),
      ...(include.includes('anime') && {
        included: [
          ...anime.map((id) => this.animeRow(id, query)),
          ...(include.includes('mappings')
            ? anime.flatMap((id) =>
                Object.entries(this.anime.get(id)?.mappings ?? {}).map(
                  ([site, externalId]) => ({
                    id: `${id}-${site}`,
                    type: 'mappings',
                    attributes: { externalSite: site, externalId },
                  }),
                ),
              )
            : []),
        ],
      }),
      meta: { count: found.length },
      links: {
        ...(offset + limit < found.length && { next: 'https://kitsu.app/x' }),
      },
    })
  }

  private write(method: string, url: URL, body: unknown) {
    const path = url.pathname.replace('/api/edge', '')
    const {
      attributes = {},
      id,
      relationships,
    } = (
      body as {
        data?: {
          attributes?: Attributes
          id?: string
          relationships?: Record<string, { data: { id: string } }>
        }
      } | null
    )?.data ?? {}
    const refused = this.refusesWrites.shift()
    if (refused) return refused
    this.written.push({
      method,
      path: `${path}${decodeURIComponent(url.search)}`,
      attributes,
    })
    if (path === '/library-entries/_bulk') {
      const ids = url.searchParams.get('filter[id]')
      if (method !== 'DELETE' || !ids || [...url.searchParams].length !== 1)
        throw new Error('it would take more than her entries')
      for (const one of ids.split(',')) this.library.delete(Number(one))
      return new Response(null, { status: 204 })
    }
    if (method === 'POST') {
      const anime = Number(relationships?.anime?.data.id)
      if (
        relationships?.user?.data.id !== String(this.account) ||
        !this.anime.has(anime) ||
        this.of(anime)
      )
        return refusal(422, 'has already been taken')
      const saved = this.save(null, anime, attributes)
      return saved
        ? Response.json({ data: this.row(saved) }, { status: 201 })
        : refusal(422, 'is rather unreasonably high')
    }
    const entry = this.library.get(Number(path.split('/')[2]))
    if (!entry) return refusal(404, 'Record not found')
    if (method === 'DELETE') {
      this.library.delete(entry.id)
      return new Response(null, { status: 204 })
    }
    if (id !== String(entry.id)) return refusal(400, 'Missing key')
    const saved = this.save(entry, entry.anime, attributes)
    return saved
      ? Response.json({ data: this.row(saved) })
      : refusal(422, 'cannot exceed length of media')
  }

  readonly fetch = async (
    address: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(address instanceof Request ? address.url : address)
    if (url.origin !== 'https://kitsu.app')
      throw new Error(`no network in a test: ${url.origin}`)
    const headers = new Headers(init?.headers)
    if (headers.get('accept') !== JSON_API || !headers.get('user-agent'))
      return refusal(406, 'Not acceptable')
    if (headers.get('authorization') !== `Bearer ${this.token}`)
      return refusal(401, 'Invalid token')
    const method = init?.method ?? 'GET'
    const path = url.pathname.replace('/api/edge', '')
    if (method !== 'GET')
      return this.write(
        method,
        url,
        typeof init?.body === 'string' ? JSON.parse(init.body) : null,
      )
    const asked = `${path}${decodeURIComponent(url.search)}`
    this.asked.push(asked)
    this.before.shift()?.(asked)
    const next = this.answers.shift()
    if (next) return next
    if (path === '/users')
      return Response.json({
        data: [{ id: String(this.account), type: 'users', attributes: {} }],
      })
    if (path === '/library-entries') return this.list(url.searchParams)
    if (path === '/anime') {
      const ids = url.searchParams.get('filter[id]')!.split(',').map(Number)
      if (ids.length > 20) return refusal(400, 'Page size too large')
      return Response.json({
        data: ids
          .filter(
            (id) =>
              this.anime.has(id) &&
              !(this.hidesAdult && this.anime.get(id)!.ageRating === 'R18'),
          )
          .map((id) => this.animeRow(id, url.searchParams)),
      })
    }
    return refusal(404, 'Not found')
  }

  /** Nothing in the test reaches another address. */
  install() {
    installed = this.fetch
    vi.stubGlobal('fetch', network)
    return this
  }
}

/** The app's side of a connection: a login of each, whose renewal rotates. */
export class KitsuLogins {
  readonly records = new Map<string, SyncRecord>()
  readonly people: Set<string>
  revoked = false
  renewals = 0
  private running: string | null = null
  private serial = 0
  private token: string

  constructor(
    private readonly site: KitsuSite,
    ...people: string[]
  ) {
    this.people = new Set(people)
    this.token = site.token
  }

  readonly connection: ServiceConnection = {
    clientId: '',
    signed: (account) => `signed ${Number(account) * 7}`,
    accessToken: async (person, _signal, refused) => {
      if (this.revoked) {
        this.people.delete(person)
        return ACCESS_REVOKED
      }
      if (!this.people.has(person)) return null
      if (refused === undefined) return this.token
      this.renewals += 1
      this.token = this.site.token
      return this.token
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
