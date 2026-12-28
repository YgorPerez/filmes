import { vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type ServiceConnection,
  type SyncRecord,
} from '../../src/index.ts'

// AniList's GraphQL in memory (#4198), by its documentation of 2026-12 (docs.anilist.co: guide/rate-limiting,
// guide/graphql/errors, reference/mutation SaveMediaListEntry and DeleteMediaListEntry): it gives only the fields a question
// names, an omitted argument changes nothing, `errors` may come with HTTP 200, and a list comes in parts. What the
// documentation does not say is a switch here (`snaps`), and both ways have to work. The titles are made up.

type Status =
  | 'CURRENT'
  | 'PLANNING'
  | 'COMPLETED'
  | 'DROPPED'
  | 'PAUSED'
  | 'REPEATING'
type Format =
  | 'POINT_100'
  | 'POINT_10_DECIMAL'
  | 'POINT_10'
  | 'POINT_5'
  | 'POINT_3'

export interface AniMedia {
  id: number
  idMal?: number | null
  isAdult?: boolean
  format?: string
  episodes?: number | null
  title?: string
  year?: number
}

interface AniDay {
  year: number | null
  month: number | null
  day: number | null
}

export interface AniEntry {
  id: number
  mediaId: number
  status: Status
  /** As it is kept, from 0 to 100. */
  score: number
  progress: number
  repeat: number
  notes: string | null
  customLists: string[]
  startedAt: AniDay
  completedAt: AniDay
  updatedAt: number
  createdAt: number
}

const NO_DAY: AniDay = { year: null, month: null, day: null }
export const aniDay = (day: string): AniDay => {
  const [year, month, date] = day.split('-').map(Number)
  return { year: year!, month: month!, day: date! }
}

const BANDS: Partial<Record<Format, (raw: number) => number>> = {
  POINT_10: (raw) => Math.round(raw / 10) * 10,
  POINT_5: (raw) => Math.min(4, Math.floor(raw / 20)) * 20 + 10,
  POINT_3: (raw) => (raw <= 47 ? 35 : raw < 73 ? 60 : 85),
}

// A question, as far as the Finder asks one

interface Field {
  readonly alias: string
  readonly name: string
  readonly args: Readonly<Record<string, unknown>>
  readonly fields: readonly Field[]
}

/** The selection of a question, with its variables in place. */
function parse(query: string, variables: Record<string, unknown>) {
  const tokens = query.match(/[$\w]+|[{}():[\]!,]/g)!
  let at = 0
  const next = () => tokens[at++]!
  const value = (): unknown => {
    const token = next()
    if (token.startsWith('$')) {
      const name = token.slice(1)
      if (!(name in variables)) throw new Error(`no variable ${name}`)
      return variables[name]
    }
    return token === 'true' || token === 'false'
      ? token === 'true'
      : /^\d+$/.test(token)
        ? Number(token)
        : token
  }
  const selection = (): Field[] => {
    const fields: Field[] = []
    while (tokens[at] !== '}') {
      let name = next()
      let alias = name
      if (tokens[at] === ':') {
        at++
        name = next()
      }
      const args: Record<string, unknown> = {}
      if (tokens[at] === '(') {
        at++
        while (tokens[at] !== ')') {
          const arg = next()
          if (arg === ',') continue
          at++
          args[arg] = value()
        }
        at++
      }
      let inner: Field[] = []
      if (tokens[at] === '{') {
        at++
        inner = selection()
        at++
      }
      fields.push({ alias, name, args, fields: inner })
    }
    return fields
  }
  while (tokens[at] !== '{') at++
  at++
  return selection()
}

/** Only what was asked for: a field nobody asks for is not missed in a test. */
const pick = (value: unknown, fields: readonly Field[]): unknown => {
  if (value === null || fields.length === 0) return value
  if (Array.isArray(value)) return value.map((one) => pick(one, fields))
  return Object.fromEntries(
    fields.map(({ alias, name, args, fields: inner }) => {
      const own = (value as Record<string, unknown>)[name]
      if (own === undefined) throw new Error(`AniList has no field ${name}`)
      return [alias, pick(typeof own === 'function' ? own(args) : own, inner)]
    }),
  )
}

export const aniError = (
  status: number,
  message: string,
  more: object = {},
  headers: Record<string, string> = {},
) =>
  Response.json(
    { data: null, errors: [{ message, status, ...more }] },
    { status, headers },
  )

