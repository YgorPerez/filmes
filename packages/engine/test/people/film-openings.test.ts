import { DatabaseSync } from 'node:sqlite'
import { Effect, Logger } from 'effect'
import { expect, test } from 'vite-plus/test'
import {
  createHousehold,
  deleteMyAccount,
  dueNotifications,
  Fetch,
  importMappedCsv,
  importImdb,
  importSimkl,
  personSeen,
  sendDueNotifications,
  setHouseholdServices,
  setPushKinds,
  subscribePush,
  watchlistAdd,
  watchlistRemove,
  type EngineServices,
  type Notification,
  type NotificationSend,
  type Run,
  type RunOptions,
} from '../../src/index.ts'
import { signUp } from '../data/accounts.ts'
import { useFixture, type Fixture } from '../fixture.ts'

// The Aviso of a film of her Watchlist that opened in Brazil (#3834), through the daily run. TMDB is a `fetch` that
// answers what the test says and counts what it is asked; nothing is sent to anyone.

const LINHA = 'tt9000802'
const SAL = 'tt9000105'
const TITLES: Readonly<Record<string, string>> = {
  [LINHA]: 'Linha Cruzada',
  [SAL]: 'Sal e Ferrugem',
}
const CINEMA = 3
const DIGITAL = 4

const NETFLIX = {
  logo_path: '/n.jpg',
  provider_id: 8,
  provider_name: 'Netflix',
  display_priority: 1,
}

/** Brazil's dates of a film, as TMDB has them. */
type Dates = ReadonlyArray<readonly [type: number, date: string]>

/** The film's TMDB id in these tests: its IMDb number. */
const numberOf = (film: string) => Number(film.slice(2))

const browserOf = (person: string) => ({
  endpoint: `https://push/${person}`,
  keys: { p256dh: 'key', auth: 'auth' },
  device: 'Chrome no Android',
})

const setUp = async (f: Fixture, ...people: ReadonlyArray<string>) => {
  {
    using db = new DatabaseSync(f.database)
    db.prepare('UPDATE filmes SET ano = 2026 WHERE id = ?').run(SAL)
  }
  const dates = new Map<string, Dates>()
  const onNetflix = new Set<string>()
  const asked: string[] = []
  const log: string[] = []
  const got: Notification[] = []
  let status = 200
  /** The films TMDB refuses, and those it does not know. */
  const refused = new Set<string>()
  const unknown = new Set<string>()
  /** Those it gives no answer for, as when it is down. */
  const down = new Set<string>()
  let meanwhile: (() => Promise<unknown>) | undefined

  const answer = (path: string): object => {
    const film = `tt${/\d+/.exec(path.replace(/^\/3/, ''))?.[0]}`
    if (path.includes('/find/'))
      return {
        movie_results: unknown.has(film) ? [] : [{ id: numberOf(film) }],
        tv_results: [],
      }
    if (path.endsWith('/release_dates'))
      return {
        results: [
          {
            iso_3166_1: 'BR',
            release_dates: (dates.get(film) ?? []).map(([type, date]) => ({
              type,
              certification: '',
              release_date: `${date}T00:00:00.000Z`,
            })),
          },
        ],
      }
    if (/\/movie\/\d+\/watch\/providers$/.test(path))
      return {
        results: onNetflix.has(film)
          ? {
              BR: {
                link: 'https://www.themoviedb.org/',
                flatrate: [NETFLIX],
              },
            }
          : {},
      }
    return { results: [NETFLIX] }
  }
  const tmdb: typeof globalThis.fetch = async (input) => {
    const { pathname } = new URL(new Request(input).url)
    if (/\/find\/|\/release_dates$/.test(pathname)) asked.push(pathname)
    if (pathname.endsWith('/release_dates')) {
      const act = meanwhile
      meanwhile = undefined
      await act?.()
      if ([...refused].some((film) => pathname.includes(`/${numberOf(film)}/`)))
        return Response.json({}, { status: 422 })
      if ([...down].some((film) => pathname.includes(`/${numberOf(film)}/`)))
        return Response.json({}, { status: 401 })
    }
    return Response.json(answer(pathname), { status })
  }
  const send: NotificationSend = (notification) => {
    got.push(notification)
    return Promise.resolve('sent')
  }
  const keep = Logger.make(({ message }) => void log.push(String(message)))
  const on = <A, E>(
    day: string,
    action: Effect.Effect<A, E, EngineServices | Run>,
    { key = 'key', as }: { key?: string | null; as?: RunOptions } = {},
  ) =>
    f.ok(
      action.pipe(
        Effect.provideService(Fetch, tmdb),
        Effect.provide(Logger.layer([keep])),
      ),
      { FILMES_HOJE: day, FILMES_TMDB_CHAVE: key ?? undefined },
      as,
    )

  for (const person of people)
    await f.ok(subscribePush(person, browserOf(person)))
  return {
    f,
    asked,
    log,
    got,
    onNetflix,
    refused,
    unknown,
    down,
    on,
    /** What happens while TMDB answers about the next film. */
    whileAsking: (act: () => Promise<unknown>) => void (meanwhile = act),
    opens: (film: string, ...when: Dates) => void dates.set(film, when),
    adds: (day: string, film: string, person = 'iara') =>
      on(day, watchlistAdd({ person, film })),
    tmdbAnswers: (code: number) => void (status = code),
    /** Who heard what on `day`'s run. */
    run: async (day: string, key: string | null = 'key') => {
      got.length = 0
      asked.length = 0
      await on(day, sendDueNotifications(send), { key })
      return got.map(({ kind, person, title, body }) =>
        kind === 'release'
          ? `${person}: ${title}: ${body.split('. ')[0]}`
          : `${person}: ${title}`,
      )
    },
  }
}

