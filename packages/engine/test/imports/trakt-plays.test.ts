// Whose a play is (#4196): the paths on which the Finder took one of hers for its own, or sent one twice. What always holds
// is at the top of `service-plays.ts`, and `trakt-safety.test.ts` looks for others.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  personRate,
  recommendSession,
  recordFeedback,
  unmarkEpisodes,
} from '../../src/index.ts'
import type { TraktSite } from '../sources/trakt-site.ts'
import { FILM, FIRST, NOON, OTHER, useTrakt } from './trakt-scene.ts'
import { FILMS, person, watched } from './two-services.ts'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const FEW = FILMS.slice(0, 5)
const EARLIER = '2019-03-01T21:00:00.000Z'

// What she had there, and the Finder never knew

test('a play from before she connected stays, of a film she had taken out here', async () => {
  const { site, simkl, sync, sees, unsees, disconnects, connects, later } =
    useTrakt()
  await disconnects()
  simkl.connect(person)
  await sees(FILM)
  await sync()
  await unsees(FILM)
  await sync()
  const hers = site.watch('movies', FILM, EARLIER)
  connects()
  for (let i = 0; i < 4; i++) {
    await sync()
    expect(site.of(FILM)).toEqual([hers])
    later(61)
  }
})

test.each(['lost', 'refused', 'never went'])(
  'a play she adds there after a send that was %s stays, of a watch taken out here',
  async (how) => {
    const { site, sync, sees, unsees, connection, later } = useTrakt()
    await sync()
    await sees(FILM)
    const { accessToken } = connection
    if (how === 'lost') site.loses = 'before'
    else if (how === 'refused') site.refuses = 503
    else {
      let asked = 0
      Object.assign(connection, {
        accessToken: (...args: Parameters<typeof accessToken>) =>
          ++asked > 1 ? Promise.resolve(null) : accessToken(...args),
      })
    }
    await sync()
    site.refuses = null
    Object.assign(connection, { accessToken })
    expect(site.plays).toEqual([])
    later(1)
    await unsees(FILM)
    const hers = site.watch('movies', FILM, EARLIER)
    for (let i = 0; i < 4; i++) {
      later(20)
      await sync()
      expect(site.of(FILM)).toEqual([hers])
    }
  },
)

test('a removal with only the date of the play in the record takes none out', async () => {
  const { fixture, site, simkl, sync, sees, unsees, later } = useTrakt()
  simkl.connect(person)
  await sees(FILM)
  await sync()
  await unsees(FILM)
  await sync()
  later(61)
  await sync()
  expect(site.of(FILM)).toEqual([])
  // As a version before this one wrote it, with a play it had only read.
  const file = `connected-services/${person}/agreement.json`
  const rows = JSON.parse(fixture.docs.read(file)) as {
    id: string
    observed: object
    dates: object
  }[]
  fixture.docs.write(
    file,
    JSON.stringify(
      rows.map((row) =>
        row.id === FILM
          ? {
              ...row,
              observed: { ...row.observed, trakt: 'watched' },
              dates: { ...row.dates, trakt: EARLIER },
            }
          : row,
      ),
    ),
  )
  const hers = site.watch('movies', FILM, EARLIER)
  for (let i = 0; i < 3; i++) {
    await sync()
    later(61)
  }
  expect(site.of(FILM)).toEqual([hers])
})

// Disconnecting

test.each([
  ['twice', 1],
  ['three times', 2],
])('disconnecting %s in the hour sends no play again', async (_, times) => {
  const { sync, sees, disconnects, connects, later, ...scene } = useTrakt()
  const site: TraktSite = scene.site
  for (const film of FEW) await sees(film)
  site.caches()
  await sync()
  expect(site.plays).toHaveLength(FEW.length)
  await disconnects()
  for (let i = 0; i < times; i++) {
    connects()
    later(5)
    await sync()
    await disconnects()
  }
  connects()
  later(5)
  await sync()
  expect(site.plays).toHaveLength(FEW.length)
  site.clears()
  later(61)
  await sync()
  expect(site.plays).toHaveLength(FEW.length)
})

