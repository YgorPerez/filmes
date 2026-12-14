// The Feed (#598, map #459; from the Histórico since #1746, map #1740):
// what the Pessoas she follows watched, from every source, on the day
// watched, and the Listas they made or changed, newest first, a page at a
// time, each item through the visibility rule.

import { expect, test } from 'vite-plus/test'
import {
  block,
  importLetterboxd,
  personCreate,
  personEdit,
  personRate,
  recommendSession,
  recordFeedback,
  feed,
  follow,
  listCreate,
  listEdit,
  setProfilePublic,
  signIn,
  unfollow,
  type FeedItem,
  type RunOptions,
  type Vars,
} from '../../src/index.ts'
import { watch } from './watch.ts'
import { useFixture, type Fixture } from '../fixture.ts'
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

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** What each item is about: the film of a watch, the title of a Lista. */
const what = (items: readonly FeedItem[]) =>
  items.map((item) =>
    item.kind === 'list'
      ? `${item.person.handle}:${item.list.title}`
      : item.kind === 'imports'
        ? `${item.person.handle}:${item.watches.map((w) => w.film).join('+')}`
        : `${item.person.handle}:${item.watch.film}`,
  )

const on = (day: string) => ({ FILMES_HOJE: day })

// the Feed:
test('has the public watches of whom she follows, not the "só eu" ones nor those of whom she does not', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

  const shown = await fixture.ok(
    watch(beto.person, {
      film: 'tt9000101',
      watched: '2026-11-18',
      rating: 9,
      text: 'O farol no fim.',
      spoiler: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000102', private: true }),
    {},
    beto.as,
  )
  await fixture.ok(watch(caio.person, { film: 'tt9000103' }), {}, caio.as)

  const page = await fixture.ok(feed({ viewer: 'ana' }))

  expect(page).toEqual({
    next: null,
    items: [
      {
        kind: 'watch',
        at: '2026-11-18',
        person: { handle: 'beto', name: 'Beto' },
        watch: {
          id: shown.id,
          film: 'tt9000101',
          title: shown.title,
          originalTitle: null,
          year: expect.any(Number),
          kind: 'film',
          day: '2026-11-18',
          recorded: '2026-11-20',
          // The Fonte's name can name a Sessão: the Feed never says it.
          source: { kind: 'app', name: '', session: null },
          rating: 9,
          text: 'O farol no fim.',
          spoiler: true,
          rewatch: false,
          target: shown.target,
        },
      },
    ],
  })
})

test('has the public Listas of whom she follows, made or changed, and never her own', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(watch(ana.person, { film: 'tt9000104' }), {}, ana.as)

  const made = await fixture.ok(
    listCreate({
      title: 'De terror',
      ranked: true,
      items: [{ film: 'tt9000101', note: 'o primeiro' }, { film: 'tt9000102' }],
    }),
    on('2026-11-15'),
    beto.as,
  )
  const changed = await fixture.ok(
    listCreate({ title: 'Pra rever', items: [{ film: 'tt9000103' }] }),
    on('2026-11-10'),
    beto.as,
  )
  await fixture.ok(
    listEdit({
      id: changed.id,
      items: [{ film: 'tt9000103' }, { film: 'tt9000101' }],
    }),
    on('2026-11-17'),
    beto.as,
  )
  await fixture.ok(
    listCreate({ title: 'Só minha', visibility: 'private' }),
    {},
    beto.as,
  )

  const { items } = await fixture.ok(feed({ viewer: 'ana' }))

  expect(what(items)).toEqual(['beto:Pra rever', 'beto:De terror'])
  expect(items[0]).toMatchObject({
    kind: 'list',
    at: '2026-11-17',
    list: { id: changed.id, created: false, films: 2 },
  })
  expect(items[1]).toEqual({
    kind: 'list',
    at: '2026-11-15',
    person: { handle: 'beto', name: 'Beto' },
    list: {
      id: made.id,
      title: 'De terror',
      description: null,
      ranked: true,
      created: true,
      films: 2,
      preview: made.items.map((i) => ({
        film: i.film,
        title: i.title,
        year: i.year,
      })),
    },
  })
})