/** The first run of all, long before: from then on the runs are ordinary. */
const started = async (f: Fixture, ...people: ReadonlyArray<string>) => {
  const s = await setUp(f, ...people)
  await s.run('2026-11-01')
  return s
}

test('she hears on the day it opens in the cinemas and on the day it is out on digital', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(
    LINHA,
    [1, '2026-11-15'],
    [CINEMA, '2026-11-20'],
    [DIGITAL, '2026-12-20'],
  )
  await s.adds('2026-11-10', LINHA)

  // The premiere, on the 15th, opens it to nobody.
  for (const day of ['2026-11-10', '2026-11-15', '2026-11-19'])
    expect(await s.run(day)).toEqual([])
  await s.run('2026-11-20')
  expect(s.got).toEqual([
    {
      kind: 'release',
      session: null,
      film: LINHA,
      person: 'iara',
      title: 'Linha Cruzada',
      body: 'Estreia hoje nos cinemas. Está na sua lista',
      target: 'film',
      tag: `release:cinema:${LINHA}`,
    },
  ])
  for (const day of ['2026-11-21', '2026-12-19'])
    expect(await s.run(day)).toEqual([])
  expect(await s.run('2026-12-20')).toEqual([
    'iara: Linha Cruzada: Sai hoje em digital',
  ])
  expect(await s.run('2026-12-21')).toEqual([])
})

test('each who wants it hears, and only them', async () => {
  const s = await started(useFixture(), 'iara', 'teo', 'vera')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  await s.adds('2026-11-12', LINHA, 'teo')

  expect(await s.run('2026-11-20')).toEqual([
    'iara: Linha Cruzada: Estreia hoje nos cinemas',
    'teo: Linha Cruzada: Estreia hoje nos cinemas',
  ])
})

test('a date that moves after she was told tells her nothing more', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'], [DIGITAL, '2026-11-25'])
  await s.adds('2026-11-10', LINHA)
  expect(await s.run('2026-11-20')).toHaveLength(1)
  expect(await s.run('2026-11-25')).toHaveLength(1)

  s.opens(LINHA, [CINEMA, '2026-12-03'], [DIGITAL, '2026-12-10'])
  for (const day of ['2026-11-28', '2026-12-03', '2026-12-04', '2026-12-10'])
    expect(await s.run(day)).toEqual([])
})

