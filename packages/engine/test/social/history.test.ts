// The Histórico (#1741, map #1740): every watch of a Pessoa with its day,
// from every source, newest first, through the visibility rule.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  history,
  importLetterboxd,
  importTrakt,
  makeEngine,
  personCreate,
  personRate,
  recommendSession,
  recordFeedback,
  setProfilePublic,
  setShowHistory,
  signIn,
  type HistoryItem,
  type RunOptions,
  type TraktConnection,
  type Vars,
  personEdit,
  personSeen,
  personStats,
  comment,
  deleteMyAccount,
  feed,
  flag,
  follow,
  heart,
  hide,
  historyDay,
  importDayTarget,
  socialCounts,
  historyWatch,
  sessionWatchPrivacy,
} from '../../src/index.ts'
import { watch } from './watch.ts'
import {
  ROOT,
  useFixture,
  type Fixture,
  doc,
  FIXTURE_TODAY,
  onSqlite,
} from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

const DIARY_HEADER =
  'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

/** Olga's export: a diary with Watched Dates and a Rewatch, the same film twice on a day, and films only in watched.csv. */
const olgaExport = () =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        '2024-01-10,O Farol de Areia,2012,https://boxd.it/w1\n' +
        '2024-03-12,Cidade de Vidro,2019,https://boxd.it/w2\n',
    ],
    [
      'diary.csv',
      DIARY_HEADER +
        '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2024-01-10\n' +
        '2024-03-06,O Farol de Areia,2012,https://boxd.it/d2,,,,2024-03-05\n' +
        '2024-02-12,Maré Baixa,2015,https://boxd.it/d3,2,Yes,,2024-02-11\n' +
        '2024-04-13,Rio Abaixo,2014,https://boxd.it/d4,,,,2024-04-13\n' +
        '2024-04-14,Rio Abaixo,2014,https://boxd.it/d5,4,,,2024-04-13\n',
    ],
  ])

const withOlga = async (fixture: Fixture) => {
  await fixture.ok(personCreate({ name: 'Olga' }))
  await fixture.ok(
    importLetterboxd({
      person: 'olga',
      original: 'letterboxd-olga.zip',
      content: olgaExport(),
      author: AUTHOR,
    }),
    TMDB_ON,
  )
}

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

