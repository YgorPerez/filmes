// Undoing what the Finder sent to a service, for 30 days after she connects (#4232).
import { Effect } from 'effect'
import { describe, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  ACCESS_REVOKED,
  answerServiceStop,
  expireUndos,
  forgetService,
  importAnimeFile,
  makeEngine,
  markEpisodes,
  personRate,
  personSeen,
  serviceSummary,
  SourceFailure,
  syncServices,
  undoServiceSends,
  unmarkEpisodes,
  type ServiceId,
} from '../../src/index.ts'
import { NARUTO, useAnime } from '../anime-shows.ts'
import { FakeService } from '../sources/fake-service.ts'
import {
  at,
  expectTitles,
  film,
  FILMS,
  liveOf,
  ok,
  person,
  rated,
  titles,
  unwatched,
  useTwo,
  watched,
} from './two-services.ts'

const LATER = '2026-11-01T21:00:00Z'
const RECORD = 'connected-services/teo/kitsu-undo.json'

/** Her Simkl has these films, her Kitsu had some of its own, and the first
 * send has gone. */
const beforeSend = (
  two: ReturnType<typeof useTwo>,
  films: readonly string[],
) => {
  two.simkl.connect(
    person,
    films.map((id) => watched(id)),
  )
  two.kitsu.connect(person, [rated(films[0]!, 6, '2026-01-02T10:00:00Z')])
  const undo = (service: ServiceId = 'kitsu') =>
    ok(two.engine.run(undoServiceSends({ person, service })))
  return { ...two, undo }
}