test('a date put off since it was cached is found before the Aviso goes', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-18', LINHA)
  await s.run('2026-11-18')

  // The cache still says the 20th.
  s.opens(LINHA, [CINEMA, '2026-11-27'])
  expect(await s.run('2026-11-20')).toEqual([])
  expect(s.asked).toHaveLength(1)
  expect(await s.run('2026-11-27')).toEqual([
    'iara: Linha Cruzada: Estreia hoje nos cinemas',
  ])
})

test('a date brought forward since it was cached is found in time', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2027-02-18'])
  await s.adds('2026-11-18', LINHA)
  await s.run('2026-11-18')

  s.opens(LINHA, [CINEMA, '2026-11-19'])
  await s.run('2026-11-19')
  await s.run('2026-11-20')
  await s.run('2026-11-21')
  expect(s.got).toMatchObject([
    {
      title: 'Linha Cruzada',
      body: 'Nos cinemas desde 19 nov. Está na sua lista',
    },
  ])
})

test('the first run ever tells of nothing already out, that day nor later', async () => {
  const s = await setUp(useFixture(), 'iara', 'teo')
  // On the lists long before the Avisos existed.
  s.opens(LINHA, [CINEMA, '2026-11-20'], [DIGITAL, '2026-12-01'])
  s.opens(SAL, [CINEMA, '2026-11-18'], [DIGITAL, '2026-11-19'])
  for (const person of ['iara', 'teo'])
    for (const film of [LINHA, SAL]) await s.adds('2026-10-01', film, person)

  for (const day of ['2026-11-20', '2026-11-21', '2026-11-24', '2026-11-30'])
    expect(await s.run(day)).toEqual([])
  // What opens after it is told as ever.
  expect(await s.run('2026-12-01')).toEqual([
    'iara: Linha Cruzada: Sai hoje em digital',
    'teo: Linha Cruzada: Sai hoje em digital',
  ])
})

test('a first run that TMDB does not answer is still the first', async () => {
  const s = await setUp(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-10-01', LINHA)
  s.tmdbAnswers(401)
  expect(await s.run('2026-11-20')).toEqual([])
  s.tmdbAnswers(200)
  expect(await s.run('2026-11-21')).toEqual([])
})

test('whoever gets her first browser later is told of nothing already out', async () => {
  const s = await started(useFixture())
  s.opens(LINHA, [CINEMA, '2026-11-18'], [DIGITAL, '2026-11-30'])
  await s.adds('2026-10-01', LINHA)
  for (const day of ['2026-11-18', '2026-11-19']) await s.run(day)
  await s.f.ok(
    subscribePush('iara', {
      endpoint: 'https://push/iara',
      keys: { p256dh: 'key', auth: 'auth' },
      device: 'Chrome no Android',
    }),
  )

  expect(await s.run('2026-11-20')).toEqual([])
  expect(await s.run('2026-11-30')).toHaveLength(1)
})

test('a film out when she put it on the list says nothing, on that very day too', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-19'])
  s.opens(SAL, [CINEMA, '2026-11-20'])
  await s.run('2026-11-19')
  await s.adds('2026-11-20', LINHA)
  await s.adds('2026-11-20', SAL)

  for (const day of ['2026-11-20', '2026-11-21', '2026-11-22'])
    expect(await s.run(day)).toEqual([])
})

