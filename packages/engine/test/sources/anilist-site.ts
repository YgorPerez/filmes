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
  /** Null: it does not say. */
  isAdult?: boolean | null
  /** Its entry comes with no title at all. */
  unknown?: boolean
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
  /** By her own categories: 0 for one she gave none. */
  advancedScores: Record<string, number>
  private: boolean
  hiddenFromStatusLists: boolean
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

const isNoDay = ([name, value]: readonly [string, unknown]) =>
  name.endsWith('edAt') &&
  Object.values(value as object).every((part) => part === null)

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
  /** The titles a setting of her account keeps out of her lists. */
  readonly hides = new Set<number>()
  /** The titles whose mutation it refuses. */
  readonly refuses = new Set<number>()
  /** The titles no question can name without an error. */
  readonly breaks = new Set<number>()
  /** What it does with a write that empties a date: empties it; refuses that
   * entry, by its rules or with another error of its own, or the whole request;
   * or takes the rest and leaves the day. */
  emptyDays:
    | 'emptied'
    | 'refused'
    | 'bad'
    | 'ignored'
    | { readonly status: number; readonly whole?: true } = 'emptied'
  private lastId = 70_000
  private clock = Date.parse('2026-11-01T10:00:00Z') / 1000

  /** Told of each question right before it is answered. */
  beforeAnswer: ((what: string) => void) | null = null
  /** Told of each mutation that is done: the entry before and after it. */
  wrote: ((id: number, before?: AniEntry, after?: AniEntry) => void) | null =
    null
  /** The titles of the mutations that never got there. */
  readonly missed = new Set<number>()
  /** The scores of those, each as `id score`. */
  readonly missedScores = new Set<string>()
  private readonly failing: { answer: Response; lands: boolean }[] = []

  /** The next mutation gets this answer: it is not done, or it is and she is
   * not told. */
  failsWrite(answer: Response, lands = false) {
    this.failing.push({ answer, lands })
  }

  /** Those no mutation came for are forgotten. */
  failsNoMore() {
    this.failing.length = 0
  }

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
      advancedScores: { Story: 0 },
      private: false,
      hiddenFromStatusLists: false,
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
      isAdult: media.isAdult === undefined ? false : media.isAdult,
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
    const all = [...this.entries.values()]
      .filter(
        ({ mediaId }) => !this.hides.has(mediaId) && this.media.has(mediaId),
      )
      .toSorted((a, b) => a.id - b.id)
    const size = this.perChunk ?? perChunk
    const page = all.slice((chunk - 1) * size, chunk * size)
    const row = (entry: AniEntry) => ({
      ...this.row(entry),
      media: this.media.get(entry.mediaId)?.unknown
        ? null
        : this.mediaOf(entry.mediaId),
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

  /** A score as it is kept. */
  kept(raw: number) {
    return this.snaps && raw > 0 ? (BANDS[this.scoreFormat]?.(raw) ?? raw) : raw
  }

  private save(args: Record<string, unknown>) {
    const { mediaId, scoreRaw, ...all } = args
    const change = Object.fromEntries(
      Object.entries(all).filter(
        (one) => this.emptyDays !== 'ignored' || !isNoDay(one),
      ),
    )
    const before = this.of(Number(mediaId))
    this.put(Number(mediaId), {
      ...change,
      ...(typeof scoreRaw === 'number' && {
        score: this.kept(scoreRaw),
      }),
    })
    const after = this.of(Number(mediaId))!
    this.wrote?.(after.mediaId, before, after)
    return this.row(after)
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
              this.media.has(id) && !this.media.get(id)!.unknown
                ? [this.mediaOf(id)]
                : [],
            ),
        }
      case 'SaveMediaListEntry':
        return this.save(args)
      case 'DeleteMediaListEntry': {
        const before = this.entries.get(Number(args.id))
        const deleted = this.entries.delete(Number(args.id))
        if (before) this.wrote?.(before.mediaId, before)
        return { deleted }
      }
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
    this.beforeAnswer?.(this.asked.at(-1)!)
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
    const failure = query.startsWith('mutation') && this.failing.shift()
    if (failure && !failure.lands) {
      for (const { args } of fields)
        if (typeof args.mediaId === 'number') {
          this.missed.add(args.mediaId)
          if (typeof args.scoreRaw === 'number')
            this.missedScores.add(`${args.mediaId} ${this.kept(args.scoreRaw)}`)
        }
      return failure.answer
    }
    const empties = ({ args }: Field) => Object.entries(args).some(isNoDay)
    if (this.emptyDays === 'bad' && fields.some(empties))
      return aniError(400, 'invalid value')
    const { emptyDays } = this
    if (
      typeof emptyDays === 'object' &&
      emptyDays.whole &&
      fields.some(empties)
    )
      return aniError(emptyDays.status, 'no', { path: ['m0'] })
    if (
      fields.some(({ fields: inner }) =>
        inner.some(({ args }) =>
          [args.id_in].flat().some((id) => this.breaks.has(Number(id))),
        ),
      )
    )
      return aniError(400, 'no')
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
          if (
            name.startsWith('Save') &&
            (this.refuses.has(Number(args.mediaId)) ||
              (this.emptyDays === 'refused' && empties(one)))
          )
            return fail(400, 'validation', { validation: { mediaId: ['no'] } })
          if (typeof emptyDays === 'object' && empties(one))
            return fail(emptyDays.status, 'no')
        }
        return [alias, pick(this.run(one), one.fields)]
      }),
    )
    if (failure) return failure.answer
    return Response.json({ data, ...(errors.length > 0 && { errors }) })
  }
}
