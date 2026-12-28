import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordingsCopy } from '../sources/support.ts'
import { expect, test, vi } from 'vite-plus/test'
import {
  episodeHistory,
  feedbackEpisodes,
  recordFeedback,
  recommendSession,
  makeEngine,
  markEpisodes,
  personRatingOf,
  personRename,
  personWatchlistOf,
  progress,
  reloadData,
  syncService,
  syncServices,
  unmarkEpisodes,
  type Outcome,
  type ServiceTitle,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import { FakeService } from '../sources/fake-service.ts'

const person = 'teo'
const show = 'tt9050701'
const episode = 'tt9050711'
const title: ServiceTitle = { kind: 'episode', ids: { imdb: episode } }
const at = '2026-11-01T15:00:00Z'

const ok = async <A>(result: Promise<Outcome<A>>) => {
  const done = await result
  if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
  return done.output
}

const useTrakt = (...others: FakeService[]) => {
  const trakt = Object.assign(
    new FakeService({ id: 'trakt', sinceCursor: false }).connect(person),
    { episodeIds: true as const },
  )
  const fixture = useFixture()
  const engine = makeEngine(fixture.vars, { services: [trakt, ...others] })
  const sync = () => ok(engine.run(syncServices({ person, asked: true })))
  const history = async () =>
    (await ok(engine.run(episodeHistory(person)))).flatMap((series) =>
      series.seasons.flatMap((season) => season.episodes),
    )
  return { engine, trakt, sync, history, fixture }
}

const useEpisodeReads = (mode: string) => {
  const setup = useTrakt()
  const { engine, sync, history } = setup
  const read =
    mode === 'all'
      ? sync
      : () =>
          ok(engine.run(syncService({ person, service: 'trakt', asked: true })))
  const current = async () => {
    await read()
    await ok(engine.run(reloadData))
    await read()
    return (await history()).find((row) => row.episode === episode)
  }
  return { ...setup, current }
}

test('a Finder episode rating sent to Trakt survives repeated full reads without another write', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 8 })),
  )
  await sync()
  expect(trakt.list(person)).toContainEqual(
    expect.objectContaining({ change: 'rated', title, rating: 8 }),
  )
  const sent = trakt.written.length
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8 }),
  )
  expect(trakt.written).toHaveLength(sent)
})

test('Trakt ratings stay with the right episodes, independent of watch order and date', async ({
  onTestFinished,
}) => {
  const fixture = useFixture()
  const folder = recordingsCopy(fixture)
  const trakt = new FakeService({ id: 'trakt' }).connect(person)
  const engine = makeEngine(
    { ...fixture.vars, FILMES_GRAVACOES: folder },
    { trakt: trakt.connection },
  )
  onTestFinished(() => engine.dispose())
  const other = 'tt9050712'
  writeFileSync(
    join(folder, 'trakt', 'get-me-history-episodes-1.json'),
    JSON.stringify({
      pages: 1,
      count: 1,
      items: [{ episode: { ids: { imdb: episode } }, watched_at: at }],
    }),
  )
  writeFileSync(
    join(folder, 'trakt', 'get-me-ratings-episodes-1.json'),
    JSON.stringify({
      pages: 1,
      count: 2,
      items: [
        { episode: { ids: { imdb: other } }, rating: 5, rated_at: at },
        {
          episode: { ids: { imdb: episode } },
          rating: 7,
          rated_at: '2026-11-10T08:00:00Z',
        },
      ],
    }),
  )
  const read = () =>
    ok(engine.run(syncService({ person, service: 'trakt', asked: true })))
  expect(await read()).toMatchObject({ status: 'synced' })
  expect(await read()).toMatchObject({ status: 'synced' })
  const history = await ok(engine.run(episodeHistory(person)))
  expect(
    history.find((series) => series.show === show)?.seasons[0]?.episodes,
  ).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ episode, rating: 7, date: '2026-11-01' }),
      expect.objectContaining({ episode: other, rating: 5, date: null }),
    ]),
  )
})

test('Trakt can change and clear a rating without removing the episode', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  trakt.does(
    person,
    { change: 'rated', title, rating: 6, at },
    { change: 'watched', title, at },
  )
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 6 }),
  )
  trakt.does(person, {
    change: 'rated',
    title,
    rating: 9,
    at: '2026-11-10T08:00:00Z',
  })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 9 }),
  )
  trakt.does(person, { change: 'unrated', title })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: null, date: '2026-11-01' }),
  )
  expect(trakt.written).toEqual([])
})