test('an import of an old list, whose dates are old, says nothing of what is out', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-19'])
  await s.run('2026-11-19')
  await s.on(
    '2026-11-20',
    importImdb({
      person: 'iara',
      original: 'WATCHLIST.csv',
      content: new TextEncoder().encode(
        `Position,Const,Created,Title\n1,${LINHA},2026-10-01,Filme\n`,
      ),
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
  )

  expect(await s.run('2026-11-20')).toEqual([])
  expect(await s.run('2026-11-21')).toEqual([])
})

test('a film she has seen or taken off the list says nothing', async () => {
  const s = await started(useFixture(), 'iara')
  for (const film of [LINHA, SAL]) {
    s.opens(film, [CINEMA, '2026-11-20'])
    await s.adds('2026-11-10', film)
  }
  await s.run('2026-11-10')
  await s.on('2026-11-19', personSeen({ person: 'iara', film: LINHA }))
  await s.on('2026-11-19', watchlistRemove({ person: 'iara', film: SAL }))

  expect(await s.run('2026-11-20')).toEqual([])
  expect(s.asked).toEqual([])
})

test('a film told of, taken off and put back is not told of again', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  expect(await s.run('2026-11-20')).toHaveLength(1)
  await s.on('2026-11-21', watchlistRemove({ person: 'iara', film: LINHA }))
  await s.run('2026-11-21')

  await s.adds('2026-11-22', LINHA)
  s.opens(LINHA, [CINEMA, '2026-11-24'])
  for (const day of ['2026-11-22', '2026-11-24', '2026-11-25'])
    expect(await s.run(day)).toEqual([])
})

test('after the Chegou of a film, its digital release says nothing', async () => {
  const s = await setUp(useFixture(), 'iara')
  await s.on(
    '2026-11-01',
    setHouseholdServices({ household: 'casa-do-bruno', services: [8] }),
    { as: { owner: 'bruno' } },
  )
  s.opens(SAL, [DIGITAL, '2026-11-20'])
  s.opens(LINHA, [DIGITAL, '2026-11-20'])
  await s.adds('2026-11-02', SAL)
  await s.adds('2026-11-02', LINHA)
  await s.run('2026-11-02')

  // Found on the Serviço the same day it is out on digital.
  s.onNetflix.add(SAL)
  expect(await s.run('2026-11-20')).toEqual([
    `iara: ${TITLES[SAL]} chegou na Netflix`,
    `iara: ${TITLES[LINHA]}: Sai hoje em digital`,
  ])
  expect(await s.run('2026-11-21')).toEqual([])
})

test('a run that missed the day still tells, up to three days late', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  s.opens(SAL, [CINEMA, '2026-11-19'])
  await s.adds('2026-11-10', LINHA)
  await s.adds('2026-11-10', SAL)
  await s.run('2026-11-18')

  await s.run('2026-11-23')
  expect(s.got).toMatchObject([
    {
      title: 'Linha Cruzada',
      body: 'Nos cinemas desde 20 nov. Está na sua lista',
    },
  ])
  expect(await s.run('2026-11-24')).toEqual([])
})

test('a late digital release says the day in the body', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [DIGITAL, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  await s.run('2026-11-18')

  await s.run('2026-11-22')
  expect(s.got).toMatchObject([
    {
      title: 'Linha Cruzada',
      body: 'Em digital desde 20 nov. Está na sua lista',
      tag: `release:digital:${LINHA}`,
    },
  ])
})

test('what she was told goes with her Conta', async () => {
  const f = useFixture()
  const { account, person, as } = await signUp(f, 'sub-ana', 'Ana')
  const s = await started(f, person)
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA, person)
  expect(await s.run('2026-11-20')).toHaveLength(1)
  const path = `release-notices/${person}.json`
  expect(f.docs.read(path)).toContain('"cinema": "2026-11-20"')

  await f.ok(deleteMyAccount({ confirm: person }), {}, { ...as, account })
  expect(f.docs.exists(path)).toBe(false)
})

test('two runs on a day tell once', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)

  expect(await s.run('2026-11-20')).toHaveLength(1)
  expect(await s.run('2026-11-20')).toEqual([])
  // Not only because the day was taken: the kind remembers by itself.
  expect(await s.on('2026-11-20', dueNotifications('release'))).toEqual([])
})

test('two runs at the same time tell once', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)

  const both = await Promise.all([
    s.on('2026-11-20', dueNotifications('release')),
    s.on('2026-11-20', dueNotifications('release')),
  ])
  expect(both.flat()).toHaveLength(1)
})