/** Beto rated a film on Dar notas, wrote a public Diário entry with a Resenha and a private one. */
const withBeto = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(
    personRate({ person: 'beto', ratings: [{ film: 'tt9000101', rating: 9 }] }),
    { FILMES_HOJE: '2026-11-10' },
    beto.as,
  )
  const open = await fixture.ok(
    watch(beto.person, {
      film: 'tt9000401',
      watched: '2026-11-15',
      rating: 8,
      text: 'Lindo até o fim.',
      spoiler: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000501', rating: 2, private: true }),
    {},
    beto.as,
  )
  return { ana, beto, open }
}

const shape = (item: HistoryItem) => [
  item.title,
  item.day,
  item.rating,
  item.rewatch,
]

test('a Letterboxd export is one watch per film and day, newest first, with the Nota and the Reprise; the undated film comes last', async () => {
  const fixture = useFixture()
  await withOlga(fixture)

  const page = await fixture.ok(history({ person: 'olga', viewer: 'olga' }))

  expect(page.items.map(shape)).toEqual([
    ['Rio Abaixo', '2024-04-13', 8, false],
    ['O Farol de Areia', '2024-03-05', null, true],
    ['Maré Baixa', '2024-02-11', 4, true],
    ['O Farol de Areia', '2024-01-10', 9, false],
    ['Cidade de Vidro', null, null, false],
  ])
  expect(page.total).toBe(5)
  expect(page.next).toBeNull()
  expect(page.items[4]).toMatchObject({ recorded: '2024-03-12' })
  for (const item of page.items)
    expect(item).toMatchObject({
      source: { kind: 'letterboxd', session: null },
      editable: false,
      visibility: 'public',
      text: null,
      spoiler: false,
      kind: 'film',
    })
})

test('the cursor walks the whole Histórico in a total order', async () => {
  const fixture = useFixture()
  await withOlga(fixture)
  const all = await fixture.ok(history({ person: 'olga', viewer: 'olga' }))

  const seen: HistoryItem[] = []
  let before: string | undefined
  for (;;) {
    const page = await fixture.ok(
      history({ person: 'olga', viewer: 'olga', before, limit: 2 }),
    )
    expect(page.total).toBe(5)
    seen.push(...page.items)
    if (page.next === null) break
    before = page.next
  }

  expect(seen.map((item) => item.id)).toEqual(all.items.map((i) => i.id))
  expect(new Set(seen.map((item) => item.id)).size).toBe(5)
})

test('a page size outside 1 to 100 is invalid_usage', async () => {
  const fixture = useFixture()
  for (const limit of [0, 101, 1.5])
    expect(
      (await fixture.run(history({ person: 'bruno', viewer: 'bruno', limit })))
        .output,
    ).toMatchObject({
      error: { code: 'invalid_usage' },
    })
})

test('her app watches are hers to edit; one has its text and spoiler, the private one is only hers', async () => {
  const fixture = useFixture()
  const { open } = await withBeto(fixture)

  const mine = await fixture.ok(history({ person: 'beto', viewer: 'beto' }))

  expect(
    mine.items.map((item) => [
      item.film,
      item.day,
      item.rating,
      item.source.kind,
      item.visibility,
      item.editable,
    ]),
  ).toEqual([
    ['tt9000501', '2026-11-20', 2, 'app', 'private', true],
    ['tt9000401', '2026-11-15', 8, 'app', 'public', true],
    // A Nota on Dar notas says no day: she does not remember it.
    ['tt9000101', null, 9, 'app', 'public', true],
  ])
  expect(mine.items[1]).toMatchObject({
    id: open.id,
    text: 'Lindo até o fim.',
    spoiler: true,
    recorded: '2026-11-20',
    target: open.target,
  })
  expect(mine.items[2]).toMatchObject({
    recorded: '2026-11-10',
    target: 'seen:beto.tt9000101',
  })
})

test('someone else sees her public watches, never the private one, and edits none', async () => {
  const fixture = useFixture()
  await withBeto(fixture)

  const theirs = await fixture.ok(history({ person: 'beto', viewer: 'ana' }))
  const nobody = await fixture.ok(history({ person: 'beto', viewer: null }))

  for (const page of [theirs, nobody]) {
    expect(page.items.map((item) => item.film)).toEqual([
      'tt9000401',
      'tt9000101',
    ])
    expect(page.total).toBe(2)
    expect(page.items.every((item) => !item.editable)).toBe(true)
  }
})

test('with "Mostrar meu Histórico no Perfil" off, the others see none of it, her Diário included; a closed Perfil is not_found', async () => {
  const fixture = useFixture()
  const { beto } = await withBeto(fixture)

  await fixture.ok(setShowHistory({ person: 'beto', show: false }), {}, beto.as)
  expect(await fixture.ok(history({ person: 'beto', viewer: 'ana' }))).toEqual({
    items: [],
    total: 0,
    counts: { films: 0, viewings: 0, shows: 0 },
    next: null,
  })
  expect(
    (await fixture.ok(history({ person: 'beto', viewer: 'beto' }))).total,
  ).toBe(3)

  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )
  expect(
    (await fixture.run(history({ person: 'beto', viewer: 'ana' }))).output,
  ).toMatchObject({ error: { code: 'not_found' } })
  expect(
    (await fixture.ok(history({ person: 'beto', viewer: 'beto' }))).total,
  ).toBe(3)
})

test('the switch of #1677 left off in her file keeps her Histórico hidden; turning it on again shows it', async () => {
  const fixture = useFixture()
  const { beto } = await withBeto(fixture)
  const file = fixture.docs.read('people/beto.md')
  fixture.docs.write(
    'people/beto.md',
    file.replace(/^---\n/, '---\nprofile:\n  show_watched: false\n'),
  )

  expect(
    (await fixture.ok(history({ person: 'beto', viewer: 'ana' }))).total,
  ).toBe(0)

  await fixture.ok(setShowHistory({ person: 'beto', show: true }), {}, beto.as)
  expect(fixture.docs.read('people/beto.md')).not.toContain('show_watched')
  expect(
    (await fixture.ok(history({ person: 'beto', viewer: 'ana' }))).total,
  ).toBe(2)

  await fixture.ok(setShowHistory({ person: 'beto', show: false }), {}, beto.as)
  expect(fixture.docs.read('people/beto.md')).toContain('show_history: false')
})