/** The engine keeps the first `fetch` it finds, so it is one for the file. */
let installed: typeof fetch | undefined
const network: typeof fetch = (address, init) => installed!(address, init)

export class AniListSite {
  /** What each request asked for: `Viewer`, `MediaListCollection`, `Page`,
   * or the mutations of one. */
  readonly asked: string[] = []
  /** The arguments of each mutation, in order. */
  readonly sent: Record<string, unknown>[] = []
  /** When each request came. */
  readonly times: number[] = []
  /** Answers given before the real one, in order; a function may do something
   * first, and null lets the real one go. */
  readonly answers: (Response | (() => Response | null))[] = []
  token = 'anilist_at_1'
  viewer = 4198
  scoreFormat: Format = 'POINT_10'
  /** Whether it keeps a score only at a step of her scale. */
  snaps = false
  /** The most requests in a minute; the next one waits one. */
  limit: number | null = null
  perChunk: number | null = null
  readonly media = new Map<number, AniMedia>()
  readonly entries = new Map<number, AniEntry>()
  /** The titles whose mutation it refuses. */
  readonly refuses = new Set<number>()
  private lastId = 70_000
  private clock = Date.parse('2026-11-01T10:00:00Z') / 1000

  /** What it dates from here on is no older than this. */
  runUntil(time: number) {
    this.clock = Math.max(this.clock, Math.floor(time / 1000))
  }

  private tick() {
    this.clock += 60
    return this.clock
  }

  knows(...media: AniMedia[]) {
    for (const one of media) this.media.set(one.id, one)
    return this
  }

  /** She adds a title or edits its entry there. */
  put(mediaId: number, change: Partial<Omit<AniEntry, 'id' | 'mediaId'>>) {
    if (!this.media.has(mediaId)) this.knows({ id: mediaId })
    const now = this.tick()
    const entry = this.of(mediaId) ?? {
      id: ++this.lastId,
      mediaId,
      status: 'CURRENT',
      score: 0,
      progress: 0,
      repeat: 0,
      notes: null,
      customLists: [],
      startedAt: NO_DAY,
      completedAt: NO_DAY,
      updatedAt: now,
      createdAt: now,
    }
    this.entries.set(entry.id, { ...entry, ...change, updatedAt: now })
    return this
  }

  of(mediaId: number) {
    return [...this.entries.values()].find((one) => one.mediaId === mediaId)
  }

  remove(mediaId: number) {
    this.entries.delete(this.of(mediaId)!.id)
  }

  private mediaOf(id: number) {
    const media = this.media.get(id)!
    const entry = this.of(id)
    return {
      id,
      idMal: media.idMal ?? null,
      isAdult: media.isAdult ?? false,
      format: media.format ?? 'TV',
      episodes: media.episodes === undefined ? 12 : media.episodes,
      startDate: { year: media.year ?? 2020 },
      title: { romaji: media.title ?? `Anime ${id}`, english: null },
      mediaListEntry: entry ? this.row(entry) : null,
    }
  }

  private row(entry: AniEntry): Record<string, unknown> {
    return {
      ...entry,
      score: ({ format }: { format?: string }) => {
        if (format !== 'POINT_100') throw new Error('a score with no scale')
        return entry.score
      },
      customLists: () =>
        entry.customLists.map((name) => ({ name, enabled: true })),
      // Read only from here on.
      get media() {
        return null
      },
    }
  }

  private lists(chunk: number, perChunk: number) {
    const all = [...this.entries.values()].toSorted((a, b) => a.id - b.id)
    const size = this.perChunk ?? perChunk
    const page = all.slice((chunk - 1) * size, chunk * size)
    const row = (entry: AniEntry) => ({
      ...this.row(entry),
      media: this.mediaOf(entry.mediaId),
    })
    const byStatus = [...Map.groupBy(page, ({ status }) => status).values()]
    const own = Map.groupBy(
      page.flatMap((entry) => entry.customLists.map((name) => [name, entry])),
      ([name]) => name,
    )
    return {
      hasNextChunk: chunk * size < all.length,
      user: { mediaListOptions: { scoreFormat: this.scoreFormat } },
      lists: [
        ...byStatus.map((entries) => ({ entries: entries.map(row) })),
        ...[...own.values()].map((pairs) => ({
          entries: pairs.map(([, entry]) => row(entry as AniEntry)),
        })),
      ],
    }
  }