const watchesSent = (service: FakeService) =>
  service.written
    .flatMap((batch) => batch.changes)
    .filter((change) => change.change === 'watched')

test('a Trakt rating alone never sends a watch to Trakt or another service', async ({
  onTestFinished,
}) => {
  const other = new FakeService({ id: 'simkl' }).connect(person)
  const { engine, trakt, sync, history } = useTrakt(other)
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, rating: 8, at })
  await sync()
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toEqual([])
  trakt.does(person, { change: 'watched', title, at: null })
  await sync()
  await sync()
  expect(watchesSent(other)).toHaveLength(1)
  expect(trakt.written).toEqual([])
})

test('removing a Trakt rating alone leaves no Finder watch to send', async ({
  onTestFinished,
}) => {
  const other = new FakeService({ id: 'simkl' }).connect(person)
  const { engine, trakt, sync, history } = useTrakt(other)
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, rating: 8, at })
  await sync()
  trakt.does(person, { change: 'unrated', title })
  await sync()
  await sync()
  expect(await history()).not.toContainEqual(
    expect.objectContaining({ episode }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toEqual([])
})

test('removing a Trakt watch keeps its independent rating until that is removed too', async ({
  onTestFinished,
}) => {
  const other = new FakeService({ id: 'simkl' }).connect(person)
  const { engine, trakt, sync, history } = useTrakt(other)
  onTestFinished(() => engine.dispose())
  trakt.does(
    person,
    { change: 'watched', title, at },
    { change: 'rated', title, rating: 8, at },
  )
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: '2026-11-01' }),
  )
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toHaveLength(1)
  trakt.does(person, { change: 'unrated', title })
  await sync()
  await sync()
  expect(await history()).not.toContainEqual(
    expect.objectContaining({ episode }),
  )
  expect(trakt.written).toEqual([])
  expect(watchesSent(other)).toHaveLength(1)
})

test('a Finder rating survives removing just its watch on Trakt', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.parse('2026-11-20T15:00:00Z'))
  onTestFinished(() => clock.mockRestore())
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 8 })),
  )
  await sync()
  await sync()
  const sent = trakt.written.length
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written).toHaveLength(sent)
  clock.mockReturnValue(Date.parse('2026-11-22T15:00:00Z'))
  trakt.does(person, { change: 'watched', title, at: '2026-11-21T16:00:00Z' })
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: '2026-11-21' }),
  )
  expect(trakt.written).toHaveLength(sent)
})

test('Finder can mark an undated watch again after Trakt removed it but kept the rating', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  const clock = vi
    .spyOn(Date, 'now')
    .mockReturnValue(Date.parse('2026-11-20T15:00:00Z'))
  onTestFinished(() => clock.mockRestore())
  const mark = () =>
    ok(engine.run(markEpisodes({ person, show, episodes: [episode] })))
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 8 })),
  )
  await sync()
  await sync()
  expect((await mark()).already).toHaveLength(1)
  const watching = async () =>
    (await ok(engine.run(progress({ person })))).shows.some(
      (row) => row.show === show,
    )
  expect(await watching()).toBe(true)
  const sent = trakt.written.length
  clock.mockReturnValue(Date.parse('2026-11-21T15:00:00Z'))
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await sync()
  expect(trakt.written).toHaveLength(sent)
  await ok(engine.run(reloadData))
  expect(await watching()).toBe(false)
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  clock.mockReturnValue(Date.parse('2026-11-22T15:00:00Z'))
  expect((await mark()).marked).toHaveLength(1)
  expect(await watching()).toBe(true)
  expect((await mark()).already).toHaveLength(1)
  await sync()
  await sync()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 8, date: null }),
  )
  expect(trakt.written.slice(sent)).toEqual([
    { person, changes: [{ change: 'watched', title, at: null }] },
  ])
})