test("a Sessão's chosen film is a watch on the Sessão's day, with the Nota of that night", async () => {
  const fixture = useFixture()
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['dono', 'teo'] }),
    { FILMES_HOJE: '2026-11-20' },
  )
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: 'tt9000302',
      ratings: ['teo=7/10'],
    }),
    { FILMES_HOJE: '2026-11-21' },
  )

  const page = await fixture.ok(history({ person: 'teo', viewer: 'teo' }))
  const night = page.items.find((item) => item.film === 'tt9000302')

  expect(night).toMatchObject({
    day: '2026-11-20',
    rating: 7,
    source: { kind: 'session', session: session.id },
    // Only its "só eu" (map #1740).
    editable: true,
  })
})

test('a Trakt watch is hers to edit only while her Trakt is connected', async () => {
  const fixture = useFixture()
  const file = (name: string) =>
    readFileSync(join(ROOT, 'tests/fixture/trakt', name))
  await fixture.ok(
    importTrakt({
      person: 'teo',
      original: 'trakt.zip',
      content: zipOf([
        ['ratings-movies.json', file('ratings-movies.json')],
        ['watched-history-1.json', file('watched-history-1.json')],
      ]),
      author: AUTHOR,
    }),
  )
  const read = async (connected: boolean) => {
    const connection: TraktConnection = {
      clientId: 'fixture',
      accessToken: async () => null,
      connected: async (person) => connected && person === 'teo',
    }
    const engine = makeEngine(fixture.vars, { trakt: connection })
    try {
      const done = await engine.run(history({ person: 'teo', viewer: 'teo' }))
      if (done.exitCode !== 0) throw new Error(JSON.stringify(done.output))
      return done.output.items.filter((item) => item.source.kind === 'trakt')
    } finally {
      await engine.dispose()
    }
  }

  const on = await read(true)
  const off = await read(false)

  expect(on.length).toBeGreaterThan(0)
  expect(on).toContainEqual(
    expect.objectContaining({ title: 'O Farol de Areia', day: '2025-02-03' }),
  )
  expect(on.every((item) => item.editable)).toBe(true)
  expect(off.every((item) => !item.editable)).toBe(true)
})