test('without the TMDB key nothing goes out, and the log says why', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  // Its date is in the cache.
  await s.run('2026-11-18')

  expect(await s.run('2026-11-20', null)).toEqual([])
  expect(s.asked).toEqual([])
  expect(s.log.join('\n')).toContain(
    'release skipped, FILMES_TMDB_CHAVE is not set',
  )
  // The key is back in time.
  expect(await s.run('2026-11-21')).toHaveLength(1)
})

test('when TMDB does not answer a date it gave before is not trusted', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  await s.run('2026-11-18')

  s.tmdbAnswers(401)
  expect(await s.run('2026-11-20')).toEqual([])
  expect(s.log.join('\n')).toMatch(/release passed over .*HTTP 401/)
  s.tmdbAnswers(200)
  expect(await s.run('2026-11-21')).toEqual([
    'iara: Linha Cruzada: Nos cinemas desde 20 nov',
  ])
})

test('a browser that refuses this kind alone gets nothing, and TMDB is not asked', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'], [DIGITAL, '2026-12-20'])
  await s.adds('2026-11-10', LINHA)
  const others = ['reminder', 'invite', 'arrival', 'newcomer']
  await s.f.ok(setPushKinds('iara', 'https://push/iara', others))

  expect(await s.run('2026-11-20')).toEqual([])
  expect(s.asked).toEqual([])
  // On again, she hears of what opens from then on.
  await s.f.ok(setPushKinds('iara', 'https://push/iara', null))
  expect(await s.run('2026-12-10')).toEqual([])
  expect(await s.run('2026-12-20')).toHaveLength(1)
})

test('a day asks TMDB about 100 films at most, those about to open first', async () => {
  const s = await started(useFixture(), 'iara')
  const films = Array.from({ length: 130 }, (_, n) => `tt${9400000 + n}`)
  {
    using db = new DatabaseSync(s.f.database)
    const add = db.prepare(
      `INSERT INTO filmes (id, titulo, ano, votos, kind, chave_titulo)
       VALUES (?, ?, 2026, 10, 'film', ?)`,
    )
    for (const film of films) add.run(film, `Filme ${film}`, `filme ${film}`)
  }
  await s.on(
    '2026-11-10',
    importImdb({
      person: 'iara',
      original: 'WATCHLIST.csv',
      content: new TextEncoder().encode(
        `Position,Const,Created,Title\n${films
          .map((film, n) => `${n + 1},${film},2026-11-10,Filme`)
          .join('\n')}\n`,
      ),
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
  )
  const last = films.at(-1)!
  s.opens(last, [CINEMA, '2026-11-14'])

  // The first time a film costs two requests: its TMDB id, then its dates.
  await s.run('2026-11-10')
  expect(s.asked).toHaveLength(200)
  await s.run('2026-11-11')
  expect(s.asked).toHaveLength(60)
  await s.run('2026-11-12')
  expect(s.asked).toEqual([])
  await s.run('2026-11-13')
  expect(s.asked).toHaveLength(100)
  // 30 are to be asked again, and one more is due: it goes first.
  expect(await s.run('2026-11-14')).toEqual([
    `iara: Filme ${last}: Estreia hoje nos cinemas`,
  ])
  expect(s.asked[0]).toContain('9400129')
  expect(s.asked).toHaveLength(31)
})

test('whoever deletes her Conta while TMDB answers leaves no file behind', async () => {
  const f = useFixture()
  const { account, person, as } = await signUp(f, 'sub-ana', 'Ana')
  const s = await started(f, person)
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA, person)
  s.whileAsking(() =>
    f.ok(deleteMyAccount({ confirm: person }), {}, { ...as, account }),
  )

  expect(await s.run('2026-11-20')).toEqual([])
  expect(f.docs.exists(`release-notices/${person}.json`)).toBe(false)
})

test('a film seen or taken off the list while TMDB answers says nothing', async () => {
  const s = await started(useFixture(), 'iara')
  for (const film of [LINHA, SAL]) {
    s.opens(film, [CINEMA, '2026-11-20'])
    await s.adds('2026-11-10', film)
  }
  s.whileAsking(async () => {
    await s.on('2026-11-20', personSeen({ person: 'iara', film: LINHA }))
    await s.on('2026-11-20', watchlistRemove({ person: 'iara', film: SAL }))
  })

  expect(await s.run('2026-11-20')).toEqual([])
  expect(await s.run('2026-11-21')).toEqual([])
})

test('a Chegou while TMDB answers silences the film', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [DIGITAL, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  const casa = 'households/casa-do-bruno.md'
  s.whileAsking(async () =>
    s.f.docs.write(
      casa,
      s.f.docs
        .read(casa)
        .replace('\n---\n', `\narrivals: {${LINHA}: 2026-11-20}\n---\n`),
    ),
  )

  expect(await s.run('2026-11-20')).toEqual([])
  expect(await s.run('2026-11-21')).toEqual([])
})

test('a kind turned off while TMDB answers settles nothing: on again, she hears', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA)
  await s.run('2026-11-10')
  const takes = (kinds: string[] | null) =>
    s.f.ok(setPushKinds('iara', 'https://push/iara', kinds))
  s.whileAsking(() => takes(['reminder']))

  expect(await s.run('2026-11-20')).toEqual([])
  await takes(null)
  expect(await s.run('2026-11-21')).toEqual([
    'iara: Linha Cruzada: Nos cinemas desde 20 nov',
  ])
})