test.each([true, false])(
  'an imported watch and a separate Trakt rating both survive (rating first: %s)',
  async (ratingFirst) => {
    const other = new FakeService({ id: 'simkl' }).connect(person)
    const { engine, trakt, history } = useTrakt(other)
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      other.does(person, {
        change: 'watched',
        title: { kind: 'episode', ids: { imdb: show }, season: 1, number: 1 },
        at,
      })
      const rating = () =>
        ok(engine.run(syncService({ person, service: 'trakt', asked: true })))
      const watch = () =>
        ok(engine.run(syncService({ person, service: 'simkl', asked: true })))
      await (ratingFirst ? rating() : watch())
      await (ratingFirst ? watch() : rating())
      await ok(engine.run(reloadData))
      expect(await history()).toContainEqual(
        expect.objectContaining({ episode, rating: 7, date: '2026-11-01' }),
      )
      expect((await ok(engine.run(progress({ person })))).shows).toContainEqual(
        expect.objectContaining({ show }),
      )
    } finally {
      await engine.dispose()
    }
  },
)

test.each([false, true])(
  'undo restores the independent rating without sending a play or an unrating (receipt: %s)',
  async (withReceipt) => {
    const { engine, trakt, sync, history } = useTrakt()
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      await sync()
      const input = {
        person,
        episodes: [episode],
        ...(withReceipt && { receipt: 'b'.repeat(64) }),
      }
      const mark = () =>
        ok(
          engine.run(
            markEpisodes({ ...input, show, ...(withReceipt && { rating: 5 }) }),
          ),
        )
      const undo = () => ok(engine.run(unmarkEpisodes(input)))
      expect((await mark()).marked).toHaveLength(1)
      await ok(engine.run(reloadData))
      expect((await undo()).removed).toEqual([episode])
      expect((await undo()).removed).toEqual([])
      await sync()
      await sync()
      expect(await history()).toContainEqual(
        expect.objectContaining({ episode, rating: 7, date: null }),
      )
      expect(trakt.written).toEqual([])
      expect(
        (await ok(engine.run(progress({ person })))).shows,
      ).not.toContainEqual(expect.objectContaining({ show }))
      expect((await mark()).marked).toHaveLength(withReceipt ? 0 : 1)
    } finally {
      await engine.dispose()
    }
  },
)

test.each([false, true])(
  'undo removes a rating from the mark but keeps a later edit (edited: %s)',
  async (edited) => {
    const { engine, history } = useTrakt()
    try {
      const input = { person, episodes: [episode], receipt: 'c'.repeat(64) }
      await ok(engine.run(markEpisodes({ ...input, show, rating: 6 })))
      if (edited)
        await ok(
          engine.run(
            markEpisodes({ person, show, episodes: [episode], rating: 9 }),
          ),
        )
      expect((await ok(engine.run(unmarkEpisodes(input)))).removed).toEqual([
        episode,
      ])
      const line = (await history()).find((item) => item.episode === episode)
      expect(line && [line.rating, line.date]).toEqual(
        edited ? [9, null] : undefined,
      )
    } finally {
      await engine.dispose()
    }
  },
)

test('a receipt from before a Trakt removal cannot undo the next watch', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync } = useTrakt()
  onTestFinished(() => engine.dispose())
  const input = { person, episodes: [episode], receipt: 'd'.repeat(64) }
  await ok(engine.run(markEpisodes({ ...input, show, rating: 8 })))
  await sync()
  await sync()
  trakt.does(person, { change: 'unwatched', title })
  await sync()
  await ok(engine.run(markEpisodes({ person, show, episodes: [episode] })))
  expect((await ok(engine.run(unmarkEpisodes(input)))).removed).toEqual([])
})

test('a session starts at the rated but unwatched episode and a correction keeps the rating', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history, current } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, rating: 7, at })
  await sync()
  const {
    session: { id: session },
  } = await ok(
    engine.run(recommendSession({ attendees: [person], kind: 'show' })),
  )
  const { shows } = await ok(
    engine.run(feedbackEpisodes({ session, shows: [show] })),
  )
  expect(shows[show]?.start).toBe(episode)
  await ok(engine.run(recordFeedback({ session, film: show, upTo: episode })))
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 7, date: '2026-11-20' }),
  )
  await ok(
    engine.run(
      recordFeedback({
        session,
        film: 'tt9050703',
        upTo: 'tt9050731',
        correct: true,
      }),
    ),
  )
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 7, date: null }),
  )
  trakt.does(person, { change: 'rated', title, at, rating: 9 })
  expect(await current()).toMatchObject({ rating: 9, date: null })
})