test('a play on its way as she disconnects leaves no title on the record', async () => {
  const { fixture, site, sync, sees, disconnects, connects, later } = useTrakt()
  await sync()
  await sees(FILM)
  site.caches()
  site.beforeWrite = async () => void (await disconnects())
  await sync()
  const kept = fixture.docs
    .list(`connected-services/${person}`)
    .filter((path) => path.includes('trakt-'))
  expect(kept.join()).not.toContain('plays')
  for (const path of kept) expect(fixture.docs.read(path)).not.toContain(FILM)
  // It got there all the same, and does not go again.
  expect(site.of(FILM)).toHaveLength(1)
  connects()
  later(5)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
})

// Plays with no day

test('the undo takes the plays with no day out, though no list had them at first', async () => {
  const { site, sync, sees, undo, later, summary } = useTrakt()
  for (const film of FEW) await sees(film, null)
  site.caches()
  await sync()
  expect(site.plays).toHaveLength(FEW.length)
  site.clears()
  for (let i = 0; i < 2; i++) {
    later(61)
    await sync()
  }
  expect(await undo()).toEqual({
    status: 'undone',
    undone: FEW.length,
    left: 0,
  })
  expect(site.plays).toEqual([])
  expect((await summary()).undo).toBeNull()
})

test('the undo waits for a list that may be from before the plays with no day', async () => {
  const { site, sync, sees, undo, later } = useTrakt()
  await sees(FILM, null)
  site.caches()
  await sync()
  expect(await undo()).toEqual({ status: 'running' })
  site.clears()
  later(61)
  await sync()
  expect(site.plays).toEqual([])
})

test('a play she put in place of one with no day is no work of the undo, which says what stays', async () => {
  const { site, sync, sees, undo, later, summary } = useTrakt()
  await sees(FILM, null)
  await sees(OTHER, null)
  site.caches()
  await sync()
  site.clears()
  // She put the day right on one, and watched the other again.
  site.plays = site.plays.filter(({ imdb }) => imdb !== FILM)
  const hers = [
    site.watch('movies', FILM, EARLIER),
    site.watch('movies', OTHER, NOON),
  ]
  later(61)
  expect(await undo()).toEqual({ status: 'undone', undone: 0, left: 2 })
  for (const play of hers) expect(site.plays).toContainEqual(play)
  expect((await summary()).undo).toMatchObject({ changes: 0, stayed: 2 })
})

test('what an undo leaves is told when a sync ends it', async () => {
  const { site, sync, sees, undo, later, summary } = useTrakt()
  for (const film of [FILM, OTHER]) await sees(film)
  site.caches()
  await sync()
  site.clears()
  later(20)
  site.watch('movies', FILM, EARLIER)
  site.refuses = 503
  expect(await undo()).toEqual({ status: 'running' })
  site.refuses = null
  later(61)
  await sync()
  const told = { changes: 0, running: false, stayed: 1 }
  expect((await summary()).undo).toMatchObject(told)
  expect(site.of(OTHER)).toEqual([])
  expect(site.of(FILM)).toHaveLength(2)
  // It is of that undo, and no longer said once she disconnects.
  later(61)
  await sync()
  expect((await summary()).undo).toMatchObject(told)
})

test('a watch with no day taken out here before any list has it goes', async () => {
  const { site, sync, sees, unsees, later } = useTrakt()
  await sees(FILM, null)
  site.caches()
  await sync()
  await unsees(FILM)
  site.clears()
  for (let i = 0; i < 2; i++) {
    later(61)
    await sync()
  }
  expect(site.of(FILM)).toEqual([])
})

// The hour of a stale list