test('a file that cannot be read silences its Pessoa alone, and is logged', async () => {
  const s = await started(useFixture(), 'iara', 'teo', 'vera')
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  for (const person of ['iara', 'teo', 'vera'])
    await s.adds('2026-11-10', LINHA, person)
  s.f.docs.write('release-notices/iara.json', '{"tt1": ')
  s.f.docs.write('push/vera.json', '{"half": ')

  expect(await s.run('2026-11-20')).toEqual([
    'teo: Linha Cruzada: Estreia hoje nos cinemas',
  ])
  const log = s.log.join('\n')
  expect(log).toContain('release skipped iara, her notices cannot be read')
  expect(log).toContain('release skipped vera, her browsers cannot be read')
  // What it says is for whoever mends it.
  expect(s.f.docs.read('release-notices/iara.json')).toBe('{"tt1": ')
})

/** The Casa of iara and teo, with a line no Casa may have. */
const BROKEN = 'casa-do-bruno'
const breakCasa = (f: Fixture, slug = BROKEN) => {
  const path = `households/${slug}.md`
  const before = f.docs.read(path)!
  f.docs.write(path, before.replace(/^members: .*$/m, 'members: "iara, teo"'))
  return () => f.docs.write(path, before)
}

test('a Casa that cannot be read is skipped and logged, and the others hear every kind (#4246)', async () => {
  const s = await setUp(useFixture(), 'iara')
  // Bruno's other Casa reads well; Vera, who has a Conta, is in it.
  const as = { owner: 'bruno' }
  await signUp(s.f, 'bruno', 'Bruno')
  await signUp(s.f, 'vera', 'Vera')
  const { household } = await s.f.ok(
    createHousehold({ name: 'Praia', members: ['vera'] }),
    {},
    as,
  )
  await s.on('2026-11-01', setHouseholdServices({ household, services: [8] }), {
    as,
  })
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  for (const person of ['iara', 'vera'])
    await s.adds('2026-11-02', LINHA, person)
  await s.adds('2026-11-02', SAL, 'vera')
  await s.run('2026-11-02')
  // Her browser came after that run, so nobody told her of the Casa yet.
  await s.f.ok(subscribePush('vera', browserOf('vera')))
  s.onNetflix.add(SAL)
  const mend = breakCasa(s.f)

  expect((await s.run('2026-11-20')).toSorted()).toEqual([
    'vera: Bruno pôs você na Casa "Praia"',
    'vera: Linha Cruzada: Estreia hoje nos cinemas',
    'vera: Sal e Ferrugem chegou na Netflix',
  ])
  const log = s.log.filter((line) => line.includes(BROKEN))
  expect(log).toHaveLength(3)
  expect(log.join()).toContain('invalid_data')
  expect(log.join()).not.toContain('iara')

  // Read again, its people hear what waited, and nobody hears twice.
  mend()
  expect(await s.run('2026-11-21')).toEqual([
    'iara: Linha Cruzada: Nos cinemas desde 20 nov',
  ])
  expect(await s.run('2026-11-22')).toEqual([])
})

