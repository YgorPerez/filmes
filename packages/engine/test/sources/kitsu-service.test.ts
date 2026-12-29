// Kitsu read and written by its API in memory (#4200): what an entry says, how a long list comes whole or not at all, and what
// a write may and may not do to what she has there.
import { Effect } from 'effect'
import { afterEach, expect, test, vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  type AgreedEntry,
  kitsuService,
  makeEngine,
  type ServiceChange,
  type ServiceRead,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { LEASE_MS } from '../../src/imports/service-agreement.ts'
import {
  KITSU_READ_MS,
  KITSU_WRITE_MS,
} from '../../src/sources/kitsu-service.ts'
import { KitsuSite, refusal, type KitsuEntry } from './kitsu-site.ts'
import { KitsuLogins, onNetwork } from './kitsu-logins.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const person = 'teo'
const NARUTO = {
  id: 11,
  title: 'Naruto',
  episodes: 12,
  ageRating: 'PG',
  mappings: { 'myanimelist/anime': '20', 'anilist/anime': '20' },
} as const
const TITAN = { id: 7442, title: 'Titan', episodes: null } as const
const MOVIE = {
  id: 176,
  title: 'A film',
  episodes: 1,
  subtype: 'movie',
} as const
const ADULT = {
  id: 66,
  title: 'Hidden',
  episodes: 2,
  ageRating: 'R18',
} as const

const useKitsu = () => {
  const site = onNetwork(new KitsuSite().knows(NARUTO, TITAN, MOVIE, ADULT))
  const logins = new KitsuLogins(site, person)
  const engine = makeEngine(useFixture().vars)
  const service = kitsuService(logins.connection, 0)
  const ran = async <A, E>(run: Effect.Effect<A, E>) =>
    (await engine.run(run as never)) as { exitCode: number; output: unknown }
  return {
    site,
    logins,
    service,
    engine,
    /** What the read brought; its failure as the text of it. */
    read: async (cursor: string | null = null, known: string[] = []) => {
      const { output } = await ran(
        Effect.catch(
          service.read!(person, cursor, undefined, known) as never,
          (failure) =>
            Effect.succeed({
              failed: (failure as { reason: string }).reason,
            }),
        ),
      )
      return output as ServiceRead & { failed?: string }
    },
    write: async (...changes: ServiceChange[]) => {
      const { output } = await ran(
        Effect.catch(service.write(person, changes) as never, (failure) =>
          Effect.succeed({ failed: failure as object }),
        ),
      )
      return output as {
        leftOut: ServiceChange[]
        failed?: { reason: string; retryAfter?: number }
      }
    },
  }
}

const show = { kind: 'show', ids: { kitsu: '11' }, anime: true } as const
const film = { kind: 'film', ids: { kitsu: '176' }, anime: true } as const
const watched = (number: number, at: string | null = null): ServiceChange => ({
  change: 'watched',
  title: { ...show, kind: 'episode', number },
  at,
})
/** `seen`: what the Finder knows as the last one there. */
const unwatched = (
  number: number,
  seen?: number,
  state: AgreedEntry['state'] = 'paused',
): ServiceChange => ({
  change: 'unwatched',
  title: { ...show, kind: 'episode', number },
  ...(seen !== undefined && { agreed: { seen, rating: 8, exact: 15, state } }),
})
const rated = (rating: number): ServiceChange => ({
  change: 'rated',
  title: show,
  rating,
  at: '2026-11-01',
})
const stated = (
  state: Extract<ServiceChange, { change: 'state' }>['state'],
): ServiceChange => ({ change: 'state', title: show, state, at: null })

/** What a read says of episodes, the Nota and the state. */
const summary = ({ changes }: ServiceRead) => ({
  episodes: changes.flatMap((one) =>
    one.change === 'watched' ? [one.title.number ?? 'film'] : [],
  ),
  rating: changes.flatMap((one) =>
    one.change === 'rated' ? [one.rating] : [],
  ),
  state: changes.flatMap((one) => (one.change === 'state' ? [one.state] : [])),
})

test('an entry is its episodes in order, its Nota and its state, by the numbers of its part', async () => {
  const { site, read } = useKitsu()
  site.put(11, { progress: 3, ratingTwenty: 15, notes: 'só minha' })
  site.put(176, { status: 'completed', progress: 1 })
  const list = await read()
  expect(list.whole).toBe(true)
  const title = {
    kind: 'show',
    ids: { kitsu: '11', mal: '20', anilist: '20' },
    anime: true,
    name: 'Naruto',
    slug: 'naruto',
    year: 2020,
  }
  const entry = site.of(11)!
  const episode = (number: number, at: string | null) => ({
    change: 'watched',
    title: { ...title, kind: 'episode', number },
    at,
  })
  expect(list.changes.slice(0, 5)).toEqual([
    episode(1, null),
    episode(2, null),
    episode(3, entry.progressedAt),
    { change: 'rated', exact: 15, title, rating: 8, at: entry.updatedAt },
    {
      change: 'state',
      title,
      state: 'watching',
      at: entry.updatedAt,
      dates: {
        started: null,
        progressed: entry.progressedAt,
        finished: null,
      },
    },
  ])
  expect(list.changes[5]).toMatchObject({
    change: 'watched',
    title: { kind: 'film', ids: { kitsu: '176' } },
  })
  // Her notes are never asked for.
  expect(site.asked.join(' ')).not.toContain('notes')
  expect(JSON.stringify(list)).not.toContain('só minha')
})

test('a whole read says which of the missing titles Kitsu does not show as hers to take out', async () => {
  const { site, read } = useKitsu()
  site.put(11, { progress: 1 })
  // 7442 is there and she took it out; 66 is adult; Kitsu has no 9999 to show.
  const list = await read(null, ['11', '7442', '66', '9999'])
  expect(list.withheld).toEqual(['kitsu:66', 'kitsu:9999'])
  site.refusesAnime = true
  expect(await read(null, ['7442'])).toMatchObject({ failed: 'HTTP 503' })
  // With none missing, nothing is asked.
  expect(await read(null, ['11'])).toMatchObject({ whole: true })
}, 30_000)

test('an adult title stops at the boundary, whichever of the two fields says so', async () => {
  const { site, read, write } = useKitsu()
  site.put(66, { progress: 2, ratingTwenty: 20 }).put(11, { progress: 1 })
  const list = await read()
  // Only its number, so that nobody takes it for gone.
  expect(list.withheld).toEqual(['kitsu:66'])
  expect(JSON.stringify(list)).not.toMatch(/Hidden|"66"/)
  site.remove(66)
  const adult: ServiceChange = {
    change: 'watched',
    title: { kind: 'episode', ids: { kitsu: '66' }, anime: true, number: 1 },
    at: null,
  }
  expect((await write(adult)).leftOut).toEqual([adult])
  expect(site.written).toEqual([])
})

test.each([
  ['says nothing of being adult', 'nsfw', 'nsfw'],
  ['has a count nobody knows', 'progress', 'entry'],
] as const)('an entry that %s is kept back alone', async (_, name, kind) => {
  const { site, read } = useKitsu()
  const said = vi.spyOn(console, 'log').mockImplementation(() => {})
  site.put(11, { progress: 1 }).put(7442, { progress: 2 })
  const real = site.fetch
  const page = (await (
    await real(
      'https://kitsu.io/api/edge/library-entries?' +
        new URLSearchParams({
          'filter[userId]': String(site.account),
          include: 'anime',
        }).toString(),
      {
        headers: {
          accept: 'application/vnd.api+json',
          'user-agent': 'x',
          authorization: `Bearer ${site.token}`,
        },
      },
    )
  ).json()) as Record<
    'data' | 'included',
    { attributes: Record<string, unknown> }[]
  >
  delete page[kind === 'nsfw' ? 'included' : 'data'][0]!.attributes[name]
  site.answers.push(
    Response.json({ data: [{ id: '4200', type: 'users' }] }),
    Response.json(page),
  )
  const list = await read()
  expect(list).toMatchObject({ whole: true, withheld: ['kitsu:11'] })
  expect(summary(list).episodes).toEqual([1, 2])
  // The clock in Effect's log prefix can contain :11, just like kitsu:11.
  const warned = JSON.stringify(said.mock.calls).replace(
    /\[\d\d:\d\d:\d\d\.\d{3}\] WARN /g,
    '',
  )
  said.mockRestore()
  expect(warned).toContain(`read withheld 1 with no usable ${kind}`)
  expect(warned).not.toMatch(/Naruto|"11"|:11/)
})

const at = '2026-11-01T10:00:00.000Z'
test.each<[string, Partial<KitsuEntry>, number, string[]]>([
  [
    'a rewatch from the start',
    { status: 'current', progress: 2, reconsuming: true },
    12,
    ['watching'],
  ],
  [
    'one seen before',
    { status: 'completed', progress: 12, reconsumeCount: 2 },
    12,
    ['completed'],
  ],
  ['a pause', { status: 'on_hold', progress: 4 }, 4, ['paused']],
  ['one she left', { status: 'dropped', progress: 0 }, 0, ['left']],
  ['one to watch', { status: 'planned', progress: 0 }, 0, ['planned']],
])('%s says what she has seen', async (_name, change, episodes, state) => {
  const { site, read } = useKitsu()
  site.put(11, { ...change, progressedAt: at })
  const list = await read()
  expect(summary(list)).toMatchObject({ state })
  expect(summary(list).episodes).toHaveLength(episodes)
  expect(list.complete).toHaveLength(1)
})

test('a rewatch of a show with no length says only part of it', async () => {
  const { site, read } = useKitsu()
  site.put(7442, { status: 'current', progress: 1, reconsuming: true })
  const list = await read()
  expect(summary(list).episodes).toEqual([1])
  expect(list.complete).toEqual([])
})

test('only what changed is read again, and a deletion asks for the whole list', async () => {
  const { site, read } = useKitsu()
  site.put(176, { status: 'planned' }).put(11, { progress: 1 })
  const first = await read()
  site.asked.length = 0
  const same = await read(first.cursor)
  expect(same).toMatchObject({
    changes: [],
    whole: false,
    cursor: first.cursor,
  })
  expect(site.asked).toHaveLength(1)
  site.put(11, { progress: 2 }).put(7442, { progress: 1 })
  const delta = await read(first.cursor)
  expect(delta.whole).toBe(false)
  expect(delta.changes.map(({ title }) => title.ids.kitsu)).not.toContain('176')
  expect(summary(delta).episodes).toEqual([1, 2, 1])
  site.remove(176)
  site.put(11, { progress: 3 })
  const whole = await read(delta.cursor)
  expect(whole.whole).toBe(true)
  expect(new Set(whole.changes.map(({ title }) => title.ids.kitsu))).toEqual(
    new Set(['11', '7442']),
  )
  // Nothing else moved: the number of entries alone says it.
  site.remove(7442)
  expect(await read(whole.cursor)).toMatchObject({ whole: true })
})

const many = (site: KitsuSite, size: number) => {
  for (let id = 1000; id < 1000 + size; id++)
    site
      .knows({ id, title: `Show ${id}`, episodes: 24 })
      .put(id, { progress: 24 })
}

test('a list of several pages comes whole', async () => {
  const { site, read } = useKitsu()
  many(site, 450)
  const list = await read()
  expect(list.whole).toBe(true)
  expect(list.complete).toHaveLength(450)
  expect(list.changes).toHaveLength(450 * 25)
})

test('an entry that goes between two pages does not take another one with it', async () => {
  const { site, read } = useKitsu()
  many(site, 450)
  // One goes and one comes, so that the number of entries is the same.
  site.before.push(
    () => {},
    () => {},
    () => {
      site.remove(1000)
      site.put(11, { progress: 1 })
    },
  )
  const list = await read()
  const there = new Set(list.changes.map(({ title }) => title.ids.kitsu))
  expect(there).toEqual(new Set(site.entries.map(({ anime }) => String(anime))))
})

test('a page that fails, is cut or is not JSON is a failure, never a shorter list', async () => {
  const { site, read } = useKitsu()
  many(site, 450)
  const user = () => Response.json({ data: [{ id: '4200', type: 'users' }] })
  for (const [answer, reason] of [
    [refusal(403, 'secret words'), 'HTTP 403'],
    [Response.json({ data: [] }), 'HTTP 200 invalid_response'],
    [new Response('<html>'), 'resposta não é JSON'],
    [
      Response.json({ data: [{ id: '1' }], meta: { count: 1 } }),
      'HTTP 200 invalid_response',
    ],
  ] as const) {
    site.answers.push(user(), answer)
    expect(await read()).toEqual({ failed: reason })
  }
  // It says there are more and gives none, each time.
  for (let i = 0; i < 3; i++)
    site.answers.push(
      ...(i === 0 ? [user()] : []),
      Response.json({ data: [], meta: { count: 3 } }),
    )
  expect(await read()).toEqual({ failed: 'HTTP 200 list_changed' })
})

test('a token that ended is renewed once, and a refused one ends the access', async () => {
  const { site, logins, read, write } = useKitsu()
  site.put(11, { progress: 1 })
  site.token = 'kitsu_at_2'
  expect(summary(await read()).episodes).toEqual([1])
  expect(logins.renewals).toBe(1)
  logins.revoked = true
  expect(await read()).toBe(ACCESS_REVOKED)
  expect(await write(watched(2))).toBe(ACCESS_REVOKED)
  expect(site.of(11)!.progress).toBe(1)
})

test('it waits when Kitsu asks, and says for how long', async () => {
  const { site, write } = useKitsu()
  site.put(11, { progress: 1 })
  site.refusesWrites.push(refusal(429, 'slow down', { 'retry-after': '90' }))
  const { failed } = await write(watched(2))
  expect(failed).toMatchObject({ reason: 'HTTP 429', retryAfter: 90 })
})

// Writes

const DAY = '2026-10-02'
const NOON = `${DAY}T12:00:00.000Z`

test('the next episodes raise the progress, with the day she saw the last one', async () => {
  const { site, write } = useKitsu()
  site.put(11, { progress: 1, notes: 'n', private: true })
  expect(await write(watched(3, DAY), watched(2, DAY))).toEqual({ leftOut: [] })
  expect(site.of(11)).toMatchObject({
    progress: 3,
    status: 'current',
    progressedAt: NOON,
    notes: 'n',
    private: true,
    reconsumeCount: 0,
  })
  for (const { attributes } of site.written)
    expect(Object.keys(attributes)).not.toEqual(
      expect.arrayContaining([expect.stringMatching(/notes|private|recon/)]),
    )
})

test('the progress goes down only by its last episodes, from the number both agree on', async () => {
  const { site, write } = useKitsu()
  const hers = {
    notes: 'n',
    private: true,
    ratingTwenty: 15,
    startedAt: NOON,
    progressedAt: NOON,
  }
  site.put(11, { progress: 5, status: 'on_hold', ...hers })
  // She changed it there since, or nobody knows what it was.
  for (const counted of [undefined, 4, 6]) {
    const out = unwatched(5, counted)
    expect((await write(out)).leftOut).toEqual([out])
  }
  expect(site.written).toEqual([])
  const [last, middle, before] = [
    unwatched(5, 5),
    unwatched(2, 5),
    unwatched(4, 5),
  ]
  expect((await write(middle, before, last)).leftOut).toEqual([middle])
  expect(site.of(11)).toMatchObject({ progress: 3, status: 'on_hold', ...hers })
  // All of them out, the entry stays.
  await write(unwatched(1, 3), unwatched(2, 3), unwatched(3, 3))
  expect(site.of(11)).toMatchObject({ progress: 0, status: 'on_hold', ...hers })
})

test('a finished entry without its last episode is being watched, with its dates', async () => {
  const { site, write } = useKitsu()
  const dates = { startedAt: NOON, finishedAt: NOON, progressedAt: NOON }
  site.put(11, { status: 'completed', progress: 12, ...dates })
  await write(unwatched(12, 12, 'completed'))
  expect(site.of(11)).toMatchObject({
    status: 'current',
    progress: 11,
    ...dates,
  })
  // One seen more than once counts another viewing.
  site.put(11, { status: 'completed', progress: 12, reconsumeCount: 1 })
  const out = unwatched(12, 12, 'completed')
  expect((await write(out)).leftOut).toEqual([out])
  expect(site.of(11)).toMatchObject({ progress: 12, reconsumeCount: 1 })
})

test('a paused entry with all of its episodes stays paused', async () => {
  const { site, write } = useKitsu()
  site.put(11, { status: 'completed', progress: 12, progressedAt: NOON })
  await write(stated('paused'))
  expect(site.of(11)).toMatchObject({ status: 'on_hold', progress: 12 })
})

test('her own score goes back as it was', async () => {
  const { site, read, write } = useKitsu()
  site.put(11, { progress: 1, ratingTwenty: 15 })
  const [hers] = (await read()).changes.filter(
    ({ change }) => change === 'rated',
  )
  expect(hers).toMatchObject({ rating: 8, exact: 15 })
  await write(rated(3))
  await write(hers!)
  expect(site.of(11)!.ratingTwenty).toBe(15)
})

test('an unproven removal, and an episode after a gap, stay out', async () => {
  const { site, write } = useKitsu()
  site.put(11, { progress: 5 })
  const changes = [unwatched(5), watched(2), watched(7), unwatched(9)]
  expect((await write(...changes)).leftOut).toEqual([changes[2], changes[0]])
  expect(site.of(11)!.progress).toBe(5)
  expect(site.written).toEqual([])
})

test('a new entry has its status, and the last episode finishes it', async () => {
  const { site, write } = useKitsu()
  const all = Array.from({ length: 12 }, (_, i) => watched(i + 1, DAY))
  expect(await write(...all, rated(7))).toEqual({ leftOut: [] })
  expect(site.of(11)).toMatchObject({
    status: 'completed',
    progress: 12,
    ratingTwenty: 14,
    startedAt: NOON,
    finishedAt: NOON,
  })
  expect(site.written).toHaveLength(1)
  // More than it has is no episode of it.
  expect((await write(watched(13))).leftOut).toHaveLength(1)
})

test('a paused show stays paused when its last episode goes', async () => {
  const { site, write } = useKitsu()
  site.put(11, { status: 'on_hold', progress: 11 })
  await write(watched(12), stated('paused'))
  expect(site.of(11)).toMatchObject({ status: 'on_hold', progress: 12 })
})

test('a state alone leaves the day of the last episode', async () => {
  const { site, write } = useKitsu()
  site.put(11, { status: 'on_hold', progress: 4, progressedAt: NOON })
  await write(stated('watching'))
  expect(site.of(11)).toMatchObject({ status: 'current', progressedAt: NOON })
  const planned = stated('planned')
  expect((await write(planned)).leftOut).toEqual([planned])
  const completed = stated('completed')
  expect((await write(completed)).leftOut).toEqual([completed])
  expect(site.of(11)!.progress).toBe(4)
})

test.each(Array.from({ length: 19 }, (_, i) => i + 2))(
  'a score of %i comes back as it is, and is not rounded there',
  async (twenty) => {
    const { site, read, write } = useKitsu()
    site.put(11, { progress: 1, ratingTwenty: twenty })
    const [rating] = summary(await read()).rating
    await write(rated(rating!))
    expect(site.of(11)!.ratingTwenty).toBe(twenty)
    expect(site.written).toEqual([])
    const other = rating === 1 ? 2 : rating! - 1
    await write(rated(other))
    expect(site.of(11)!.ratingTwenty).toBe(other * 2)
    await write({ change: 'unrated', title: show })
    expect(site.of(11)!.ratingTwenty).toBeNull()
  },
)

test('an entry goes whole only with all of its episodes, and never with her notes or a rewatch', async () => {
  const { site, write } = useKitsu()
  const out: ServiceChange = { change: 'unlisted', title: show }
  site.put(11, { progress: 2 }).put(176, { status: 'planned' })
  expect((await write(out, unwatched(1))).leftOut).toHaveLength(2)
  for (const hers of [
    { notes: 'n' },
    { reconsumeCount: 1 },
    { reconsuming: true },
  ]) {
    site.put(11, hers)
    expect((await write(out, unwatched(1), unwatched(2))).leftOut).toHaveLength(
      3,
    )
    site.put(11, { notes: null, reconsumeCount: 0, reconsuming: false })
  }
  expect(site.of(11)).toBeDefined()
  await write(out, unwatched(1), unwatched(2))
  expect(site.of(11)).toBeUndefined()
  expect(site.of(176)).toBeDefined()
  expect(site.written.map(({ path }) => path)).toEqual([
    expect.stringMatching(/^\/library-entries\/_bulk\?filter\[id\]=\d+$/),
  ])
})

test('a rewatch of hers is not moved', async () => {
  const { site, write } = useKitsu()
  site.put(11, { status: 'current', progress: 2, reconsuming: true })
  expect(await write(watched(3), watched(12))).toEqual({ leftOut: [] })
  expect(site.written).toEqual([])
})

test('a film is watched whole, and never unwatched by a list', async () => {
  const { site, write } = useKitsu()
  await write({ change: 'watched', title: film, at: DAY })
  expect(site.of(176)).toMatchObject({ status: 'completed', progress: 1 })
  const list: ServiceChange = {
    change: 'state',
    title: film,
    state: 'left',
    at: null,
  }
  expect((await write(list)).leftOut).toEqual([list])
})

test('what Kitsu refuses or has no place for is left out, and the rest goes', async () => {
  const { site, write } = useKitsu()
  const other: ServiceChange = {
    ...watched(1),
    title: { ...show, kind: 'episode', ids: { kitsu: '7442' }, number: 1 },
  } as ServiceChange
  site.refusesWrites.push(refusal(422, 'Naruto cannot'))
  const nota: ServiceChange = {
    change: 'rated',
    title: { ...show, kind: 'episode', number: 1 },
    rating: 8,
    at: null,
  }
  const unknown = {
    ...watched(1),
    title: { ...show, kind: 'episode', ids: { kitsu: '999' }, number: 1 },
  } as ServiceChange
  expect((await write(watched(1), other, nota, unknown)).leftOut).toEqual([
    nota,
    unknown,
    watched(1),
  ])
  expect(site.of(7442)!.progress).toBe(1)
  // With no place for any of it, nobody asks.
  site.asked.length = 0
  await write(nota)
  expect(site.asked).toEqual([])
})

/** The Finder's basis for a raise of an entry it knows at 1. */
const raised = (kitsu: number): ServiceChange => ({
  change: 'watched',
  title: {
    kind: 'episode',
    ids: { kitsu: String(kitsu) },
    anime: true,
    number: 2,
  },
  at: null,
  agreed: { seen: 1, rating: null, state: 'watching' },
})
const LIST = Array.from({ length: 30 }, (_, i) => 1001 + i)

test('one she moves while the others of a send go is hers, at any place in it', async () => {
  const hers = { progress: 9, status: 'dropped' } as const
  const useMany = () => {
    const kitsu = useKitsu()
    for (const id of LIST) {
      kitsu.site.knows({ id, title: `Show ${id}`, episodes: 12 })
      kitsu.site.put(id, { progress: 1 })
    }
    return kitsu
  }
  // The last one while the first ones go, one in the middle, and the next.
  for (const [at, moved] of [
    [12, 1030],
    [12, 1012],
    [40, 1022],
  ] as const) {
    const { site, write } = useMany()
    let asked = 0
    site.onRequest = () => {
      if (++asked === at) site.put(moved, hers)
    }
    const { leftOut } = await write(...LIST.map(raised))
    // Even that episode, which is there by now, is of hers.
    expect(leftOut).toEqual([raised(moved)])
    expect(site.of(moved)).toMatchObject(hers)
    expect(
      LIST.filter((id) => id !== moved && site.of(id)!.progress !== 2),
    ).toEqual([])
  }
})

test('a full read and a full send, one after the other, end before the lease of a sync', () => {
  // A request may be under way as each one ends, and takes 30 seconds at most.
  const request = 30_000
  expect(KITSU_READ_MS + KITSU_WRITE_MS + request).toBeLessThanOrEqual(
    LEASE_MS - 30_000,
  )
})

test('no more than eight requests go in fifteen seconds', async () => {
  const { site, logins, engine } = useKitsu()
  many(site, 40)
  const slow = kitsuService(logins.connection, 300)
  const times: number[] = []
  site.before.push(
    ...(Array.from(
      { length: 30 },
      () => () => times.push(Date.now()),
    ) as never[]),
  )
  for (let i = 0; i < 20; i++)
    await engine.run(slow.read!(person, null) as never)
  for (let i = 8; i < times.length; i++)
    expect(times[i]! - times[i - 8]!).toBeGreaterThanOrEqual(290)
  expect(times.length).toBeGreaterThan(20)
})
