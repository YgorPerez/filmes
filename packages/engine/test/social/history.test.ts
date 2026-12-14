// The Histórico (#1741, map #1740): every watch of a Pessoa with its day,
// from every source, newest first, through the visibility rule.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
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
} from '../../src/index.ts'
import { watch } from './watch.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

const DIARY_HEADER =
  'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

/** Olga's export: a diary with Watched Dates and a Rewatch, the same film
 * twice on a day, and films only in watched.csv. */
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

/** Beto rated a film on Dar notas, wrote a public Diário entry with a
 * Resenha and a private one. */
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
    ).toMatchObject({ error: { code: 'invalid_usage' } })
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