test('a Chegou of a Casa that cannot be read now is not told again as a release', async () => {
  const s = await setUp(useFixture(), 'iara')
  await s.on(
    '2026-11-01',
    setHouseholdServices({ household: BROKEN, services: [8] }),
    { as: { owner: 'bruno' } },
  )
  s.opens(SAL, [DIGITAL, '2026-11-20'])
  await s.adds('2026-11-02', SAL)
  await s.run('2026-11-02')
  s.onNetflix.add(SAL)
  expect(await s.run('2026-11-19')).toEqual([
    'iara: Sal e Ferrugem chegou na Netflix',
  ])

  const mend = breakCasa(s.f)
  expect(await s.run('2026-11-20')).toEqual([])
  mend()
  expect(await s.run('2026-11-21')).toEqual([])
})

test("a Casa whose record of the services' films cannot be read holds back no other", async () => {
  const s = await started(useFixture(), 'iara', 'vera')
  await s.on(
    '2026-11-01',
    setHouseholdServices({ household: BROKEN, services: [8] }),
    { as: { owner: 'bruno' } },
  )
  s.opens(LINHA, [CINEMA, '2026-11-20'])
  await s.adds('2026-11-10', LINHA, 'vera')
  s.f.docs.write(`household-offers/${BROKEN}.json`, '{"tt1": ')

  expect(await s.run('2026-11-20')).toEqual([
    'vera: Linha Cruzada: Estreia hoje nos cinemas',
  ])
  const log = s.log.filter((line) => line.includes(BROKEN)).join()
  expect(log).toContain('arrival skipped Casa')
  expect(log).not.toContain('tt1')
})

test('a film TMDB refuses does not hold back the others', async () => {
  const s = await started(useFixture(), 'iara')
  for (const film of [LINHA, SAL]) {
    s.opens(film, [CINEMA, '2026-11-21'])
    await s.adds('2026-11-10', film)
  }
  s.refused.add(SAL)

  expect(await s.run('2026-11-21')).toEqual([
    'iara: Linha Cruzada: Estreia hoje nos cinemas',
  ])
  expect(s.asked[1]).toContain(`/${numberOf(SAL)}/`)
  expect(s.log.join('\n')).toMatch(/release passed over tt9000105.*HTTP 422/)
})

test('a TMDB that is down is asked about three films, not about all', async () => {
  const s = await started(useFixture(), 'iara')
  const films = ['tt9000101', 'tt9000102', 'tt9000103', LINHA, SAL]
  {
    using db = new DatabaseSync(s.f.database)
    for (const film of films)
      db.prepare('UPDATE filmes SET ano = 2026 WHERE id = ?').run(film)
  }
  for (const film of films) await s.adds('2026-11-10', film)
  s.tmdbAnswers(401)

  expect(await s.run('2026-11-20')).toEqual([])
  expect(s.asked).toHaveLength(3)
  expect(s.log.join('\n')).toContain('release stopped, TMDB is down')
})

test('a film TMDB did not know is asked about again three days later', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-14'])
  await s.adds('2026-11-10', LINHA)
  s.unknown.add(LINHA)
  await s.run('2026-11-10')
  expect(s.asked).toHaveLength(1)

  s.unknown.delete(LINHA)
  await s.run('2026-11-12')
  expect(s.asked).toEqual([])
  await s.run('2026-11-13')
  expect(s.asked).toHaveLength(2)
  expect(await s.run('2026-11-14')).toEqual([
    'iara: Linha Cruzada: Estreia hoje nos cinemas',
  ])
})

