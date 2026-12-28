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

/** Her name there, as she logs in. */
export const LOGIN = 'vera@kitsu.test'

const JSON_API = 'application/vnd.api+json'

export class KitsuSite {
  /** Each question, by its path and query. */
  readonly asked: string[] = []
  readonly written: Written[] = []
  /** Answers given before the real one, in order. */
  readonly answers: Response[] = []
  /** What happens there right before it answers the next question. */
  readonly before: Array<(asked: string) => void> = []
  /** What happens there right before any request, a write too. */
  onRequest: ((method: string, path: string) => void) | null = null
  token = 'kitsu_at_1'
  account = 4200
  /** Her password there; her name is `LOGIN`. */
  password = 'right'
  refresh = 'kitsu_rt_1'
  /** Each login, renewal and revocation, by what was in it. */
  readonly logins: Array<{ path: string; body: Record<string, string> }> = []
  /** What the login answers instead, in order. */
  readonly loginAnswers: Array<Response | Error> = []
  private serial = 1
  /** Her setting there: adult titles do not come at all. */
  hidesAdult = false
  /** It says nothing of any title by its number. */
  refusesAnime = false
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

  /** Its OAuth: no client, the password or a refresh token that serves once,
   * and a second login gets the token of the first, still good. */
  private login(url: URL, init?: RequestInit): Response {
    const path = url.pathname.slice('/api/oauth/'.length)
    const body = Object.fromEntries(new URLSearchParams(init?.body as string))
    this.logins.push({ path, body })
    if (init?.method !== 'POST' || init.redirect !== 'error' || url.search)
      return refusal(400, 'Not a form')
    const next = this.loginAnswers.shift()
    if (next instanceof Error) throw next
    if (next) return next
    if (path === 'revoke') {
      if (body.token === this.token) this.renew()
      return Response.json({})
    }
    if (
      body.grant_type === 'refresh_token' &&
      body.refresh_token === this.refresh
    )
      this.renew()
    else if (
      body.grant_type !== 'password' ||
      body.username !== LOGIN ||
      body.password !== this.password
    )
      return Response.json({ error: 'invalid_grant' }, { status: 400 })
    return Response.json({
      access_token: this.token,
      token_type: 'Bearer',
      expires_in: 2_592_000,
      refresh_token: this.refresh,
      scope: 'public',
      created_at: 1_772_000_000,
    })
  }

  private renew() {
    this.serial += 1
    this.token = `kitsu_at_${this.serial}`
    this.refresh = `kitsu_rt_${this.serial}`
  }

  readonly fetch = async (
    address: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(address instanceof Request ? address.url : address)
    if (url.origin !== 'https://kitsu.app')
      throw new Error(`no network in a test: ${url.origin}`)
    if (url.pathname.startsWith('/api/oauth/')) return this.login(url, init)
    const headers = new Headers(init?.headers)
    if (headers.get('accept') !== JSON_API || !headers.get('user-agent'))
      return refusal(406, 'Not acceptable')
    if (headers.get('authorization') !== `Bearer ${this.token}`)
      return refusal(401, 'Invalid token')
    const method = init?.method ?? 'GET'
    const path = url.pathname.replace('/api/edge', '')
    this.onRequest?.(method, `${path}${decodeURIComponent(url.search)}`)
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
      if (this.refusesAnime) return refusal(503, 'down')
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
}