// The same, where a title is separate things and where it is one entry.
describe.each([
  ['a service of separate lists', false],
  ['a service of one entry per title', true],
])('on %s', (_, one) => {
  test('undoing reverts only what the Finder wrote, leaves her later changes, and it does not go again', async () => {
    const films = FILMS.slice(0, 6)
    const { simkl, kitsu, sync, undo, summary, seen, engine } = beforeSend(
      useTwo(undefined, one),
      films,
    )
    // Of one title, the Finder changes a Nota that was there.
    simkl.does(person, rated(films[0]!, 9))
    const had = kitsu.list(person)
    await sync()
    expect(kitsu.list(person)).toContainEqual(rated(films[0]!, 9))
    expect((await summary('kitsu')).undo).toEqual({
      until: expect.any(Number),
      // The list Simkl has each film in goes to one of separate lists too.
      changes: one ? 6 : 13,
      checks: true,
      running: false,
      stayed: 0,
    })
    // Since then she rated one there, and watched another one again.
    kitsu.does(
      person,
      rated(films[1]!, 10, LATER),
      unwatched(films[2]!),
      watched(films[2]!, LATER),
    )
    const hers = [
      rated(films[1]!, 10, LATER),
      watched(films[2]!, LATER),
      // The watch of the title she then rated was the Finder's: it goes, but
      // where her Nota would go with it.
      ...(one ? [watched(films[1]!)] : []),
    ]
    expect(await undo()).toEqual(
      one
        ? { status: 'undone', undone: 4, left: 2 }
        : { status: 'undone', undone: 12, left: 1 },
    )
    const undone = () =>
      expect(kitsu.list(person)).toEqual(
        expect.arrayContaining([...had, ...hers]),
      )
    undone()
    // There a film with a Nota is a watched one.
    expect(kitsu.list(person)).toHaveLength(one ? 5 : 3)
    // Nothing more to undo, and only how much stayed is kept.
    expect((await summary('kitsu')).undo).toMatchObject({
      changes: 0,
      running: false,
      stayed: one ? 2 : 1,
    })
    expect(await undo()).toEqual({ status: 'nothing' })

    // Nothing goes back there, and nothing leaves the Finder or the other one.
    const sent = kitsu.written.length
    for (let i = 0; i < 3; i++) await sync()
    expect(kitsu.written).toHaveLength(sent)
    undone()
    expect(await seen()).toBe(6)
    expectTitles(simkl, films)
    expect((await summary('kitsu')).stopped).toBeNull()

    // What changes from now on goes.
    await ok(
      engine.run(
        personRate({ person, ratings: [{ film: films[3]!, rating: 4 }] }),
      ),
    )
    await sync()
    expect(kitsu.list(person)).toContainEqual(
      expect.objectContaining({ title: film(films[3]!), rating: 4 }),
    )
    expect(kitsu.list(person)).toHaveLength(one ? 7 : 4)
  })

  test('an undo cut short goes on in the next sync, before anything else', async () => {
    const films = FILMS.slice(0, 5)
    const off = { on: false }
    const { simkl, kitsu, sync, undo, summary, seen } = beforeSend(
      useTwo(
        (live) => ({
          ...live,
          // The first half gets there, and then the service goes out.
          write: (...[slug, changes, lease]) =>
            off.on && live.id === 'kitsu'
              ? Effect.andThen(
                  live.write(slug, changes.slice(0, 2), lease),
                  Effect.fail(
                    new SourceFailure({ reason: 'HTTP 503', transient: false }),
                  ),
                )
              : live.write(slug, changes, lease),
        }),
        one,
      ),
      films,
    )
    await sync()
    const before = titles(kitsu)
    expect(before).toHaveLength(5)
    off.on = true
    expect(await undo()).toEqual({ status: 'running' })
    expect((await summary('kitsu')).undo).toMatchObject({ running: true })
    off.on = false
    await sync()
    expect(kitsu.list(person)).toEqual([
      ...(one ? [watched(films[0]!, '2026-01-02T10:00:00Z')] : []),
      rated(films[0]!, 6, '2026-01-02T10:00:00Z'),
    ])
    expect((await summary('kitsu')).undo).toBeNull()
    const sent = kitsu.written.length
    for (let i = 0; i < 2; i++) await sync()
    expect(kitsu.written).toHaveLength(sent)
    expect(await seen()).toBe(5)
    expectTitles(simkl, films)
  })

  test('a send whose answer was lost is undone, and one that was refused is not in the record', async () => {
    const films = FILMS.slice(0, 5)
    const lost = { on: true }
    const { kitsu, sync, undo, summary } = beforeSend(
      useTwo(
        (live) => ({
          ...live,
          write: (...args) =>
            live.write(...args).pipe(
              Effect.filterOrFail(
                () => live.id !== 'kitsu' || !lost.on,
                () =>
                  new SourceFailure({ reason: 'timed out', transient: false }),
              ),
            ),
        }),
        one,
      ),
      films,
    )
    await sync()
    expect(titles(kitsu)).toHaveLength(5)
    expect((await summary('kitsu')).undo).toMatchObject({
      changes: one ? 4 : 10,
    })
    lost.on = false
    expect(await undo()).toEqual({
      status: 'undone',
      undone: one ? 4 : 10,
      left: 0,
    })
    expectTitles(kitsu, [films[0]!])
  })

  test('a title the service does not know is not in the record', async () => {
    const films = FILMS.slice(0, 3)
    const { simkl, kitsu, engine, sync } = useTwo(
      (live) =>
        live.id === 'kitsu'
          ? {
              ...live,
              write: (slug, changes, lease) => {
                const known = changes.filter(
                  ({ title }) => title.ids.imdb !== films[1],
                )
                return live.write(slug, known, lease).pipe(
                  Effect.map((written) =>
                    written && written !== ACCESS_REVOKED
                      ? {
                          leftOut: changes.filter(
                            (one) => !known.includes(one),
                          ),
                        }
                      : written,
                  ),
                )
              },
            }
          : live,
      one,
    )
    simkl.connect(
      person,
      films.map((id) => watched(id)),
    )
    kitsu.connect(person)
    await sync()
    expect(
      await ok(engine.run(undoServiceSends({ person, service: 'kitsu' }))),
    ).toEqual({ status: 'undone', undone: one ? 2 : 4, left: 0 })
    expect(titles(kitsu)).toEqual([])
  })

  test('a title the Finder put there goes with the state the service gave it by itself', async () => {
    const show = { kind: 'show', ids: { imdb: 'tt9050701' } } as const
    const episode = {
      change: 'watched',
      title: { ...show, kind: 'episode', season: 1, number: 1 },
      at,
    } as const
    const { simkl, kitsu, sync, engine } = useTwo(undefined, one)
    simkl.connect(person, [episode])
    kitsu.connect(person)
    await sync()
    kitsu.does(person, { change: 'state', title: show, state: 'watching', at })
    await ok(engine.run(undoServiceSends({ person, service: 'kitsu' })))
    expect(kitsu.list(person)).toEqual([])
  })

  test('after 30 days the record is deleted, whether or not she comes, and nothing more goes into it', async () => {
    const films = FILMS.slice(0, 3)
    const { simkl, sync, undo, summary, fixture, engine, kitsu } = beforeSend(
      useTwo(undefined, one),
      films,
    )
    vi.useFakeTimers({ toFake: ['Date'] })
    onTestFinished(() => void vi.useRealTimers())
    vi.setSystemTime(new Date('2026-11-20T11:00:00Z'))
    await sync()
    vi.setSystemTime(new Date('2026-12-20T10:59:00Z'))
    expect(await ok(engine.run(expireUndos))).toEqual({ deleted: 0 })
    expect((await summary('kitsu')).undo).not.toBeNull()
    vi.setSystemTime(new Date('2026-12-20T11:00:01Z'))
    expect(await undo()).toEqual({ status: 'nothing' })
    expect(fixture.docs.exists(RECORD)).toBe(true)
    // Simkl's too: it got the Nota that Kitsu had.
    expect(await ok(engine.run(expireUndos))).toEqual({ deleted: 2 })
    expect(fixture.docs.exists(RECORD)).toBe(false)
    simkl.does(person, watched(FILMS[4]!))
    await sync()
    expect(titles(kitsu)).toContain(FILMS[4])
    expect(fixture.docs.exists(RECORD)).toBe(false)
  })

  test.each(['confirm', 'keep', 'back'] as const)(
    'an empty answer while it undoes stops the service and keeps the record (%s)',
    async (then) => {
      const films = FILMS.slice(0, 8)
      const { simkl, kitsu, sync, undo, summary, seen, engine } = beforeSend(
        useTwo(undefined, one),
        films,
      )
      await sync()
      const list = kitsu.list(person)
      const { undo: record } = await summary('kitsu')
      kitsu.empties(person)
      expect(await undo()).toEqual({ status: 'running' })
      const { stopped, undo: still } = await summary('kitsu')
      expect(stopped).toMatchObject({ titles: 8, of: 8 })
      expect(still).toEqual({ ...record, running: true })
      if (then === 'back') kitsu.does(person, ...list)
      else
        await ok(
          engine.run(
            answerServiceStop({
              person,
              service: 'kitsu',
              stop: stopped!.id,
              answer: then,
            }),
          ),
        )
      for (let i = 0; i < 3; i++) await sync()
      expect((await summary('kitsu')).undo).toBeNull()
      expect((await summary('kitsu')).stopped).toBeNull()
      expect(titles(kitsu)).toEqual(then === 'confirm' ? [] : [films[0]])
      // What the Finder had sent there leaves nothing else. The watch that was
      // hers there, and that she says she deleted, does.
      const kept = one && then === 'confirm' ? films.slice(1) : films
      expect(await seen()).toBe(kept.length)
      expectTitles(simkl, kept)
    },
  )

  test('what she marks again after an undo goes there', async () => {
    const { simkl, kitsu, sync, undo, engine } = beforeSend(
      useTwo(undefined, one),
      FILMS.slice(0, 1),
    )
    const show = 'tt9050701'
    const episodes = ['tt9050711']
    const mark = () => ok(engine.run(markEpisodes({ person, show, episodes })))
    await mark()
    await sync()
    expect(titles(kitsu)).toContain(show)
    await undo()
    await sync()
    expect(titles(kitsu)).not.toContain(show)
    await ok(engine.run(unmarkEpisodes({ person, episodes })))
    await sync()
    expect(titles(simkl)).not.toContain(show)
    await mark()
    await sync()
    expect(titles(kitsu)).toContain(show)
    expect(titles(simkl)).toContain(show)
  })

  test('the records are swept a minute after the process starts, and not at its start', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    onTestFinished(() => void vi.useRealTimers())
    vi.setSystemTime(new Date('2026-11-20T11:00:00Z'))
    const { sync, fixture } = beforeSend(
      useTwo(undefined, one),
      FILMS.slice(0, 3),
    )
    await sync()
    vi.setSystemTime(new Date('2026-12-21T11:00:00Z'))
    // One that restarts every day does it all the same.
    const engine = makeEngine(fixture.vars)
    onTestFinished(() => engine.dispose())
    await engine.run(serviceSummary({ person, service: 'kitsu' }))
    await vi.advanceTimersByTimeAsync(55_000)
    expect(fixture.docs.exists(RECORD)).toBe(true)
    await vi.advanceTimersByTimeAsync(10_000)
    await vi.waitFor(() => expect(fixture.docs.exists(RECORD)).toBe(false))
  })

  test('disconnecting deletes the record, and the next connection has its own', async () => {
    const films = FILMS.slice(0, 3)
    const { kitsu, sync, undo, fixture, engine } = beforeSend(
      useTwo(undefined, one),
      films,
    )
    await sync()
    kitsu.disconnect(person)
    await ok(engine.run(forgetService({ person, service: 'kitsu' })))
    expect(fixture.docs.exists(RECORD)).toBe(false)
    kitsu.connect(person, [watched(films[0]!)])
    await sync()
    // The Nota that came from the first account is on Simkl, and went with them.
    expect(await undo()).toEqual({
      status: 'undone',
      undone: one ? 3 : 6,
      left: 0,
    })
    expect(kitsu.list(person)).toEqual([watched(films[0]!)])
  })
})