// A watch given in the app (#1742, map #1740): the day she watched it, "o que achou" with its spoiler, "só eu" and "já tinha
// visto", each a watch of the Histórico, editable while keeping its id; and a Letterboxd review as the text of its watch.
describe('a watch given in the app', () => {
  const FAROL = 'tt9000101'
  const CASA_CHEIA = 'tt9000602'
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  const mine = (fixture: Fixture, person: string) =>
    fixture.ok(history({ person, viewer: person }))

  test('a Nota given with the day, what she thought and a spoiler is a watch of that day in the Histórico', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

    const given = await fixture.ok(
      personSeen({
        person: 'ana',
        film: FAROL,
        rating: '8/10',
        source: 'página do filme',
        watched: '2026-11-15',
        text: 'Lindo.\nO fim, "uau" · de novo.',
        spoiler: true,
      }),
    )

    expect(given.seen).toMatchObject({
      watched: '2026-11-15',
      text: 'Lindo.\nO fim, "uau" · de novo.',
      spoiler: true,
    })
    const [watch] = (await mine(fixture, 'ana')).items
    expect(watch).toMatchObject({
      id: given.seen.factId,
      film: FAROL,
      day: '2026-11-15',
      recorded: FIXTURE_TODAY,
      rating: 8,
      text: 'Lindo.\nO fim, "uau" · de novo.',
      spoiler: true,
      rewatch: false,
      visibility: 'public',
      editable: true,
      source: { kind: 'app', name: 'página do filme' },
    })
  })

  test('today is the day when she says so; "não lembro" is a watch without a day', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

    await fixture.ok(
      personSeen({
        person: 'ana',
        film: FAROL,
        rating: '7/10',
        watched: 'today',
      }),
    )
    await fixture.ok(
      personSeen({ person: 'ana', film: CASA_CHEIA, watched: null }),
    )

    expect(
      (await mine(fixture, 'ana')).items.map((item) => [item.film, item.day]),
    ).toEqual([
      [FAROL, FIXTURE_TODAY],
      [CASA_CHEIA, null],
    ])
  })

  test('"já tinha visto" makes her first watch in the app a Reprise', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

    await fixture.ok(
      personSeen({
        person: 'ana',
        film: FAROL,
        watched: '2026-11-10',
        rewatch: true,
      }),
    )

    expect((await mine(fixture, 'ana')).items[0]).toMatchObject({
      day: '2026-11-10',
      rewatch: true,
    })
  })

  test('a day still to come or a text over 20.000 letters is refused', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))

    for (const extra of [
      { watched: '2026-11-21' },
      { watched: '21/11/2026' },
      { text: 'a'.repeat(20_001) },
    ])
      expect(
        (
          await fixture.run(
            personSeen({ person: 'ana', film: FAROL, ...extra }),
          )
        ).output,
      ).toMatchObject({
        error: { code: 'invalid_usage' },
      })
  })

  test('editing the day, the text and "só eu" keeps the id; the private watch is only hers', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    const given = await fixture.ok(
      personSeen({
        person: ana.person,
        film: FAROL,
        rating: '9/10',
        watched: '2026-11-15',
        text: 'Bom.',
      }),
      {},
      ana.as,
    )

    const edited = await fixture.ok(
      personEdit({
        person: ana.person,
        kind: 'seen',
        id: given.seen.factId,
        watched: '2026-11-01',
        text: 'Muito bom.',
        spoiler: true,
        private: true,
      }),
      {},
      ana.as,
    )

    expect(edited.edited.factId).toBe(given.seen.factId)
    expect((await mine(fixture, ana.person)).items).toEqual([
      expect.objectContaining({
        id: given.seen.factId,
        day: '2026-11-01',
        rating: 9,
        text: 'Muito bom.',
        spoiler: true,
        visibility: 'private',
      }),
    ])
    expect(
      (await fixture.ok(history({ person: ana.person, viewer: 'beto' }))).items,
    ).toEqual([])
    expect(fixture.docs.read(doc('people', `${ana.person}.md`))).toContain(
      '· nota 4,5 · visto em 2026-11-01 · só eu · spoiler · achou "Muito bom."',
    )

    await fixture.ok(
      personEdit({
        person: ana.person,
        kind: 'seen',
        id: given.seen.factId,
        watched: null,
        text: null,
        private: false,
      }),
      {},
      ana.as,
    )
    expect((await mine(fixture, ana.person)).items[0]).toMatchObject({
      id: given.seen.factId,
      day: null,
      text: null,
      spoiler: false,
      visibility: 'public',
    })
  })

  test('a "só eu" watch stays out of her public Estatísticas', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Ana', slug: 'ana' }))
    await fixture.ok(
      personSeen({
        person: 'ana',
        film: FAROL,
        rating: '8/10',
        watched: '2026-11-15',
        private: true,
      }),
    )

    const stats = (audience: 'self' | 'public') =>
      fixture.ok(personStats({ person: 'ana', period: 'all', audience }))

    expect((await stats('self')).totals.films).toBe(1)
    expect((await stats('public')).totals.films).toBe(0)
  })

  test('a Letterboxd review is the text of its watch', async () => {
    const fixture = useFixture()
    await fixture.ok(personCreate({ name: 'Olga' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: zipOf([
          [
            'reviews.csv',
            'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n' +
              '2024-01-11,O Farol de Areia,2012,https://boxd.it/r1,4.5,,"Que mar, que luz.",praia,2024-01-10\n',
          ],
        ]),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    expect((await mine(fixture, 'olga')).items).toEqual([
      expect.objectContaining({
        title: 'O Farol de Areia',
        day: '2024-01-10',
        rating: 9,
        text: 'Que mar, que luz.',
        spoiler: false,
        editable: false,
      }),
    ])
  })
})

// An import's day in the Histórico (#1747, map #1740): the watches one import brought for one day are one item of the Feed
// ("Olga viu 3 filmes em 12 mar 2023"), with its own target, `imports:<slug>.<kind>.<day>`, and its own page (`historyDay`).
// It takes Curtidas, comments, Denúncia and Oculto like a watch; with her Histórico off the Perfil, none of it shows.
describe('an import day', () => {
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  /** A new Conta and her own Pessoa. */
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  /** `ok`, or the error's code and, when it has one, its reason. */
  const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
    const done = await outcome
    if (done.exitCode === 0) return 'ok'
    const { code, reason } = done.output.error
    return reason === undefined ? code : `${code}/${reason}`
  }

  const DIARY_HEADER =
    'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

  /** Olga's Letterboxd: three films on 12 mar 2023, one on the 10th. */
  const olgaExport = () =>
    zipOf([
      [
        'diary.csv',
        DIARY_HEADER +
          '2023-03-12,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2023-03-12\n' +
          '2023-03-12,Maré Baixa,2015,https://boxd.it/d2,,,,2023-03-12\n' +
          '2023-03-13,Rio Abaixo,2014,https://boxd.it/d3,3,,,2023-03-12\n' +
          '2023-03-10,Cidade de Vidro,2019,https://boxd.it/d4,,,,2023-03-10\n',
      ],
    ])

  const DAY = 'letterboxd.2023-03-12'
  const TARGET = 'imports:olga.letterboxd.2023-03-12'

  /** Olga imported her Letterboxd; Ana follows her; Carla is an admin. */
  const setUp = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const olga = await signUp(fixture, 'olga', 'Olga')
    const carla = await signUp(fixture, 'carla', 'Carla')
    const path = `people/${carla.person}.md`
    fixture.docs.write(
      path,
      fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
    )
    await fixture.ok(follow({ handle: 'olga' }), {}, ana.as)
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: olgaExport(),
        author: AUTHOR,
      }),
      TMDB_ON,
    )
    return { ana, olga, carla }
  }

  test('the target names the Pessoa, the import and the day', () => {
    expect(importDayTarget('olga', DAY)).toBe(TARGET)
  })

  test('an import day of the Feed has its id, its target and its page', async () => {
    const fixture = useFixture()
    await setUp(fixture)

    const { items } = await fixture.ok(feed({ viewer: 'ana' }))
    const day = items.find((item) => item.kind === 'imports')
    expect(day).toMatchObject({ id: DAY, target: TARGET, day: '2023-03-12' })

    for (const viewer of ['ana', null]) {
      const page = await fixture.ok(
        historyDay({ person: 'olga', viewer, id: DAY }),
      )
      expect(page).toMatchObject({
        id: DAY,
        target: TARGET,
        day: '2023-03-12',
        source: { kind: 'letterboxd', session: null },
        visibility: 'public',
      })
      expect(page.watches.map((w) => w.rating)).toEqual(
        expect.arrayContaining([6, 9, null]),
      )
      expect(page.watches).toHaveLength(3)
    }
    // A lone film of a day is a page too, but no day nobody watched.
    expect(
      (
        await fixture.ok(
          historyDay({
            person: 'olga',
            viewer: 'ana',
            id: 'letterboxd.2023-03-10',
          }),
        )
      ).watches,
    ).toHaveLength(1)
    for (const id of ['letterboxd.2023-03-11', 'trakt.2023-03-12', 'x'])
      expect(
        await codeOf(
          fixture.run(historyDay({ person: 'olga', viewer: 'ana', id })),
        ),
      ).toBe('not_found')
  })

  test('an import day takes Curtidas and comments while her Histórico shows', async () => {
    const fixture = useFixture()
    const { ana, olga } = await setUp(fixture)

    await fixture.ok(heart({ target: TARGET }), {}, ana.as)
    await fixture.ok(comment({ target: TARGET, text: 'Que dia!' }), {}, ana.as)
    expect(
      await codeOf(fixture.run(heart({ target: TARGET }), {}, olga.as)),
    ).toBe('invalid_usage/self_heart')
    expect(
      await fixture.ok(socialCounts({ targets: [TARGET], viewer: 'ana' })),
    ).toEqual([{ target: TARGET, hearts: 1, comments: 1, hearted: true }])
    for (const target of [
      'imports:olga.letterboxd.2023-03-11',
      'imports:ninguem.letterboxd.2023-03-12',
    ])
      expect(await codeOf(fixture.run(heart({ target }), {}, ana.as))).toBe(
        'not_found',
      )

    await fixture.ok(
      setShowHistory({ person: 'olga', show: false }),
      {},
      olga.as,
    )
    expect(
      await codeOf(
        fixture.run(comment({ target: TARGET, text: 'De novo' }), {}, ana.as),
      ),
    ).toBe('not_found')
    expect(
      await codeOf(
        fixture.run(historyDay({ person: 'olga', viewer: 'ana', id: DAY })),
      ),
    ).toBe('not_found')
    // She still sees her own day.
    expect(
      await fixture.ok(historyDay({ person: 'olga', viewer: 'olga', id: DAY })),
    ).toMatchObject({
      id: DAY,
      visibility: 'private',
    })
  })

  test('a Denúncia and an Oculto reach an import day', async () => {
    const fixture = useFixture()
    const { ana, olga, carla } = await setUp(fixture)

    expect(
      await codeOf(
        fixture.run(flag({ target: TARGET, reason: 'spam' }), {}, olga.as),
      ),
    ).toBe('invalid_usage/self_flag')
    await fixture.ok(flag({ target: TARGET, reason: 'spoiler' }), {}, ana.as)
    await fixture.ok(hide({ target: TARGET, reason: 'Spoiler' }), {}, carla.as)

    expect(
      await codeOf(
        fixture.run(historyDay({ person: 'olga', viewer: 'ana', id: DAY })),
      ),
    ).toBe('not_found')
    const { items } = await fixture.ok(feed({ viewer: 'ana' }))
    expect(items.some((item) => item.kind === 'imports')).toBe(false)
    for (const viewer of ['olga', 'carla'])
      expect(
        await fixture.ok(historyDay({ person: 'olga', viewer, id: DAY })),
      ).toMatchObject({ hidden: { reason: 'Spoiler' } })
  })

  test.skipIf(!onSqlite)(
    'deleting her account takes the reactions on her import days',
    async () => {
      const fixture = useFixture()
      const { ana, olga } = await setUp(fixture)
      await fixture.ok(heart({ target: TARGET }), {}, ana.as)
      await fixture.ok(comment({ target: TARGET, text: 'Boa' }), {}, ana.as)

      await fixture.ok(deleteMyAccount({ confirm: 'olga' }), {}, olga.as)

      expect(fixture.docs.read('hearts/ana.md')).not.toContain(TARGET)
      expect(fixture.docs.list('comments')).toEqual([])
    },
  )
})