test('a replacement session rating still undoes to the independent rating', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync, history, current } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, rating: 7, at })
  await sync()
  const {
    session: { id: session },
  } = await ok(
    engine.run(recommendSession({ attendees: [person], kind: 'show' })),
  )
  for (const rating of [6, 8]) {
    await ok(
      engine.run(
        recordFeedback({
          session,
          film: show,
          upTo: episode,
          ratings: [person + '=' + rating + '/10'],
          correct: rating === 8,
        }),
      ),
    )
    expect(await history()).toContainEqual(
      expect.objectContaining({ episode, rating, date: '2026-11-20' }),
    )
  }
  await ok(
    engine.run(
      recordFeedback({
        session,
        film: 'tt9050703',
        upTo: 'tt9050731',
        correct: true,
      }),
    ),
  )
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 7, date: null }),
  )
  trakt.does(person, { change: 'rated', title, at, rating: 9 })
  expect(await current()).toMatchObject({ rating: 9, date: null })
})

test('a standalone episode rating leaves a planned show on the Trakt watchlist', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync } = useTrakt()
  onTestFinished(() => engine.dispose())
  trakt.does(
    person,
    {
      change: 'state',
      state: 'planned',
      title: { kind: 'show', ids: { imdb: show } },
      at,
    },
    { change: 'rated', title, rating: 7, at },
  )
  await sync()
  const list = () =>
    ok(engine.run(personWatchlistOf({ person, films: [show] })))
  expect(await list()).toEqual({ [show]: 'Trakt' })
  await ok(engine.run(reloadData))
  expect(await list()).toEqual({ [show]: 'Trakt' })
})

test('renaming a person preserves a film rating from the Trakt account alone', async ({
  onTestFinished,
}) => {
  const { engine, trakt, sync } = useTrakt()
  onTestFinished(() => engine.dispose())
  const film = 'tt9000202'
  trakt.does(person, {
    change: 'rated',
    title: { kind: 'film', ids: { imdb: film } },
    rating: 9,
    at,
  })
  await sync()
  const rating = () => ok(engine.run(personRatingOf({ person, film })))
  expect(await rating()).toMatchObject({ rating: 9 })
  await ok(engine.run(personRename({ person, name: 'Teodoro' })))
  expect(await rating()).toMatchObject({ rating: 9 })
})

test.each(['one', 'all'])(
  'a standalone Trakt rating follows edits and removal after reload (%s)',
  async (mode) => {
    const { engine, trakt, sync, history } = useTrakt()
    try {
      const read =
        mode === 'all'
          ? sync
          : () =>
              ok(
                engine.run(
                  syncService({ person, service: 'trakt', asked: true }),
                ),
              )
      for (const rating of [7, 9]) {
        trakt.does(person, { change: 'rated', title, rating, at })
        await read()
        await ok(engine.run(reloadData))
        expect(await history()).toContainEqual(
          expect.objectContaining({ episode, rating, date: null }),
        )
      }
      trakt.does(person, { change: 'unrated', title })
      await read()
      await ok(engine.run(reloadData))
      await read()
      expect(await history()).not.toContainEqual(
        expect.objectContaining({ episode }),
      )
      expect(trakt.written).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test('individual reads update a watched rating and preserve a later Finder edit', async ({
  onTestFinished,
}) => {
  const { engine, trakt, history } = useTrakt()
  onTestFinished(() => engine.dispose())
  const read = () =>
    ok(engine.run(syncService({ person, service: 'trakt', asked: true })))
  trakt.does(
    person,
    { change: 'watched', title, at },
    { change: 'rated', title, rating: 7, at },
  )
  await read()
  trakt.does(person, { change: 'rated', title, rating: 9, at })
  await read()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 9, date: '2026-11-01' }),
  )
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 5 })),
  )
  await ok(engine.run(reloadData))
  trakt.does(person, { change: 'rated', title, rating: 6, at })
  await read()
  trakt.does(person, { change: 'unrated', title })
  await read()
  expect(await history()).toContainEqual(
    expect.objectContaining({ episode, rating: 5, date: '2026-11-01' }),
  )
})