test('is newest first, and pages stay stable when items share a day', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(
    watch(beto.person, { film: 'tt9000105' }),
    on('2026-11-01'),
    beto.as,
  )
  for (const film of ['tt9000101', 'tt9000102', 'tt9000103'])
    await fixture.ok(watch(beto.person, { film }), {}, beto.as)
  await fixture.ok(watch(caio.person, { film: 'tt9000104' }), {}, caio.as)
  await fixture.ok(listCreate({ title: 'Hoje' }), {}, caio.as)

  const whole = what((await fixture.ok(feed({ viewer: 'ana' }))).items)
  const pages: string[] = []
  let before: string | undefined
  for (;;) {
    const page = await fixture.ok(feed({ viewer: 'ana', before, limit: 2 }))
    pages.push(...what(page.items))
    if (page.next === null) break
    before = page.next
  }

  expect(whole).toHaveLength(6)
  expect(whole.at(-1)).toBe('beto:tt9000105')
  expect(pages).toEqual(whole)
})

test('an edit of a watch does not move it among those of its day', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  const first = await fixture.ok(
    watch(beto.person, { film: 'tt9000101' }),
    on('2026-11-18'),
    beto.as,
  )
  for (const film of ['tt9000102', 'tt9000103', 'tt9000104', 'tt9000105'])
    await fixture.ok(watch(beto.person, { film }), on('2026-11-18'), beto.as)
  const before = what((await fixture.ok(feed({ viewer: 'ana' }))).items)
  await fixture.ok(
    personEdit({
      person: beto.person,
      kind: 'seen',
      id: first.id,
      text: 'Revi as anotações.',
    }),
    {},
    beto.as,
  )

  const { items } = await fixture.ok(feed({ viewer: 'ana' }))

  expect(before).toHaveLength(5)
  expect(what(items)).toEqual(before)
})

test('unfollowing empties it, and a Perfil closed later drops out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(watch(beto.person, { film: 'tt9000101' }), {}, beto.as)
  await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)

  await fixture.ok(unfollow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    setProfilePublic({ person: 'caio', public: false }),
    {},
    caio.as,
  )

  expect(await fixture.ok(feed({ viewer: 'ana' }))).toEqual({
    next: null,
    items: [],
  })
})

test('a Bloqueio either way takes the other out of her Feed', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'ana' }), {}, beto.as)
  await fixture.ok(watch(beto.person, { film: 'tt9000101' }), {}, beto.as)
  await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)
  await fixture.ok(watch(ana.person, { film: 'tt9000102' }), {}, ana.as)

  // Beto blocks Ana; Ana blocks Caio.
  await fixture.ok(block({ handle: 'ana' }), {}, beto.as)
  await fixture.ok(block({ handle: 'caio' }), {}, ana.as)

  expect(await fixture.ok(feed({ viewer: 'ana' }))).toEqual({
    next: null,
    items: [],
  })
  expect(await fixture.ok(feed({ viewer: 'beto' }))).toEqual({
    next: null,
    items: [],
  })
})

test('nobody logged in has an empty Feed, and a bad page size is invalid usage', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')

  expect(await fixture.ok(feed({ viewer: null }))).toEqual({
    next: null,
    items: [],
  })
  expect(await codeOf(fixture.run(feed({ viewer: 'ana', limit: 0 })))).toBe(
    'invalid_usage',
  )
  expect(await codeOf(fixture.run(feed({ viewer: 'ana', limit: 101 })))).toBe(
    'invalid_usage',
  )
  expect(await codeOf(fixture.run(feed({ viewer: 'ana', limit: 1.5 })))).toBe(
    'invalid_usage',
  )
})

const DIARY_HEADER =
  'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n'

/** Olga's Letterboxd: three films on 12 mar 2023, one on the 10th, one in
 * watched.csv without a day. */