const MAL = '20'
const xml = (score: number) =>
  Buffer.from(
    `<?xml version="1.0"?><myanimelist><anime><series_animedb_id>${MAL}</series_animedb_id><my_status>On-Hold</my_status><my_score>${score}</my_score></anime></myanimelist>`,
  )

/** Teo's MyAnimeList, only written to, after a first send that skips it. */
const sentToMal = async (
  { fixture, vars, add, update }: ReturnType<typeof useAnime>,
  file: boolean,
) => {
  add(NARUTO, [220])
  await update()
  const mal = new FakeService({
    id: 'myanimelist',
    numbers: ['mal'],
    writeOnly: true,
  }).connect(person)
  const simkl = new FakeService({ id: 'simkl' }).connect(person)
  const engine = makeEngine(
    { ...fixture.vars, ...vars },
    { services: [liveOf(simkl), liveOf(mal)] },
  )
  onTestFinished(() => engine.dispose())
  if (file) await ok(engine.run(importAnimeFile({ person, content: xml(6) })))
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  await sync()
  expect(mal.written).toEqual([])
  await ok(
    engine.run(personRate({ person, ratings: [{ film: NARUTO, rating: 9 }] })),
  )
  await sync()
  const title = { kind: 'show', anime: true, ids: { mal: MAL } }
  expect(mal.list(person)).toEqual([
    expect.objectContaining({ title, change: 'rated', rating: 9 }),
  ])
  return { mal, simkl, engine, sync, title }
}

