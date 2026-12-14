import { expect, test, vi } from 'vite-plus/test'
import {
  markEpisodes,
  personSeen,
  personView,
  progress,
  recommend,
  showEpisodes,
  unmarkEpisode,
  unmarkEpisodes,
  makeEngine,
  TRAKT_REVOKED,
  type TraktConnection,
} from '../../src/index.ts'
import { useFixture, ROOT, type Fixture } from '../fixture.ts'
import { join } from 'node:path'

const VILA = 'tt9050701'

// Episodes

// Episode history (#513): each Pessoa marks the episodes of a Série de TV
// she watched. One watched episode makes the show Já visto; her Progresso is
// the furthest episode by (season, number), season 0 left out, and the next
// one in the Catalog; three or more rated episodes give the show a derived
// Nota when she has none of her own.

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716, unaired pilot
// T1E0 tt9050717.

// episode history:
test('marking up to an episode gives the next one in progress', async () => {
  const fixture = useFixture()
  const marked = await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050712' }),
  )
  expect(marked.marked.map((e) => e.code)).toEqual(['T1E1', 'T1E2'])

  const out = await fixture.ok(progress({ person: 'iara' }))
  expect(out.shows).toEqual([
    expect.objectContaining({
      show: VILA,
      title: 'Vila Serena',
      last: expect.objectContaining({ episode: 'tt9050712', code: 'T1E2' }),
      next: expect.objectContaining({
        episode: 'tt9050713',
        season: 2,
        number: 1,
        code: 'T2E1',
        title: 'Inverno',
      }),
      watched: 2,
    }),
  ])
})

test('one watched episode makes the show Já visto, and unseen removes it', async () => {
  const fixture = useFixture()
  const ids = async (unseen: boolean) =>
    (
      await fixture.ok(
        recommend({ attendees: ['iara'], kind: 'show', count: 50, unseen }),
      )
    ).films.map((f) => f.id)
  expect(await ids(true)).toContain(VILA)

  await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )

  expect(await ids(true)).not.toContain(VILA)
  const out = await fixture.ok(
    recommend({ attendees: ['iara'], kind: 'show', count: 50 }),
  )
  const vila = out.films.find((f) => f.id === VILA)
  expect(vila?.evidence['iara']?.map((e) => e.text)).toContain('já viu')
})

test('three rated episodes give a derived Nota, which her own Nota of the show replaces', async () => {
  const fixture = useFixture()
  for (const [episode, rating] of [
    ['tt9050711', 6],
    ['tt9050712', 8],
    ['tt9050713', 9],
  ] as const)
    await fixture.ok(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: [episode],
        rating,
        date: `2026-11-1${rating}`,
      }),
    )
  const ratingOf = async () =>
    (await fixture.ok(personView('iara'))).ratings?.find(
      (r) => r.filmId === VILA,
    )
  // The median, 8 of 10, dated at the latest episode rating.
  expect(await ratingOf()).toMatchObject({
    rating: 4,
    date: '2026-11-19',
    kind: 'rating',
  })

  await fixture.ok(
    personSeen({
      person: 'iara',
      film: VILA,
      rating: '6/10',
      date: '2026-11-01',
    }),
  )
  expect(await ratingOf()).toMatchObject({ rating: 3, date: '2026-11-01' })
})

test('two rated episodes give no Nota', async () => {
  const fixture = useFixture()
  for (const [episode, rating] of [
    ['tt9050711', 6],
    ['tt9050712', 8],
  ] as const)
    await fixture.ok(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: [episode],
        rating,
      }),
    )
  const view = await fixture.ok(personView('iara'))
  expect(view.ratings?.some((r) => r.filmId === VILA)).toBe(false)
})

test('the last episode finishes the show; specials alone do not start it', async () => {
  const fixture = useFixture()
  const done = await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050715' }),
  )
  // Up to T3E1 in watching order: the special T0E1 is not in the way.
  expect(done.marked.map((e) => e.code)).toEqual([
    'T1E1',
    'T1E2',
    'T2E1',
    'T2E2',
    'T3E1',
  ])
  expect(done.progress).toBeNull()
  expect((await fixture.ok(progress({ person: 'iara' }))).shows).toEqual([])

  const special = await fixture.ok(
    markEpisodes({ person: 'rosa', show: VILA, episodes: ['tt9050716'] }),
  )
  expect(special.progress).toBeNull()
  expect((await fixture.ok(progress({ person: 'rosa' }))).shows).toEqual([])
})

test('unmarking an episode moves progress back', async () => {
  const fixture = useFixture()
  await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050713' }),
  )
  const out = await fixture.ok(
    unmarkEpisode({ person: 'iara', episode: 'tt9050713' }),
  )
  expect(out.removed).toBe(true)
  const shows = (await fixture.ok(progress({ person: 'iara' }))).shows
  expect(shows.map((s) => s.next.code)).toEqual(['T2E1'])
})

test('an episode of another show is refused', async () => {
  const fixture = useFixture()
  const out = await fixture.run(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050721'] }),
  )
  expect(out.exitCode).toBe(2)
})

test('the rebuild loads the fixture history', async () => {
  const fixture = useFixture()
  const shows = (await fixture.ok(progress({ person: 'vera' }))).shows
  expect(shows).toEqual([
    expect.objectContaining({
      show: 'tt9050703',
      next: expect.objectContaining({ code: 'T2E1', title: 'Linha Nova' }),
    }),
  ])
})