  private save(args: Record<string, unknown>) {
    const { mediaId, scoreRaw, ...change } = args
    this.put(Number(mediaId), {
      ...change,
      ...(typeof scoreRaw === 'number' && {
        score:
          this.snaps && scoreRaw > 0
            ? (BANDS[this.scoreFormat]?.(scoreRaw) ?? scoreRaw)
            : scoreRaw,
      }),
    })
    return this.row(this.of(Number(mediaId))!)
  }

  private run({ name, args }: Field) {
    switch (name) {
      case 'Viewer':
        return {
          id: this.viewer,
          mediaListOptions: { scoreFormat: this.scoreFormat },
        }
      case 'MediaListCollection':
        if (args.userId !== this.viewer) throw new Error('another account')
        return this.lists(Number(args.chunk), Number(args.perChunk))
      case 'Page':
        return {
          media: ({ id_in }: { id_in: number[] }) =>
            id_in.flatMap((id) =>
              this.media.has(id) ? [this.mediaOf(id)] : [],
            ),
        }
      case 'SaveMediaListEntry':
        return this.save(args)
      case 'DeleteMediaListEntry':
        return { deleted: this.entries.delete(Number(args.id)) }
      default:
        throw new Error(`no such question: ${name}`)
    }
  }

  readonly fetch = async (
    address: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(address instanceof Request ? address.url : address)
    if (url.href !== 'https://graphql.anilist.co/')
      throw new Error(`no network in a test: ${url.origin}`)
    const { query, variables } = JSON.parse(init?.body as string) as {
      query: string
      variables: Record<string, unknown>
    }
    const fields = parse(query, variables)
    this.asked.push(
      fields.map(({ name }) => name.replace('MediaListEntry', '')).join(' '),
    )
    const now = Date.now()
    this.times.push(now)
    const given = this.answers.shift()
    const answer = typeof given === 'function' ? given() : given
    if (answer) return answer
    const lately = this.times.filter((time) => now - time < 60_000).length
    if (this.limit !== null && lately > this.limit)
      return aniError(
        429,
        'Too Many Requests.',
        {},
        { 'Retry-After': '60', 'X-RateLimit-Remaining': '0' },
      )
    const { authorization } = Object.fromEntries(new Headers(init?.headers))
    if (authorization !== `Bearer ${this.token}`)
      return aniError(400, 'Invalid token')
    const errors: object[] = []
    const data = Object.fromEntries(
      fields.map((one): [string, unknown] => {
        const { alias, name, args } = one
        const fail = (status: number, message: string, more: object = {}) => {
          errors.push({ message, status, path: [alias], ...more })
          return [alias, null] as [string, unknown]
        }
        if (name.endsWith('MediaListEntry')) {
          if (Object.values(args).some((value) => value === null))
            throw new Error('a null would clear what she has')
          this.sent.push(args)
          if (name.startsWith('Delete') && !this.entries.has(Number(args.id)))
            return fail(404, 'Not Found.')
          if (name.startsWith('Save') && this.refuses.has(Number(args.mediaId)))
            return fail(400, 'validation', { validation: { mediaId: ['no'] } })
        }
        return [alias, pick(this.run(one), one.fields)]
      }),
    )
    return Response.json({ data, ...(errors.length > 0 && { errors }) })
  }

  /** Nothing in the test reaches another address. */
  install() {
    installed = this.fetch
    vi.stubGlobal('fetch', network)
    return this
  }
}

/** The app's side of a connection: an access with no renewal, that ends. */
export class AniListLogins {
  readonly records = new Map<string, SyncRecord>()
  readonly people: Set<string>
  /** The accesses AniList said no to. */
  readonly refused: string[] = []
  running: string | null = null
  private serial = 0

  constructor(
    private readonly site: AniListSite,
    ...people: string[]
  ) {
    this.people = new Set(people)
  }

  token = 'anilist_at_1'

  /** She connects again, with a new access. */
  connect(person: string, token = this.site.token) {
    this.people.add(person)
    this.records.delete(person)
    this.token = token
  }

  readonly connection: ServiceConnection = {
    clientId: 'app',
    signed: (account) => `signed ${Number(account) * 7}`,
    accessToken: async (person, _signal, refused) => {
      if (refused !== undefined) {
        this.refused.push(refused)
        this.people.delete(person)
        return ACCESS_REVOKED
      }
      return this.people.has(person) ? this.token : null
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