test.each([
  [true, [{ change: 'rated', rating: 6 }], ['rated']],
  [false, [], ['unrated', 'unlisted']],
])(
  'on MyAnimeList it puts back what her file said, or takes the entry out (file %s)',
  async (file, back, sent) => {
    const { mal, sync, title, engine } = await sentToMal(useAnime(), file)
    // The screen can say before that it does not see her changes there.
    expect(
      (await engine.run(serviceSummary({ person, service: 'myanimelist' })))
        .output,
    ).toMatchObject({ undo: { checks: false, changes: 1 }, stopped: null })
    expect(
      await ok(
        engine.run(undoServiceSends({ person, service: 'myanimelist' })),
      ),
    ).toEqual({ status: 'undone', undone: 1, left: 0 })
    expect(mal.list(person)).toMatchObject(
      back.map((one) => ({ title, ...one })),
    )
    expect(mal.written.at(-1)!.changes.map(({ change }) => change)).toEqual(
      sent,
    )
    const writes = mal.written.length
    for (let i = 0; i < 2; i++) await sync()
    expect(mal.written).toHaveLength(writes)
  },
)

test('a stopped mass deletion never reaches MyAnimeList, which never stops by itself', async () => {
  const films = FILMS.slice(0, 12)
  const { simkl, mal, sync, summary, engine } = useTwo()
  simkl.connect(person)
  mal.connect(person)
  await sync()
  for (const id of films)
    await ok(
      engine.run(personSeen({ person, film: id, watched: '2026-10-02' })),
    )
  // The second one tells what Simkl took.
  await sync()
  await sync()
  expectTitles(mal, films)
  expectTitles(simkl, films)
  const sent = mal.written.length
  simkl.empties(person)
  for (let i = 0; i < 2; i++) await sync()
  expect(mal.written).toHaveLength(sent)
  expectTitles(mal, films)
  const { id } = (await summary('simkl')).stopped!
  await ok(
    engine.run(
      answerServiceStop({
        person,
        service: 'simkl',
        stop: id,
        answer: 'confirm',
      }),
    ),
  )
  await sync()
  expect(titles(mal)).toEqual([])
})