// Who reads what of a watch (map #1740's review): anyone else never reads a Fonte or a Fato that names a Sessão; a Presente
// keeps her watch of a Sessão to herself ("só eu"), out of the Feed and of the others' "com quem"; a "só eu" app watch
// folded with an import shows the others only the import; and a Letterboxd review stays on its own day.
describe('what anyone else reads of it', () => {
  const FAROL = 'tt9000101'
  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
  const TMDB_ON: Vars = {
    FILMES_TMDB_CHAVE: 'chave-de-teste',
    FILMES_GRAVACOES: RECORDINGS,
  }

  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    if (result.kind !== 'account') throw new Error('no account')
    const as: RunOptions = {
      account: result.account,
      owner: result.login.person,
    }
    return { person: result.login.person, as }
  }

  const on = (day: string) => ({ FILMES_HOJE: day })

  /** A Sessão of Beto, Caio and Ana on 2026-11-15, told the day after. */
  const sessionOfThree = async (fixture: Fixture) => {
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const caio = await signUp(fixture, 'caio', 'Caio')
    const opened = await fixture.ok(
      recommendSession({ attendees: ['beto', 'caio', 'ana'], count: 3 }),
      on('2026-11-15'),
      {
        owner: 'beto',
        account: null,
      },
    )
    const film = opened.films[0]!.id
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film,
        ratings: ['beto=4', 'caio=3'],
      }),
      on('2026-11-16'),
      { owner: 'beto', account: null },
    )
    return { ana, beto, caio, session: opened.session.id, film }
  }

  test('anyone else never reads a Sessão id nor a Fonte that names one', async () => {
    const fixture = useFixture()
    const { ana, session } = await sessionOfThree(fixture)
    // A Já vi of the Cartaz: its Fonte names the Sessão.
    await fixture.ok(
      personSeen({ person: 'beto', film: FAROL, source: `cartaz ${session}` }),
    )

    const hers = await fixture.ok(history({ person: 'beto', viewer: 'beto' }))
    expect(JSON.stringify(hers)).toContain(session)

    const seen = await fixture.ok(
      history({ person: 'beto', viewer: ana.person }),
    )
    expect(seen.items.length).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(seen)).not.toContain(session)
    for (const item of seen.items) {
      expect(item.source.name).toBe('')
      expect(item.source.session).toBeNull()
      expect(item.facts).toEqual([])
    }
    const one = await fixture.ok(
      historyWatch({
        person: 'beto',
        viewer: ana.person,
        id: seen.items[0]!.id,
      }),
    )
    expect(JSON.stringify(one)).not.toContain(session)
    expect(
      JSON.stringify(await fixture.ok(feed({ viewer: ana.person }))),
    ).not.toContain(session)
  })

  test('a Presente keeps her watch of a Sessão to herself, and leaves the others\' "com quem"', async () => {
    const fixture = useFixture()
    const { ana, caio, film } = await sessionOfThree(fixture)
    await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
    await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
    const [own] = (
      await fixture.ok(history({ person: 'caio', viewer: 'caio' }))
    ).items
    expect(own).toMatchObject({ film, source: { kind: 'session' } })

    const done = await fixture.ok(
      sessionWatchPrivacy({ person: 'caio', id: own!.id, private: true }),
      {},
      caio.as,
    )

    expect(done).toMatchObject({ private: true, new: true })
    const after = (
      await fixture.ok(history({ person: 'caio', viewer: 'caio' }))
    ).items
    expect(after[0]).toMatchObject({ film, visibility: 'private' })
    expect(
      (await fixture.ok(history({ person: 'caio', viewer: ana.person }))).items,
    ).toEqual([])
    const sessions = (
      await fixture.ok(feed({ viewer: ana.person }))
    ).items.filter((item) => item.kind === 'session')
    expect(
      sessions.map((item) => [item.person.handle, item.with.named]),
    ).toEqual([['beto', []]])

    await fixture.ok(
      sessionWatchPrivacy({ person: 'caio', id: own!.id, private: false }),
      {},
      caio.as,
    )
    const back = (await fixture.ok(feed({ viewer: ana.person }))).items.filter(
      (item) => item.kind === 'session',
    )
    expect(back.map((item) => item.person.handle).toSorted()).toEqual([
      'beto',
      'caio',
    ])
  })

  test('only she marks her Sessão watch, and only a Sessão watch', async () => {
    const fixture = useFixture()
    const { ana } = await sessionOfThree(fixture)
    const [own] = (
      await fixture.ok(history({ person: 'caio', viewer: 'caio' }))
    ).items
    const someone = await fixture.run(
      sessionWatchPrivacy({ person: 'caio', id: own!.id, private: true }),
      {},
      ana.as,
    )
    expect(someone.exitCode).not.toBe(0)
    const app = await fixture.ok(watch('ana', { film: FAROL }))
    const notSession = await fixture.run(
      sessionWatchPrivacy({ person: 'ana', id: app.id, private: true }),
      {},
      ana.as,
    )
    expect(
      notSession.exitCode === 0 ? 'ok' : notSession.output.error.code,
    ).toBe('not_found')
  })

  test('a "só eu" app watch folded with an import shows the others only the import', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(
      watch('beto', {
        film: FAROL,
        watched: '2024-01-10',
        rating: 8,
        text: 'Só para mim.',
        private: true,
      }),
    )
    await fixture.ok(
      importLetterboxd({
        person: 'beto',
        original: 'letterboxd-beto.zip',
        content: zipOf([
          [
            'diary.csv',
            'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
              '2024-01-11,O Farol de Areia,2012,https://boxd.it/d1,3,,,2024-01-10\n',
          ],
        ]),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    const [mine] = (
      await fixture.ok(history({ person: 'beto', viewer: 'beto' }))
    ).items
    expect(mine).toMatchObject({
      day: '2024-01-10',
      visibility: 'private',
      text: 'Só para mim.',
    })
    const [theirs] = (
      await fixture.ok(history({ person: 'beto', viewer: ana.person }))
    ).items
    expect(theirs).toMatchObject({
      day: '2024-01-10',
      rating: 6,
      text: null,
      visibility: 'public',
      source: { kind: 'letterboxd' },
    })
  })

  test('a Letterboxd review of another day is not the text of a watch', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'olga', 'Olga')
    await fixture.ok(watch('olga', { film: FAROL, watched: '2026-11-15' }))
    await fixture.ok(
      importLetterboxd({
        person: 'olga',
        original: 'letterboxd-olga.zip',
        content: zipOf([
          [
            'reviews.csv',
            'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date\n' +
              '2024-01-11,O Farol de Areia,2012,https://boxd.it/r1,4.5,,"Que mar, que luz.",,\n',
          ],
        ]),
        author: AUTHOR,
      }),
      TMDB_ON,
    )

    const items = (
      await fixture.ok(history({ person: 'olga', viewer: 'olga' }))
    ).items
    expect(items).toEqual([
      expect.objectContaining({ day: '2026-11-15', text: null }),
    ])
  })
})