test('a film taken off and put back between two runs counts from its return', async () => {
  const s = await started(useFixture(), 'iara')
  s.opens(LINHA, [CINEMA, '2026-11-19'])
  await s.adds('2026-11-10', LINHA)
  await s.run('2026-11-18')
  await s.on('2026-11-20', watchlistRemove({ person: 'iara', film: LINHA }))
  await s.adds('2026-11-20', LINHA)

  expect(await s.run('2026-11-20')).toEqual([])
  expect(await s.run('2026-11-21')).toEqual([])
})

/** Her Simkl list as a backup without days gives it: each import has the
 * whole list, and is a new file. */
const simklList = (...films: ReadonlyArray<string>) =>
  Effect.asVoid(
    importSimkl({
      person: 'iara',
      original: 'SimklBackup.json',
      content: new TextEncoder().encode(
        JSON.stringify({
          movies: films.map((film) => ({
            status: 'plantowatch',
            movie: { title: TITLES[film], year: 2026, ids: { imdb: film } },
          })),
        }),
      ),
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
  )

/** The same list as a spreadsheet without a date column. */
const csvList = (...films: ReadonlyArray<string>) =>
  Effect.asVoid(
    importMappedCsv({
      person: 'iara',
      original: 'lista.csv',
      content: new TextEncoder().encode(`id\n${films.join('\n')}\n`),
      mapping: { kind: 'watchlist', imdb: 'id' },
      author: { name: 'Dono', email: 'dono@example.org' },
    }),
  )

test.each([
  ['Simkl', simklList],
  ['CSV', csvList],
])(
  'a list without days imported again (%s) keeps the day each film went on it',
  async (_, list) => {
    const s = await started(useFixture(), 'iara')
    s.opens(LINHA, [CINEMA, '2026-11-20'])
    s.opens(SAL, [CINEMA, '2026-11-20'])
    await s.on('2026-11-10', list(LINHA))
    await s.run('2026-11-10')
    // Sal e Ferrugem is new to the list on the day it opens.
    await s.on('2026-11-20', list(LINHA, SAL))

    expect(await s.run('2026-11-20')).toEqual([
      'iara: Linha Cruzada: Estreia hoje nos cinemas',
    ])
    expect(await s.run('2026-11-21')).toEqual([])
  },
)

test.each([
  ['Simkl', simklList],
  ['CSV', csvList],
])(
  'a film that left a list without days (%s) counts from its return',
  async (_, list) => {
    const s = await started(useFixture(), 'iara')
    s.opens(LINHA, [CINEMA, '2026-11-19'])
    await s.on('2026-11-10', list(LINHA, SAL))
    await s.run('2026-11-10')
    await s.on('2026-11-19', list(SAL))
    await s.on('2026-11-20', list(LINHA, SAL))

    expect(await s.run('2026-11-20')).toEqual([])
    expect(await s.run('2026-11-21')).toEqual([])
  },
)

test('three films TMDB never answers for do not hide the ones behind them', async () => {
  const s = await started(useFixture(), 'iara')
  const silent = ['tt9000102', 'tt9000103', 'tt9000104']
  {
    using db = new DatabaseSync(s.f.database)
    for (const film of silent)
      db.prepare('UPDATE filmes SET ano = 2026 WHERE id = ?').run(film)
  }
  for (const film of [...silent, LINHA]) {
    await s.adds('2026-11-10', film)
    s.down.add(film)
  }
  s.down.delete(LINHA)
  s.opens(LINHA, [CINEMA, '2026-11-15'])
  for (const day of ['11', '12', '13', '14']) await s.run(`2026-11-${day}`)

  expect(await s.run('2026-11-15')).toEqual([
    'iara: Linha Cruzada: Estreia hoje nos cinemas',
  ])
})