const olgaExport = () =>
  zipOf([
    [
      'watched.csv',
      'Date,Name,Year,Letterboxd URI\n' +
        '2024-03-12,Cidade de Vidro,2019,https://boxd.it/w2\n',
    ],
    [
      'diary.csv',
      DIARY_HEADER +
        '2023-03-12,O Farol de Areia,2012,https://boxd.it/d1,4.5,,,2023-03-12\n' +
        '2023-03-12,Maré Baixa,2015,https://boxd.it/d2,,,,2023-03-12\n' +
        '2023-03-13,Rio Abaixo,2014,https://boxd.it/d3,3,,,2023-03-12\n' +
        '2023-03-10,Cidade de Vidro,2019,https://boxd.it/d4,,,,2023-03-10\n',
    ],
  ])

test('an import is one item per day watched, a lone film of a day its own watch; an app Já vi is its own item', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const olga = await signUp(fixture, 'olga', 'Olga')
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
  await fixture.ok(
    personRate({ person: 'olga', ratings: [{ film: 'tt9000201', rating: 8 }] }),
    on('2026-11-10'),
    olga.as,
  )

  const { items } = await fixture.ok(feed({ viewer: 'ana' }))

  expect(items.map((item) => [item.kind, item.at])).toEqual([
    ['watch', '2026-11-10'],
    ['imports', '2023-03-12'],
    ['watch', '2023-03-10'],
  ])
  const day = items[1]!
  if (day.kind !== 'imports') throw new Error('not an import day')
  expect(day).toMatchObject({
    person: { handle: 'olga', name: 'Olga' },
    day: '2023-03-12',
    source: { kind: 'letterboxd' },
  })
  expect(day.watches).toHaveLength(3)
  expect(day.watches.map((w) => [w.day, w.rating])).toEqual(
    expect.arrayContaining([
      ['2023-03-12', 6],
      ['2023-03-12', 9],
      ['2023-03-12', null],
    ]),
  )
  expect(items[0]).toMatchObject({
    kind: 'watch',
    watch: {
      film: 'tt9000201',
      rating: 8,
      source: { kind: 'app', session: null },
      target: 'seen:olga.tt9000201',
    },
  })
})

test('the Feed goes by the day watched, not the day it was written', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(listCreate({ title: 'Lista' }), on('2026-11-10'), beto.as)
  await fixture.ok(
    watch(beto.person, { film: 'tt9000101', watched: '2026-11-01' }),
    on('2026-11-18'),
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000102' }),
    on('2026-11-05'),
    beto.as,
  )

  const { items } = await fixture.ok(feed({ viewer: 'ana' }))

  expect(what(items)).toEqual([
    'beto:Lista',
    'beto:tt9000102',
    'beto:tt9000101',
  ])
  expect(items.map((item) => item.at)).toEqual([
    '2026-11-10',
    '2026-11-05',
    '2026-11-01',
  ])
})

test("a Sessão's film enters for each Presente she follows, naming the Presentes she sees and counting the others", async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'caio', 'Caio')
  await signUp(fixture, 'duda', 'Duda')
  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }))
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(block({ handle: 'duda' }), {}, ana.as)
  const opened = await fixture.ok(
    recommendSession({
      attendees: ['beto', 'caio', 'ana', 'lia', 'duda'],
      count: 3,
    }),
    on('2026-11-15'),
    { owner: 'beto', account: null },
  )
  const film = opened.films[0]!.id
  await fixture.ok(
    recordFeedback({ session: opened.session.id, film, ratings: ['beto=4'] }),
    on('2026-11-16'),
    { owner: 'beto', account: null },
  )

  const { items } = await fixture.ok(feed({ viewer: 'ana' }))
  const sessions = items.filter((item) => item.kind === 'session')

  expect(
    sessions.map((item) => [item.person.handle, item.at, item.with]),
  ).toEqual(
    expect.arrayContaining([
      [
        'beto',
        '2026-11-15',
        { named: [{ handle: 'caio', name: 'Caio' }], you: true, others: 2 },
      ],
      [
        'caio',
        '2026-11-15',
        { named: [{ handle: 'beto', name: 'Beto' }], you: true, others: 2 },
      ],
    ]),
  )
  expect(sessions).toHaveLength(2)
  expect(sessions.find((item) => item.person.handle === 'beto')).toMatchObject({
    watch: {
      film,
      rating: 8,
      day: '2026-11-15',
      source: { kind: 'session', session: null },
    },
  })
  expect(JSON.stringify(sessions)).not.toMatch(/lia|duda/i)
})
