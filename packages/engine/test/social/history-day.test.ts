// An import's day in the Histórico (#1747, map #1740): the watches one
// import brought for one day are one item of the Feed ("Olga viu 3 filmes
// em 12 mar 2023"), with its own target, `imports:<slug>.<kind>.<day>`, and
// its own page (`historyDay`). It takes Curtidas, comments, Denúncia and
// Oculto like a watch; with her Histórico off the Perfil, none of it shows.

import { expect, test } from 'vite-plus/test'
import {
  comment,
  deleteMyAccount,
  feed,
  flag,
  follow,
  heart,
  hide,
  historyDay,
  importDayTarget,
  importLetterboxd,
  setShowHistory,
  signIn,
  socialCounts,
  type RunOptions,
  type Vars,
} from '../../src/index.ts'
import { onSqlite, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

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
  const as: RunOptions = { account: result.account, owner: result.login.person }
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

  await fixture.ok(setShowHistory({ person: 'olga', show: false }), {}, olga.as)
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
  ).toMatchObject({ id: DAY, visibility: 'private' })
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