test.each(['one', 'all'])(
  'removing both Trakt facts leaves nothing to send back (%s)',
  async (mode) => {
    const { engine, trakt, sync, current } = useEpisodeReads(mode)
    try {
      trakt.does(
        person,
        { change: 'watched', title, at },
        { change: 'rated', title, at, rating: 7 },
      )
      expect(await current()).toMatchObject({ rating: 7, date: '2026-11-01' })
      trakt.does(
        person,
        { change: 'unwatched', title },
        { change: 'unrated', title },
      )
      expect(await current()).toBeUndefined()
      await sync()
      expect(trakt.written).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test.each(['one', 'all'])(
  'a Trakt rating follows edits independently of a Finder watch (%s)',
  async (mode) => {
    const { engine, trakt, current } = useEpisodeReads(mode)
    try {
      await ok(
        engine.run(
          markEpisodes({
            person,
            show,
            episodes: [episode],
            date: '2026-10-01',
          }),
        ),
      )
      for (const rating of [7, 9]) {
        trakt.does(person, { change: 'rated', title, at, rating })
        expect(await current()).toMatchObject({ rating, date: '2026-10-01' })
      }
      trakt.does(person, { change: 'unrated', title })
      expect(await current()).toMatchObject({
        rating: null,
        date: '2026-10-01',
      })
      expect(
        trakt.written
          .flatMap((batch) => batch.changes)
          .filter((change) => change.change !== 'watched'),
      ).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test.each(['one', 'all'])(
  'a local rating stays independent when its Trakt watch and rating disappear (%s)',
  async (mode) => {
    const { engine, trakt, current } = useEpisodeReads(mode)
    try {
      trakt.does(
        person,
        { change: 'watched', title, at },
        { change: 'rated', title, at, rating: 7 },
      )
      await current()
      await ok(
        engine.run(
          markEpisodes({ person, show, episodes: [episode], rating: 5 }),
        ),
      )
      trakt.does(
        person,
        { change: 'unwatched', title },
        { change: 'unrated', title },
      )
      expect(await current()).toMatchObject({ rating: 5, date: null })
      expect(
        trakt.written
          .flatMap((batch) => batch.changes)
          .every((change) => change.change === 'rated' && change.rating === 5),
      ).toBe(true)
    } finally {
      await engine.dispose()
    }
  },
)

test('a local rating identical to the incoming rating remains local after a single-service read', async ({
  onTestFinished,
}) => {
  const { engine, trakt, current } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 7 })),
  )
  trakt.does(person, { change: 'rated', title, at, rating: 7 })
  await current()
  trakt.does(person, { change: 'unrated', title })
  expect(await current()).toMatchObject({ rating: 7, date: null })
})

test('undo of a personal override restores Trakt ownership for subsequent reads', async ({
  onTestFinished,
}) => {
  const { engine, trakt, current } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  trakt.does(person, { change: 'rated', title, at, rating: 7 })
  await current()
  await ok(
    engine.run(markEpisodes({ person, show, episodes: [episode], rating: 5 })),
  )
  await ok(engine.run(unmarkEpisodes({ person, episodes: [episode] })))
  trakt.does(person, { change: 'rated', title, at, rating: 9 })
  expect(await current()).toMatchObject({ rating: 9, date: null })
  trakt.does(person, { change: 'unrated', title })
  expect(await current()).toBeUndefined()
})

test('an untagged Trakt rating still follows removal when it matches the last service list', async ({
  onTestFinished,
}) => {
  const { engine, trakt, current, fixture } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  trakt.does(
    person,
    { change: 'watched', title, at },
    { change: 'rated', title, rating: 7, at },
  )
  await current()
  const path = 'episodes/teo.md'
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(' · nota de trakt', ''),
  )
  await ok(engine.run(reloadData))
  trakt.does(
    person,
    { change: 'unrated', title },
    { change: 'unwatched', title },
  )
  expect(await current()).toBeUndefined()
})

test.each([true, false])(
  'a local edit stays local when Trakt reports the same number (previous rating: %s)',
  async (previous) => {
    const { engine, trakt, current } = useEpisodeReads('one')
    try {
      trakt.does(person, { change: 'watched', title, at })
      if (previous)
        trakt.does(person, { change: 'rated', title, rating: 7, at })
      await current()
      await ok(
        engine.run(
          markEpisodes({ person, show, episodes: [episode], rating: 5 }),
        ),
      )
      trakt.does(person, { change: 'rated', title, at, rating: 5 })
      await current()
      trakt.does(person, { change: 'unrated', title })
      expect(await current()).toMatchObject({ rating: 5, date: '2026-11-01' })
    } finally {
      await engine.dispose()
    }
  },
)

test.each(['one', 'all'])(
  'a remote watch restored over a local rating follows subsequent removals (%s)',
  async (mode) => {
    const { engine, trakt, current } = useEpisodeReads(mode)
    try {
      trakt.does(
        person,
        { change: 'watched', title, at },
        { change: 'rated', title, at, rating: 7 },
      )
      await current()
      await ok(
        engine.run(
          markEpisodes({ person, show, episodes: [episode], rating: 5 }),
        ),
      )
      trakt.does(person, { change: 'unwatched', title })
      expect(await current()).toMatchObject({ rating: 5, date: null })
      trakt.does(person, { change: 'watched', title, at })
      expect(await current()).toMatchObject({ rating: 5, date: '2026-11-01' })
      trakt.does(person, { change: 'unwatched', title })
      expect(await current()).toMatchObject({ rating: 5, date: null })
      expect(
        trakt.written
          .flatMap((batch) => batch.changes)
          .every((change) => change.change === 'rated' && change.rating === 5),
      ).toBe(true)
    } finally {
      await engine.dispose()
    }
  },
)

test.each([null, 9])(
  'first combined sync respects an individual Trakt read followed by a remote change to %s',
  async (rating) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads('one')
    try {
      trakt.does(
        person,
        { change: 'watched', title, at },
        { change: 'rated', title, rating: 7, at },
      )
      expect(await current()).toMatchObject({ rating: 7, date: '2026-11-01' })
      trakt.does(
        person,
        { change: 'unwatched', title },
        rating === null
          ? { change: 'unrated', title }
          : { change: 'rated', title, rating, at },
      )
      await sync()
      await ok(engine.run(reloadData))
      await sync()
      const line = (await history()).find((row) => row.episode === episode)
      expect(line && [line.date, line.rating]).toEqual(
        rating === null ? undefined : [null, rating],
      )
      expect(trakt.written).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test('adopting a Trakt watch keeps an identical independent Finder rating', async ({
  onTestFinished,
}) => {
  const { engine, trakt, current } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  const input = { person, show, episodes: [episode] }
  await ok(engine.run(markEpisodes(input)))
  await ok(engine.run(markEpisodes({ ...input, rating: 5 })))
  await ok(engine.run(unmarkEpisodes(input)))
  await ok(engine.run(reloadData))
  trakt.does(
    person,
    { change: 'watched', title, at },
    { change: 'rated', title, at, rating: 5 },
  )
  expect(await current()).toMatchObject({ rating: 5, date: '2026-11-01' })
  trakt.does(person, { change: 'unrated', title })
  expect(await current()).toMatchObject({ rating: 5, date: '2026-11-01' })
  expect(trakt.written).toEqual([])
})

test.each([null, 9])(
  'undo restores the latest Trakt value after a remote change to %s during override',
  async (rating) => {
    const { engine, trakt, current, sync } = useEpisodeReads('one')
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      await current()
      const input = { person, show, episodes: [episode] }
      await ok(engine.run(markEpisodes({ ...input, rating: 5 })))
      trakt.does(
        person,
        rating === null
          ? { change: 'unrated', title }
          : { change: 'rated', title, rating, at },
      )
      expect(await current()).toMatchObject({ rating: 5 })
      await ok(engine.run(unmarkEpisodes(input)))
      const line = await current()
      expect(line && [line.date, line.rating]).toEqual(
        rating === null ? undefined : [null, rating],
      )
      await sync()
      expect(trakt.written).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test.each([
  [true, false, null, 5],
  [false, false, at, 5],
  [false, true, at, 5],
  [false, false, '2026-11-22T15:00:00Z', 9],
  [false, true, '2026-11-22T15:00:00Z', 9],
] as const)(
  'first combined sync orders Finder and Trakt scores (watched %s, individual %s, changed at %s)',
  async (already, individual, changedAt, rating) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads('one')
    try {
      if (already) trakt.does(person, { change: 'watched', title, at })
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      expect(await current()).toMatchObject({ rating: 7 })
      const input = { person, show, episodes: [episode] }
      await ok(engine.run(markEpisodes({ ...input, rating: 5 })))
      await ok(engine.run(reloadData))
      if (changedAt)
        trakt.does(person, { change: 'rated', title, rating: 9, at: changedAt })
      if (individual) await current()
      await sync()
      const sent = trakt.written.length
      await ok(engine.run(reloadData))
      await sync()
      expect(
        (await history()).find((row) => row.episode === episode),
      ).toMatchObject({ rating })
      expect(trakt.list(person)).toContainEqual(
        expect.objectContaining({ change: 'rated', title, rating }),
      )
      expect(
        trakt.written
          .flatMap((batch) => batch.changes)
          .filter((change) => change.change === 'rated')
          .map((change) => change.rating),
      ).toEqual(rating === 5 ? [5] : [])
      expect(trakt.written).toHaveLength(sent)
      await ok(engine.run(unmarkEpisodes(input)))
      // Undo restores the independent score underneath the Finder watch,
      // even when that score was older and lost the sync comparison.
      expect(await current()).toMatchObject({
        rating: changedAt ? 9 : 5,
        date: null,
      })
    } finally {
      await engine.dispose()
    }
  },
)

test.each([
  ['removed', false, false],
  ['changed', true, false],
  ['rerated', false, false],
  ['combined', true, false],
  ['removed', false, true],
  ['changed', true, true],
  ['rerated', false, true],
  ['combined', true, true],
] as const)(
  'combined sync recognizes a new Trakt rating with the original value (%s, watched %s, established %s)',
  async (step, watched, established) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads('one')
    try {
      const later = '2026-11-22T15:00:00Z'
      if (watched) trakt.does(person, { change: 'watched', title, at })
      trakt.does(person, {
        change: 'rated',
        title,
        rating: 7,
        at: step === 'changed' ? later : at,
      })
      await current()
      if (established) await sync()
      await ok(
        engine.run(
          markEpisodes({ person, show, episodes: [episode], rating: 5 }),
        ),
      )
      if (step === 'removed' || step === 'changed') {
        trakt.does(
          person,
          step === 'removed'
            ? { change: 'unrated', title }
            : { change: 'rated', title, rating: 9, at },
        )
      }
      expect(await current()).toMatchObject({ rating: 5 })
      trakt.does(person, {
        change: 'rated',
        title,
        rating: 7,
        at: later,
      })
      if (step !== 'combined') await current()
      await sync()
      await ok(engine.run(reloadData))
      await sync()
      expect(
        (await history()).find((row) => row.episode === episode),
      ).toMatchObject({ rating: 7 })
      expect(
        trakt.written
          .flatMap((batch) => batch.changes)
          .filter((change) => change.change === 'rated'),
      ).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test.each([false, true])(
  'individual reads keep an unchanged score until deletion (established %s)',
  async (established) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads('one')
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      await current()
      if (established) await sync()
      expect(await current()).toMatchObject({ rating: 7 })
      trakt.does(person, { change: 'unrated', title })
      expect(await current()).toBeUndefined()
      await sync()
      await ok(engine.run(reloadData))
      await sync()
      expect(
        (await history()).find((row) => row.episode === episode),
      ).toBeUndefined()
      expect(trakt.written).toEqual([])
    } finally {
      await engine.dispose()
    }
  },
)

test('a recreated Trakt score remains underneath a Finder mark across reload', async ({
  onTestFinished,
}) => {
  const { engine, trakt, current } = useEpisodeReads('one')
  onTestFinished(() => engine.dispose())
  const input = { person, show, episodes: [episode] }
  trakt.does(person, { change: 'rated', title, rating: 7, at })
  await current()
  await ok(engine.run(markEpisodes({ ...input, rating: 5 })))
  trakt.does(person, { change: 'unrated', title })
  expect(await current()).toMatchObject({ rating: 5 })
  trakt.does(person, { change: 'rated', title, rating: 9, at })
  expect(await current()).toMatchObject({ rating: 5 })
  await ok(engine.run(unmarkEpisodes(input)))
  expect(await current()).toMatchObject({ rating: 9, date: null })
  expect(trakt.written).toEqual([])
})

test.each([
  ['all', 7],
  ['all', null],
  ['all', 9],
  ['one', 7],
] as const)(
  'undo after initial sync (%s) and Trakt write echo restores the independent score (%s)',
  async (mode, rating) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads(mode)
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      await current()
      const input = { person, show, episodes: [episode] }
      await ok(engine.run(markEpisodes({ ...input, rating: 5 })))
      if (mode === 'one') await current()
      await sync()
      expect(trakt.list(person)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ change: 'watched', title }),
          expect.objectContaining({ change: 'rated', title, rating: 5 }),
        ]),
      )
      await current()
      await sync()
      await ok(engine.run(reloadData))
      if (rating !== 7) {
        trakt.does(
          person,
          rating === null
            ? { change: 'unrated', title }
            : { change: 'rated', title, rating, at: '2026-11-22T15:00:00Z' },
        )
        await current()
      }
      await ok(engine.run(unmarkEpisodes(input)))
      const expected = rating === null ? undefined : [null, rating]
      const score = async () => {
        const line = (await history()).find((row) => row.episode === episode)
        return line && [line.date, line.rating]
      }
      expect(await score()).toEqual(expected)
      await sync()
      const sent = trakt.written.length
      await sync()
      await ok(engine.run(reloadData))
      await sync()
      expect(await score()).toEqual(expected)
      expect(trakt.list(person)).toMatchObject(
        rating === null ? [] : [{ change: 'rated', title, rating }],
      )
      expect(trakt.written).toHaveLength(sent)
    } finally {
      await engine.dispose()
    }
  },
)