test('a finished show is listed apart, with its last episode', async () => {
  const fixture = useFixture()
  await fixture.ok(
    markEpisodes({
      person: 'iara',
      show: VILA,
      upTo: 'tt9050715',
      date: '2026-11-10',
    }),
  )
  const out = await fixture.ok(progress({ person: 'iara' }))
  expect(out.shows).toEqual([])
  expect(out.finished).toEqual([
    expect.objectContaining({
      show: VILA,
      title: 'Vila Serena',
      last: expect.objectContaining({ code: 'T3E1', title: 'Despedida' }),
      watched: 5,
      date: '2026-11-10',
    }),
  ])
})

test("a show's episodes in watching order, specials, pilots and unnumbered left out", async () => {
  const fixture = useFixture()
  const out = await fixture.ok(showEpisodes({ show: VILA }))
  expect(out.episodes.map((e) => e.code)).toEqual([
    'T1E1',
    'T1E2',
    'T2E1',
    'T2E2',
    'T3E1',
  ])
  const film = await fixture.run(showEpisodes({ show: 'tt0000001' }))
  expect(film.exitCode).not.toBe(0)
})

test('unmarking several episodes at once undoes a marking', async () => {
  const fixture = useFixture()
  await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )
  const marked = await fixture.ok(
    markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050714' }),
  )
  const out = await fixture.ok(
    unmarkEpisodes({
      person: 'iara',
      episodes: marked.marked.map((e) => e.episode),
    }),
  )
  expect(out.removed).toEqual(['tt9050712', 'tt9050713', 'tt9050714'])
  const shows = (await fixture.ok(progress({ person: 'iara' }))).shows
  expect(shows.map((s) => s.next.code)).toEqual(['T1E2'])
})

// Trakt

// Envio ao Trakt of episodes (#533): the episodes a Pessoa marks go to the
// history of her Trakt, and her episode ratings to its ratings, when she
// connected it. Only what the marking added goes; unmarking takes nothing
// back. The recordings match each POST's exact body: no request reaches the
// network.

type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

// Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
// T2E2 tt9050714, T3E1 tt9050715.

const setup = (
  fixture: Fixture,
  token: (person: string) => Token = (person) =>
    person === 'iara' ? 'fixture-token' : null,
) => {
  const accessToken = vi.fn<TraktConnection['accessToken']>(async (person) =>
    token(person),
  )
  const engine = makeEngine(
    {
      ...fixture.vars,
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
    },
    { trakt: { clientId: 'fixture', accessToken } },
  )
  return { engine, accessToken }
}

test('marking sends the new episodes in one history call, then only the next ones', async () => {
  const { engine, accessToken } = setup(useFixture())
  try {
    const first = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050712',
        date: '2026-11-20',
      }),
    )
    expect(first.exitCode).toBe(0)
    expect(first.output).not.toHaveProperty('warnings')
    expect(accessToken.mock.calls.map(([person]) => person)).toEqual(['iara'])
    accessToken.mockClear()

    // T1E1 and T1E2 are already in her history: only T2E1 goes.
    const second = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050713',
        date: '2026-11-21',
      }),
    )
    expect(second.exitCode).toBe(0)
    expect(second.output).not.toHaveProperty('warnings')
    expect(accessToken).toHaveBeenCalledTimes(1)
  } finally {
    await engine.dispose()
  }
})

test('an undated episode goes without a day, and its rating goes on its own', async () => {
  const { engine, accessToken } = setup(useFixture())
  try {
    const out = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050714'],
        rating: 7,
      }),
    )
    expect(out.exitCode).toBe(0)
    expect(out.output).not.toHaveProperty('warnings')
    // The history, then the rating.
    expect(accessToken).toHaveBeenCalledTimes(2)
    accessToken.mockClear()

    // A new rating of an episode already sent goes alone.
    const rerated = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050714'],
        rating: 9,
      }),
    )
    expect(rerated.output).not.toHaveProperty('warnings')
    expect(accessToken).toHaveBeenCalledTimes(1)
    accessToken.mockClear()

    // The same rating again, and the unmark, send nothing.
    await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050714'],
        rating: 9,
      }),
    )
    await engine.run(unmarkEpisode({ person: 'iara', episode: 'tt9050714' }))
    expect(accessToken).not.toHaveBeenCalled()
  } finally {
    await engine.dispose()
  }
})

test('an episode Trakt does not know becomes a warning', async () => {
  const { engine } = setup(useFixture())
  try {
    const out = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        episodes: ['tt9050715'],
        date: '2026-11-20',
      }),
    )
    expect(out).toMatchObject({
      exitCode: 0,
      output: {
        marked: [expect.objectContaining({ episode: 'tt9050715' })],
        warnings: [
          'O Trakt não encontrou Vila Serena T3E1 Despedida; ele ficou fora do envio.',
        ],
      },
    })
  } finally {
    await engine.dispose()
  }
})

test('a refused grant asks her to reconnect, and the marking stays', async () => {
  const { engine } = setup(useFixture(), () => TRAKT_REVOKED)
  try {
    const out = await engine.run(
      markEpisodes({
        person: 'iara',
        show: VILA,
        upTo: 'tt9050712',
        date: '2026-11-20',
      }),
    )
    expect(out).toMatchObject({
      exitCode: 0,
      output: {
        marked: [expect.anything(), expect.anything()],
        warnings: [
          'O Trakt de Iara recusou a conexão; reconecte o Trakt para voltar a ler e enviar o histórico.',
        ],
      },
    })
  } finally {
    await engine.dispose()
  }
})

test('without consent nothing is sent', async () => {
  const { engine, accessToken } = setup(useFixture(), () => null)
  try {
    const out = await engine.run(
      markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050712' }),
    )
    expect(out.output).not.toHaveProperty('warnings')
    expect(accessToken).toHaveBeenCalledTimes(1)
  } finally {
    await engine.dispose()
  }
})