test.each([
  ['the ratings are refused', 503],
  ['the answer is lost', null],
])('a film she takes out stays out when %s', async (_, status) => {
  const { site, simkl, sync, sees, unsees, run, later } = useTrakt()
  simkl.connect(person)
  await sync()
  await sees(FILM)
  await run(personRate({ person, ratings: [{ film: FILM, rating: 8 }] }))
  if (status === null) site.loses = 'after'
  else site.refuses = (path) => (path === 'ratings' ? status : null)
  site.caches()
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  site.refuses = null
  // Past the lease of the send, and inside the hour of the list.
  later(16)
  await sync()
  await unsees(FILM)
  later(10)
  await sync()
  site.clears()
  for (let i = 0; i < 3; i++) {
    later(61)
    await sync()
  }
  expect(site.of(FILM)).toEqual([])
  expect(simkl.list(person)).toEqual([])
})

test('a list that goes from before a watch to before its removal brings nothing back', async () => {
  const { site, sync, marks, run, later } = useTrakt()
  await sync()
  site.caches()
  await marks([FIRST])
  await sync()
  site.clears()
  await sync()
  await run(unmarkEpisodes({ person, episodes: [FIRST] }))
  site.caches()
  await sync()
  expect(site.of(FIRST)).toEqual([])
  for (let i = 0; i < 2; i++) {
    later(16)
    await sync()
  }
  site.clears()
  later(61)
  await sync()
  expect(site.of(FIRST)).toEqual([])
  expect(site.posts('history')).toHaveLength(1)
})

test('what Simkl brings goes to Trakt once', async () => {
  const { site, simkl, sync, later } = useTrakt()
  simkl.connect(
    person,
    FEW.map((id) => watched(id)),
  )
  for (let i = 0; i < 3; i++) {
    await sync()
    later(61)
  }
  expect(site.plays).toHaveLength(FEW.length)
})

// What she took out here, and what she has

test('a play read while the watch was here is no new one once she takes it out', async () => {
  const { site, sync, sees, unsees, undo, here, later } = useTrakt()
  await sees(FILM)
  await sync()
  // Two of them, so none is the Finder's to take out.
  const hers = site.watch('movies', FILM, EARLIER)
  later(61)
  await sync()
  await unsees(FILM)
  for (let i = 0; i < 3; i++) {
    await sync()
    later(61)
    expect(here()).not.toContain(FILM)
  }
  expect(site.of(FILM)).toContainEqual(hers)
  // Nor is it once the undo has been, and she takes the later one out there.
  await undo()
  site.plays = [hers]
  await sync()
  expect(here()).not.toContain(FILM)
})

test('a play she adds after taking the watch out here comes', async () => {
  const { site, sync, sees, unsees, here, later } = useTrakt()
  await sees(FILM)
  await sync()
  site.watch('movies', FILM, EARLIER)
  later(61)
  await sync()
  await unsees(FILM)
  await sync()
  later(5)
  site.watch('movies', FILM, new Date().toISOString())
  later(61)
  await sync()
  expect(here()).toContain(FILM)
})

test.each(['by itself', 'after a snapshot', 'as she connects again'])(
  'a watch the site sent before it kept any record goes once, %s',
  async (how) => {
    // A connection of the release before: it sent her watches as she made them,
    // and kept nothing of it.
    const scene = useTrakt(null)
    const { site, sync, marks, later } = scene
    site.caches()
    site.watch('episodes', FIRST, NOON)
    await marks([FIRST])
    if (how === 'after a snapshot') await scene.snapshot()
    if (how === 'as she connects again') {
      await scene.disconnects()
      scene.connects()
    }
    await sync()
    later(20)
    await sync()
    expect(site.of(FIRST)).toHaveLength(1)
    site.clears()
    later(41)
    for (let i = 0; i < 3; i++) {
      await sync()
      later(61)
    }
    expect(site.of(FIRST)).toHaveLength(1)
  },
)