test.each([
  [false, false],
  [false, true],
  [true, false],
  [true, true],
] as const)(
  'a remote removal leaves an unsent Finder score intact (individual read %s, established %s)',
  async (individual, established) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads('one')
    try {
      trakt.does(person, { change: 'rated', title, rating: 7, at })
      await current()
      if (established) await sync()
      await ok(
        engine.run(
          markEpisodes({ person, show, episodes: [episode], rating: 5 }),
        ),
      )
      trakt.does(person, { change: 'unrated', title })
      if (individual) await current()
      expect(
        (await history()).find((row) => row.episode === episode),
      ).toMatchObject({ rating: 5 })
      await ok(engine.run(reloadData))
      await sync()
      await ok(engine.run(reloadData))
      await sync()
      expect(
        (await history()).find((row) => row.episode === episode),
      ).toMatchObject({ rating: 5 })
      expect(trakt.list(person)).toContainEqual(
        expect.objectContaining({ change: 'rated', title, rating: 5 }),
      )
    } finally {
      await engine.dispose()
    }
  },
)

test.each([
  ['trakt', 'failed', false],
  ['trakt', 'failed', true],
  ['trakt', 'accepted', false],
  ['trakt', 'accepted', true],
  ['trakt', 'confirmed', false],
  ['trakt', 'confirmed', true],
  ['finder', 'failed', false],
  ['finder', 'failed', true],
  ['finder', 'accepted', false],
  ['finder', 'accepted', true],
  ['finder', 'confirmed', false],
  ['finder', 'confirmed', true],
] as const)(
  'removal of a %s score after a %s Trakt write (individual read %s) retries only an unsent rating',
  async (origin, write, individual) => {
    const { engine, trakt, current, sync, history } = useEpisodeReads('one')
    try {
      if (origin === 'finder') {
        await ok(
          engine.run(
            markEpisodes({ person, show, episodes: [episode], rating: 7 }),
          ),
        )
        await sync()
      } else trakt.does(person, { change: 'rated', title, rating: 7, at })
      await sync()
      const initial = trakt.written.length
      await ok(
        engine.run(
          markEpisodes({ person, show, episodes: [episode], rating: 5 }),
        ),
      )
      const refused = new FakeService({ id: 'trakt' }).connect(person)
      refused.down('HTTP 503')
      const send = vi.spyOn(trakt, 'write')
      if (write === 'failed') send.mockImplementationOnce(refused.write)
      await sync()
      expect(send).toHaveBeenCalledTimes(1)
      expect(trakt.list(person)).toContainEqual(
        expect.objectContaining({
          change: 'rated',
          title,
          rating: write === 'failed' ? 7 : 5,
        }),
      )
      if (write === 'confirmed') await current()
      await ok(engine.run(reloadData))
      trakt.does(person, { change: 'unrated', title })
      if (individual) await current()
      await sync()
      const sent = send.mock.calls.length
      expect(sent).toBe(write === 'failed' ? 2 : 1)
      await ok(engine.run(reloadData))
      await sync()
      const line = (await history()).find((row) => row.episode === episode)
      expect(line?.rating ?? null).toBe(write === 'failed' ? 5 : null)
      const ratings = trakt
        .list(person)
        .flatMap((item) =>
          item.change === 'rated' ? [[item.title, item.rating]] : [],
        )
      expect(ratings).toEqual(write === 'failed' ? [[title, 5]] : [])
      expect(
        trakt.written
          .slice(initial)
          .flatMap((batch) => batch.changes)
          .filter((item) => item.change === 'rated'),
      ).toHaveLength(1)
      expect(send).toHaveBeenCalledTimes(sent)
    } finally {
      await engine.dispose()
    }
  },
)