test.each(
  (['a sync', 'a snapshot'] as const).flatMap((first) =>
    [5, 59].flatMap((minutes) =>
      [false, true].map((rewatch) => ({ first, minutes, rewatch })),
    ),
  ),
)(
  'a Sessão told $minutes min after $first first kept a record goes there once, seen before: $rewatch',
  async ({ first, minutes, rewatch }) => {
    const scene = useTrakt(null)
    const { site, sync, sees, run, later } = scene
    if (rewatch) site.watch('movies', FILM, EARLIER)
    if (rewatch) await sees(FILM, '2019-03-01')
    const before = site.of(FILM).length
    const { session } = await run(
      recommendSession({ attendees: [person, 'bruno'] }),
    )
    await (first === 'a sync' ? sync() : scene.snapshot())
    // It answers as before the play for most of the hour after it.
    site.caches()
    later(minutes)
    await run(
      recordFeedback({
        session: session.id,
        film: FILM,
        ratings: [`${person}=8/10`],
      }),
    )
    expect(site.of(FILM)).toHaveLength(before + 1)
    expect(site.ratings.get(FILM)).toBe(8)
    later(50)
    await sync()
    site.clears()
    for (let i = 0; i < 5; i++) {
      later(i === 0 ? 11 : 61)
      await sync()
    }
    expect(site.of(FILM)).toHaveLength(before + 1)
    expect(site.ratings.get(FILM)).toBe(8)
  },
)

test('what a connection with no record yet has not got goes after the hour', async () => {
  const { site, sync, sees, later } = useTrakt(null)
  await sees(FILM)
  await sync()
  expect(site.of(FILM)).toEqual([])
  later(61)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
})

test.each(['2026-10-02', null])(
  'a film she marked here (%s) comes out on its page after she connects the same account again',
  async (on) => {
    const scene = useTrakt()
    const { site, sync, sees, unsees, here, later } = scene
    await sees(FILM, on)
    await sync()
    later(61)
    await sync()
    await scene.disconnects()
    scene.connects()
    await sync()
    later(61)
    await sync()
    await unsees(FILM)
    expect(here()).not.toContain(FILM)
    await sync()
    expect(site.of(FILM)).toEqual([])
    later(61)
    await sync()
    expect(here()).not.toContain(FILM)
  },
)

test.each(['00:30:00', '12:00:01', '21:00:00', '23:59:00'])(
  'a play of her own at %s of the day she marked here is hers as she connects again',
  async (time) => {
    const scene = useTrakt()
    const { site, sync, sees, unsees, later } = scene
    await sees(FILM)
    await scene.disconnects()
    const hers = site.watch('movies', FILM, `2026-10-02T${time}.000Z`)
    scene.connects()
    await sync()
    later(61)
    await sync()
    await expect(unsees(FILM)).rejects.toThrow('seen_elsewhere')
    await sync()
    expect(site.of(FILM)).toEqual([hers])
  },
)

test('a later hour that Simkl has of the day she marked here is of Simkl', async () => {
  const { simkl, sync, sees, unsees, disconnects } = useTrakt()
  await disconnects()
  await sees(FILM)
  simkl.connect(person)
  simkl.does(person, watched(FILM, '2026-10-02T21:00:00.000Z'))
  await sync()
  await expect(unsees(FILM)).rejects.toThrow('seen_elsewhere')
})

test('the play of another account is not the one a watch with no day became', async () => {
  const scene = useTrakt()
  const { site, sync, sees, unsees, later } = scene
  await sees(FILM, null)
  await sync()
  later(61)
  await sync()
  const [ours] = site.of(FILM)
  await scene.disconnects()
  site.plays = []
  const hers = site.watch('movies', FILM, ours!.at)
  scene.connects()
  await sync()
  later(61)
  await sync()
  await expect(unsees(FILM)).rejects.toThrow('seen_elsewhere')
  await sync()
  expect(site.of(FILM)).toEqual([hers])
})

test('a film an account brought stays without it, and taking out a later watch leaves it here', async () => {
  const scene = useTrakt()
  const { site, sync, sees, unsees, here, later } = scene
  site.watch('movies', FILM, EARLIER)
  await sync()
  await scene.disconnects()
  expect(here()).toContain(FILM)
  await expect(unsees(FILM)).rejects.toThrow('seen_elsewhere')
  // The one she marks goes there, and is the one she can take out.
  site.plays = []
  await sees(FILM)
  scene.connects()
  await sync()
  later(61)
  await sync()
  expect(site.of(FILM)).toHaveLength(1)
  await unsees(FILM)
  for (let i = 0; i < 3; i++) {
    await sync()
    later(61)
  }
  expect(site.of(FILM)).toEqual([])
  expect(here()).toContain(FILM)
})

test('a film taken out just before another account connects stays out', async () => {
  const scene = useTrakt()
  const { site, sync, sees, unsees, marks, here, later, run } = scene
  site.watch('movies', FILM, EARLIER)
  site.watch('movies', OTHER, EARLIER)
  await sees(FILM)
  await sync()
  await unsees(FILM)
  await sync()
  expect(site.of(FILM)).toEqual([])
  await scene.disconnects()
  later(61)
  site.plays = []
  scene.connects()
  await sync()
  // This lays her files over the database again.
  await marks([FIRST])
  await run(unmarkEpisodes({ person, episodes: [FIRST] }))
  await sync()
  expect(here()).not.toContain(FILM)
  expect(here()).toContain(OTHER)
})

test('a list that did not come whole takes out nothing after a send', async () => {
  const { site, sync, sees, here, later } = useTrakt()
  await sync()
  await sees(FILM)
  await sync()
  site.answers = (list) =>
    list === 'history/movies' ? new Response(null, { status: 418 }) : undefined
  for (let i = 0; i < 2; i++) {
    later(61)
    await sync()
    expect(here()).toContain(FILM)
  }
  expect(site.of(FILM)).toHaveLength(1)
})

test('what she marks as the clock steps back stays, and goes', async () => {
  const { site, sync, sees, unsees, here, later } = useTrakt()
  await sync()
  await sees(FILM)
  await sync()
  later(61)
  await sync()
  await unsees(FILM)
  await sync()
  later(61)
  await sync()
  later(-3)
  await sees(FILM)
  for (let i = 0; i < 2; i++) {
    await sync()
    expect(here()).toContain(FILM)
    later(61)
  }
  expect(site.of(FILM)).toHaveLength(1)
})

test('an undo gives hers back in place of the one the Finder sent since', async () => {
  const { site, sync, marks, run, undo, later } = useTrakt()
  site.watch('episodes', FIRST, EARLIER)
  await sync()
  await run(unmarkEpisodes({ person, episodes: [FIRST] }))
  await sync()
  expect(site.of(FIRST)).toEqual([])
  later(61)
  await sync()
  await marks([FIRST])
  await sync()
  expect(site.of(FIRST).map(({ at }) => at)).toEqual([NOON])
  later(61)
  await sync()
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(FIRST).map(({ at }) => at)).toEqual([EARLIER])
})

test('a play an undo gave back stays until she takes the watch out here again', async () => {
  const { site, sync, sees, unsees, undo, later } = useTrakt()
  site.watch('movies', FILM, EARLIER)
  await sees(FILM)
  await sync()
  later(61)
  await sync()
  await unsees(FILM)
  await sync()
  expect(site.of(FILM)).toEqual([])
  later(61)
  expect((await undo()).status).toBe('undone')
  // It is out here, and that alone no longer takes it out there.
  for (let i = 0; i < 3; i++) {
    later(61)
    await sync()
    expect(site.of(FILM)).toMatchObject([{ at: EARLIER }])
  }
  await sees(FILM)
  await sync()
  later(61)
  await unsees(FILM)
  await sync()
  expect(site.of(FILM)).toEqual([])
})

test('a send that lands after she took the watch out here brings nothing back', async () => {
  const { site, sync, marks, run, here, later } = useTrakt()
  await sync()
  await marks([FIRST])
  site.loses = 'late'
  await sync()
  // The next read has one of hers, and not ours yet.
  site.watch('episodes', FIRST, EARLIER)
  later(16)
  await sync()
  await run(unmarkEpisodes({ person, episodes: [FIRST] }))
  await sync()
  site.land()
  for (let i = 0; i < 3; i++) {
    later(61)
    await sync()
    expect(here()).not.toContain(FIRST)
  }
})
