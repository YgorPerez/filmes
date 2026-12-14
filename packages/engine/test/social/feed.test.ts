import { AUTHOR, signUp } from '../data/accounts.ts'
import { expect, test } from 'vite-plus/test'
import {
  block,
  comment,
  commentRemove,
  confirmTonight,
  deleteMyAccount,
  exportMyData,
  favoritedBy,
  favoritesSet,
  feed,
  type FeedItem,
  flag,
  follow,
  friendsWatched,
  heart,
  hide,
  importLetterboxd,
  listCreate,
  listEdit,
  listsWithFilm,
  personCreate,
  personEdit,
  personRate,
  profileHide,
  profileWatched,
  publicComments,
  publicProfile,
  recommendSession,
  recordFeedback,
  reloadData,
  type RunOptions,
  setProfilePublic,
  setShowHistory,
  socialCounts,
  socialTarget,
  unfollow,
  type Vars,
  watchedMark,
  watchedTarget,
} from '../../src/index.ts'
import { watch } from './watch.ts'
import { RECORDINGS } from '../sources/support.ts'
import { useFixture, type Fixture, onSqlite } from '../fixture.ts'
import { unzipStored, zipOf } from '../imports/zip.ts'
import { DatabaseSync } from 'node:sqlite'

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

const on = (day: string) => ({ FILMES_HOJE: day })

const FILM = 'tt9000101'

const TMDB_ON: Vars = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

// Feed

// The Feed (#598, map #459; from the Histórico since #1746, map #1740):
// what the Pessoas she follows watched, from every source, on the day
// watched, and the Listas they made or changed, newest first, a page at a
// time, each item through the visibility rule.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */

/** What each item is about: the film of a watch, the title of a Lista. */
const what = (items: readonly FeedItem[]) =>
  items.map((item) =>
    item.kind === 'list'
      ? `${item.person.handle}:${item.list.title}`
      : item.kind === 'imports'
        ? `${item.person.handle}:${item.watches.map((w) => w.film).join('+')}`
        : `${item.person.handle}:${item.watch.film}`,
  )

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
// Watched

// Everything watched on the public side (#1677, map #1676): the Perfil's
// "Já viu", with the Sessão picks, through the visibility rule and her
// switch. The Feed reads the Histórico since #1746 (above).

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */

/** Ana follows Beto, who rated two films on Dar notas, saw a third without
 * a Nota, and gave one public and one "só eu" Nota on the film page (once
 * Diário entries, #1744: in the Já viu like any watch). */
const setUp = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [{ film: 'tt9000101', rating: 9 }],
    }),
    on('2026-11-10'),
    beto.as,
  )
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [{ film: 'tt9000201', rating: 6 }],
      seen: ['tt9000301'],
    }),
    on('2026-11-12'),
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000401', rating: 8 }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000501', rating: 2, private: true }),
    {},
    beto.as,
  )
  return { ana, beto }
}

const films = (marks: readonly { film: string }[]) => marks.map((m) => m.film)

test('the Perfil shows the same Já viu, counts it, and one film of it opens', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  const profile = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'ana' }),
  )

  expect(films(page.films)).toEqual([
    'tt9000401',
    'tt9000201',
    'tt9000301',
    'tt9000101',
  ])
  expect(page.total).toBe(4)
  expect(profile.counts.watched).toBe(4)
  expect(profile.showHistory).toBeUndefined()
  expect(
    await fixture.ok(
      watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
    ),
  ).toMatchObject({ film: 'tt9000101', rating: 9, nights: [] })
  expect(
    await codeOf(
      fixture.run(
        watchedMark({ handle: 'beto', film: 'tt9000501', viewer: 'ana' }),
      ),
    ),
  ).toBe('not_found')
})

test('the Perfil pages by the next key without repeating a film', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const first = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: null, limit: 2 }),
  )
  const second = await fixture.ok(
    profileWatched({
      handle: 'beto',
      viewer: null,
      limit: 2,
      ...(first.next !== null && { after: first.next }),
    }),
  )

  expect(films(first.films)).toEqual(['tt9000401', 'tt9000201'])
  expect(films(second.films)).toEqual(['tt9000301', 'tt9000101'])
  expect(second.next).toBeNull()
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: null, limit: 0 })),
    ),
  ).toBe('invalid_usage')
})

test("a told Sessão's film is in her Já viu with the night", async () => {
  const fixture = useFixture()
  await setUp(fixture)
  await signUp(fixture, 'caio', 'Caio')
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto', 'caio'], count: 3 }),
    on('2026-11-15'),
    { owner: 'beto', account: null },
  )
  const film = opened.films[0]!.id
  await fixture.ok(
    recordFeedback({ session: opened.session.id, film, ratings: ['beto=4'] }),
    on('2026-11-16'),
    { owner: 'beto', account: null },
  )

  const perfil = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )

  expect(perfil.films.find((f) => f.film === film)).toMatchObject({
    nights: ['2026-11-15'],
    recorded: null,
  })
})

test('the confirmed Hoje é este of an open Sessão is in her Já viu too', async () => {
  const fixture = useFixture()
  await setUp(fixture)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto'], count: 3 }),
    on('2026-11-18'),
    { owner: 'beto', account: null },
  )
  const film = opened.films[1]!.id
  await fixture.ok(
    confirmTonight({ session: opened.session.id, film }),
    on('2026-11-18'),
    { owner: 'beto', account: null },
  )

  const perfil = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )

  expect(perfil.films.find((f) => f.film === film)).toMatchObject({
    nights: ['2026-11-18'],
    rating: null,
  })
})

test('her switch off hides her whole Histórico, the Diário too; only her Conta turns it', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  const opened = await fixture.ok(
    recommendSession({ attendees: ['beto'], count: 3 }),
    {},
    { owner: 'beto', account: null },
  )
  await fixture.ok(
    recordFeedback({ session: opened.session.id, film: opened.films[0]!.id }),
    {},
    { owner: 'beto', account: null },
  )

  await fixture.ok(personCreate({ name: 'Lia', author: AUTHOR }), {}, ana.as)
  expect(
    await fixture.run(
      setShowHistory({ person: 'lia', show: false }),
      {},
      ana.as,
    ),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage', reason: 'not_self' } },
  })
  const off = await fixture.ok(
    setShowHistory({ person: 'beto', show: false }),
    {},
    beto.as,
  )

  expect(off).toEqual({ person: 'beto', show: false, new: true })
  expect(
    (await fixture.ok(feed({ viewer: 'ana' }))).items.map((item) => item.kind),
  ).toEqual([])
  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  expect(page).toEqual({ films: [], total: 0, next: null })
  const own = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'beto' }),
  )
  expect(own.showHistory).toBe(false)
  expect(own.counts.watched).toBe(0)
  expect(own.counts.history).toBeGreaterThan(0)
  expect(
    (await fixture.ok(publicProfile({ handle: 'beto', viewer: 'ana' }))).counts
      .history,
  ).toBe(0)

  await fixture.ok(setShowHistory({ person: 'beto', show: true }), {}, beto.as)
  expect(
    (await fixture.ok(feed({ viewer: 'ana' }))).items.length,
  ).toBeGreaterThan(1)
})

test('a closed Perfil and a Bloqueio keep her marks out', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  expect((await fixture.ok(feed({ viewer: 'ana' }))).items).toEqual([])
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: 'ana' })),
    ),
  ).toBe('not_found')

  await fixture.ok(
    setProfilePublic({ person: 'beto', public: true }),
    {},
    beto.as,
  )
  await fixture.ok(block({ handle: 'beto' }), {}, ana.as)
  expect((await fixture.ok(feed({ viewer: 'ana' }))).items).toEqual([])
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: 'ana' })),
    ),
  ).toBe('not_found')
})
// Watched reactions

// Curtidas and comments on a watched mark (#1678, map #1676): one target
// per Pessoa and film, `seen:<slug>.<film>`, valid while the film is in her
// Perfil's "Já viu". A new Nota keeps the reactions; the switch off hides
// them and they come back with it. Denúncia and Oculto, the account
// deletion and "Baixar meus dados" take the new target like a Diário
// entry's.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code and, when it has one, its reason. */
const watchedReactionsCodeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  if (done.exitCode === 0) return 'ok'
  const { code, reason } = done.output.error
  return reason === undefined ? code : `${code}/${reason}`
}

/** Beto rated tt9000101 and tt9000201 on Dar notas and wrote a public
 * Diário entry of tt9000401; Ana follows him, Carla is an admin. */
const watchedReactionsSetUp = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const carla = await signUp(fixture, 'carla', 'Carla')
  const path = `people/${carla.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [
        { film: 'tt9000101', rating: 9 },
        { film: 'tt9000201', rating: 6 },
      ],
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, { film: 'tt9000401', rating: 8 }),
    {},
    beto.as,
  )
  return { ana, beto, carla }
}

const MARK = watchedTarget('beto', 'tt9000101')

test('the target names the Pessoa and the film', () => {
  expect(MARK).toBe('seen:beto.tt9000101')
})

test('a watched mark takes Curtidas and comments, and its page counts them', async () => {
  const fixture = useFixture()
  const { ana, beto, carla } = await watchedReactionsSetUp(fixture)

  await fixture.ok(heart({ target: MARK }), {}, ana.as)
  await fixture.ok(heart({ target: MARK }), {}, carla.as)
  await fixture.ok(comment({ target: MARK, text: 'Que nota!' }), {}, ana.as)
  const answer = await fixture.ok(
    comment({ target: MARK, text: 'Merecia mais' }),
    {},
    beto.as,
  )

  expect(
    await watchedReactionsCodeOf(
      fixture.run(heart({ target: MARK }), {}, beto.as),
    ),
  ).toBe('invalid_usage/self_heart')
  const page = await fixture.ok(
    watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
  )
  expect(page).toMatchObject({
    handle: 'beto',
    name: 'Beto',
    film: 'tt9000101',
    rating: 9,
    nights: [],
    target: MARK,
    hearts: 2,
    comments: 2,
    hearted: true,
  })
  expect(page.hidden).toBeUndefined()
  const comments = await fixture.ok(
    publicComments({ target: MARK, viewer: null }),
  )
  expect(comments.comments.map((c) => c.text)).toEqual([
    'Que nota!',
    'Merecia mais',
  ])
  // Many at once, for the Feed's posters.
  const other = watchedTarget('beto', 'tt9000201')
  expect(
    await fixture.ok(socialCounts({ targets: [MARK, other], viewer: 'ana' })),
  ).toEqual([
    { target: MARK, hearts: 2, comments: 2, hearted: true },
    { target: other, hearts: 0, comments: 0, hearted: false },
  ])
  // Beto takes a comment of Ana's out, as the author of the mark.
  const [anas] = comments.comments
  await fixture.ok(commentRemove({ id: anas!.id }), {}, beto.as)
  await fixture.ok(commentRemove({ id: answer.id }), {}, beto.as)
  expect(
    (await fixture.ok(publicComments({ target: MARK, viewer: 'ana' }))).total,
  ).toBe(0)
})

test('a film outside her Já viu takes no reaction', async () => {
  const fixture = useFixture()
  const { ana } = await watchedReactionsSetUp(fixture)

  // A film she never saw and a Pessoa nobody is have no mark.
  for (const target of [
    watchedTarget('beto', 'tt9000301'),
    watchedTarget('ninguem', 'tt9000101'),
  ])
    expect(
      await watchedReactionsCodeOf(fixture.run(heart({ target }), {}, ana.as)),
    ).toBe('not_found')
  for (const target of ['seen:beto', 'seen:beto.tt1.x', 'seen:Beto.tt1'])
    expect(
      await watchedReactionsCodeOf(fixture.run(heart({ target }), {}, ana.as)),
    ).toMatch(/^(not_found|invalid_usage\/invalid_target)$/)
  expect(
    await watchedReactionsCodeOf(
      fixture.run(
        watchedMark({ handle: 'beto', film: 'tt9000301', viewer: 'ana' }),
      ),
    ),
  ).toBe('not_found')
  expect(await fixture.ok(socialTarget('seen:ninguem.tt9000101'))).toBeNull()
})

test('a new Nota keeps the reactions; the switch off hides them until it is back', async () => {
  const fixture = useFixture()
  const { ana, beto } = await watchedReactionsSetUp(fixture)
  await fixture.ok(heart({ target: MARK }), {}, ana.as)
  await fixture.ok(comment({ target: MARK, text: 'Boa' }), {}, ana.as)

  await fixture.ok(
    personRate({
      person: 'beto',
      ratings: [{ film: 'tt9000101', rating: 4 }],
    }),
    { FILMES_HOJE: '2026-11-25' },
    beto.as,
  )
  expect(
    await fixture.ok(
      watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
    ),
  ).toMatchObject({ rating: 4, hearts: 1, comments: 1 })

  await fixture.ok(setShowHistory({ person: 'beto', show: false }), {}, beto.as)
  const hidden = [
    () =>
      fixture.run(
        heart({ target: watchedTarget('beto', 'tt9000201') }),
        {},
        ana.as,
      ),
    () => fixture.run(comment({ target: MARK, text: 'De novo' }), {}, ana.as),
    () => fixture.run(socialCounts({ targets: [MARK], viewer: 'ana' })),
    () => fixture.run(publicComments({ target: MARK, viewer: 'ana' })),
    () =>
      fixture.run(
        watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
      ),
  ]
  for (const outcome of hidden)
    expect(await watchedReactionsCodeOf(outcome())).toBe('not_found')
  // Stored, for his eyes only.
  expect(
    await fixture.ok(socialCounts({ targets: [MARK], viewer: 'beto' })),
  ).toEqual([{ target: MARK, hearts: 1, comments: 1, hearted: false }])

  await fixture.ok(setShowHistory({ person: 'beto', show: true }), {}, beto.as)
  expect(
    await fixture.ok(socialCounts({ targets: [MARK], viewer: 'ana' })),
  ).toEqual([{ target: MARK, hearts: 1, comments: 1, hearted: true }])
})

test('a Denúncia reaches the admins, and an Oculto mark is gone for others', async () => {
  const fixture = useFixture()
  const { ana, beto, carla } = await watchedReactionsSetUp(fixture)

  expect(
    await watchedReactionsCodeOf(
      fixture.run(flag({ target: MARK, reason: 'spam' }), {}, beto.as),
    ),
  ).toBe('invalid_usage/self_flag')
  const flagged = await fixture.ok(
    flag({ target: MARK, reason: 'spoiler' }),
    {},
    ana.as,
  )
  expect(flagged.new).toBe(true)
  await fixture.ok(hide({ target: MARK, reason: 'Spoiler' }), {}, carla.as)

  for (const viewer of ['ana', null])
    expect(
      await watchedReactionsCodeOf(
        fixture.run(watchedMark({ handle: 'beto', film: 'tt9000101', viewer })),
      ),
    ).toBe('not_found')
  expect(
    await watchedReactionsCodeOf(
      fixture.run(heart({ target: MARK }), {}, ana.as),
    ),
  ).toBe('not_found')
  for (const viewer of ['beto', 'carla'])
    expect(
      await fixture.ok(
        watchedMark({ handle: 'beto', film: 'tt9000101', viewer }),
      ),
    ).toMatchObject({ hidden: { reason: 'Spoiler' } })
})

test('her Curtidas and comments on a watched mark go in her ZIP', async () => {
  const fixture = useFixture()
  const { ana } = await watchedReactionsSetUp(fixture)
  const said = await fixture.ok(
    comment({ target: MARK, text: 'Boa' }),
    {},
    ana.as,
  )
  await fixture.ok(heart({ target: MARK }), {}, ana.as)

  const result = await fixture.ok(exportMyData({ account: ana.account }))
  const members = unzipStored(result.content)

  expect(members.has(`comments/seen/beto.tt9000101/${said.id}.md`)).toBe(true)
  expect(new TextDecoder().decode(members.get('hearts/ana.md'))).toContain(MARK)
})

test.skipIf(!onSqlite)(
  'deleting his account takes the reactions on his marks, and hers',
  async () => {
    const fixture = useFixture()
    const { ana, beto } = await watchedReactionsSetUp(fixture)
    await fixture.ok(heart({ target: MARK }), {}, ana.as)
    await fixture.ok(comment({ target: MARK, text: 'Boa' }), {}, ana.as)
    await fixture.ok(flag({ target: MARK, reason: 'spam' }), {}, ana.as)

    await fixture.ok(deleteMyAccount({ confirm: 'beto' }), {}, beto.as)

    expect(fixture.docs.read('hearts/ana.md')).not.toContain(MARK)
    expect(fixture.docs.list('comments')).toEqual([])
    expect(fixture.docs.exists('moderation/flags/000001.md')).toBe(false)
  },
)
// Friends watched

// "Amigos que viram" (#600, map #459): on a film's page, what the Pessoas
// she follows left public in the Diário about that film, the latest entry
// of each, and the average of their Notas when 2 or more gave one. Every
// entry goes through the visibility rule.

/** A new Conta and her own Pessoa. */

// Amigos que viram:
test('counts only the public entries of whom she follows', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const dani = await signUp(fixture, 'dani', 'Dani')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  const shown = await fixture.ok(
    watch(beto.person, {
      film: FILM,
      watched: '2026-11-18',
      rating: 8,
      text: 'O farol no fim.',
      spoiler: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(caio.person, { film: FILM, rating: 3, private: true }),
    {},
    caio.as,
  )
  await fixture.ok(watch(dani.person, { film: FILM, rating: 10 }), {}, dani.as)
  await fixture.ok(
    watch(beto.person, { film: 'tt9000102', rating: 9 }),
    {},
    beto.as,
  )

  const friends = await fixture.ok(
    friendsWatched({ film: FILM, viewer: 'ana' }),
  )

  expect(friends).toEqual({
    film: FILM,
    average: null,
    friends: [
      {
        person: { handle: 'beto', name: 'Beto' },
        entry: {
          id: shown.id,
          watched: '2026-11-18',
          rating: 8,
          rewatched: false,
          writeup: 'O farol no fim.',
          spoiler: true,
          target: shown.target,
        },
      },
    ],
  })
})

test('takes the latest entry of each and averages 2 or more Notas', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const eva = await signUp(fixture, 'eva', 'Eva')
  for (const handle of ['beto', 'caio', 'eva'])
    await fixture.ok(follow({ handle }), {}, ana.as)
  await fixture.ok(
    watch(beto.person, { film: FILM, watched: '2026-10-01', rating: 5 }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(beto.person, {
      film: FILM,
      watched: '2026-11-10',
      rating: 9,
      rewatch: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    watch(caio.person, { film: FILM, watched: '2026-11-15', rating: 6 }),
    {},
    caio.as,
  )
  await fixture.ok(
    watch(eva.person, { film: FILM, watched: '2026-11-19' }),
    {},
    eva.as,
  )

  const friends = await fixture.ok(
    friendsWatched({ film: FILM, viewer: 'ana' }),
  )

  expect(friends.friends.map((f) => [f.person.handle, f.entry.rating])).toEqual(
    [
      ['eva', null],
      ['caio', 6],
      ['beto', 9],
    ],
  )
  expect(friends.average).toBe(7.5)
})

test('a followed Pessoa who closes her Perfil drops out, and nobody logged in has no friends', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(watch(beto.person, { film: FILM, rating: 7 }), {}, beto.as)
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  const closed = await fixture.ok(friendsWatched({ film: FILM, viewer: 'ana' }))
  const nobody = await fixture.ok(friendsWatched({ film: FILM, viewer: null }))

  expect(closed.friends).toEqual([])
  expect(nobody).toEqual({ film: FILM, friends: [], average: null })
})
// Film social

// "Em N Listas" and "Nos Favoritos de" (#1174, map #1173): on a film's
// page, the public Listas that hold the film and the Pessoas who have it
// among their Favoritos, the ones of whom she follows first; and the
// Favoritos on the Perfil. Every one goes through the visibility rule.

const OTHER = 'tt9000102'

/** A new Conta and her own Pessoa. */

/** Ana, who follows Beto, and Caio and Dani, whom she does not. */
const four = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  const dani = await signUp(fixture, 'dani', 'Dani')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  return { ana, beto, caio, dani }
}

const favorite = (
  fixture: Fixture,
  who: { person: string; as: RunOptions },
  films: readonly string[],
) => fixture.ok(favoritesSet({ person: who.person, films }), {}, who.as)

const fiveLists = async (
  fixture: Fixture,
  { ana, beto, caio, dani }: Awaited<ReturnType<typeof four>>,
) => {
  const ofCaio = await fixture.ok(
    listCreate({ title: 'Faróis', items: [{ film: FILM }, { film: OTHER }] }),
    {},
    caio.as,
  )
  const ofBeto = await fixture.ok(
    listCreate({ title: 'Mar', ranked: true, items: [{ film: FILM }] }),
    {},
    beto.as,
  )
  await fixture.ok(
    listCreate({
      title: 'Segredo',
      visibility: 'private',
      items: [{ film: FILM }],
    }),
    {},
    dani.as,
  )
  await fixture.ok(
    listCreate({
      title: 'Minha, privada',
      visibility: 'private',
      items: [{ film: FILM }],
    }),
    {},
    ana.as,
  )
  await fixture.ok(
    listCreate({ title: 'Outro', items: [{ film: OTHER }] }),
    {},
    dani.as,
  )
  return { ofBeto, ofCaio }
}

// Em N Listas:
test('lists the public Listas with the film, whom she follows first', async () => {
  const fixture = useFixture()
  const { ofBeto, ofCaio } = await fiveLists(fixture, await four(fixture))

  const lists = await fixture.ok(listsWithFilm({ film: FILM, viewer: 'ana' }))

  expect(lists).toEqual({
    film: FILM,
    title: 'O Farol de Areia',
    kind: 'film',
    page: 1,
    total: 2,
    more: false,
    lists: [
      {
        id: ofBeto.id,
        title: 'Mar',
        owner: { handle: 'beto', name: 'Beto' },
        films: 1,
        ranked: true,
        followed: true,
      },
      {
        id: ofCaio.id,
        title: 'Faróis',
        owner: { handle: 'caio', name: 'Caio' },
        films: 2,
        ranked: false,
        followed: false,
      },
    ],
  })
  const short = await fixture.ok(
    listsWithFilm({ film: FILM, viewer: null, pageSize: 1 }),
  )
  expect(short).toMatchObject({ total: 2, more: true })
  expect(short.lists.map((list) => list.followed)).toEqual([false])
  const second = await fixture.ok(
    listsWithFilm({ film: FILM, viewer: null, pageSize: 1, page: 2 }),
  )
  expect(second).toMatchObject({ page: 2, more: false })
  expect(second.lists).toHaveLength(1)
})

test('a closed Perfil, a Bloqueio and an Oculto keep a Lista out', async () => {
  const fixture = useFixture()
  const { ana, beto, caio, dani } = await four(fixture)
  for (const who of [beto, caio, dani])
    await fixture.ok(
      listCreate({ title: `De ${who.person}`, items: [{ film: FILM }] }),
      {},
      who.as,
    )
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )
  await fixture.ok(block({ handle: 'ana' }), {}, caio.as)
  const path = `people/${ana.person}.md`
  fixture.docs.write(
    path,
    fixture.docs.read(path).replace(/^---\n/, '---\nadmin: true\n'),
  )
  await fixture.ok(profileHide({ handle: 'dani', reason: 'spam' }), {}, ana.as)

  const owners = async (viewer: string | null) =>
    (await fixture.ok(listsWithFilm({ film: FILM, viewer }))).lists.map(
      (list) => list.owner.handle,
    )

  // An admin passes the Oculto, never the closed Perfil or the Bloqueio.
  expect(await owners('ana')).toEqual(['dani'])
  expect(await owners(null)).toEqual(['caio'])
  expect(await owners('beto')).toEqual(['beto', 'caio'])
  const unknown = await fixture.ok(
    listsWithFilm({ film: 'tt0000001', viewer: null }),
  )
  expect(unknown).toMatchObject({ title: null, total: 0, lists: [] })
})

// Nos Favoritos de:
test('names who has the film among the Favoritos, Amigos and Todos', async () => {
  const fixture = useFixture()
  const { ana, beto, caio, dani } = await four(fixture)
  await favorite(fixture, beto, [OTHER, FILM])
  await favorite(fixture, caio, [FILM])
  await favorite(fixture, dani, [OTHER])
  // A Pessoa without her own Conta has no Perfil: her Favoritos stay hers.
  await fixture.ok(favoritesSet({ person: 'iara', films: [FILM] }))

  expect(await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' }))).toEqual({
    film: FILM,
    total: 2,
    friends: [{ handle: 'beto', name: 'Beto' }],
    everyone: [
      { handle: 'beto', name: 'Beto' },
      { handle: 'caio', name: 'Caio' },
    ],
  })
  expect(await fixture.ok(favoritedBy({ film: FILM, viewer: null }))).toEqual({
    film: FILM,
    total: 2,
    friends: [],
    everyone: [
      { handle: 'beto', name: 'Beto' },
      { handle: 'caio', name: 'Caio' },
    ],
  })

  await favorite(fixture, caio, [])
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )
  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
  ).toMatchObject({ total: 0, everyone: [] })
  // She still sees herself.
  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'beto' })),
  ).toMatchObject({ total: 1, everyone: [{ handle: 'beto', name: 'Beto' }] })
  void ana
})

test('a Bloqueio hides her Favoritos, and the reload brings the files in', async () => {
  const fixture = useFixture()
  const { ana, beto } = await four(fixture)
  await favorite(fixture, beto, [FILM])
  const db = new DatabaseSync(fixture.database)
  db.exec('DELETE FROM favorites')
  db.close()
  await fixture.ok(reloadData)
  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
  ).toMatchObject({ total: 1, friends: [{ handle: 'beto', name: 'Beto' }] })

  await fixture.ok(block({ handle: 'ana' }), {}, beto.as)

  expect(
    await fixture.ok(favoritedBy({ film: FILM, viewer: 'ana' })),
  ).toMatchObject({ total: 0, friends: [], everyone: [] })
  void ana
})

// o Perfil:
test('shows her Favoritos in her order', async () => {
  const fixture = useFixture()
  const { beto } = await four(fixture)
  await favorite(fixture, beto, [OTHER, FILM])

  const profile = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: null }),
  )

  expect(profile.favorites.map((f) => f.film)).toEqual([OTHER, FILM])
  expect(profile.favorites[1]).toEqual({
    film: FILM,
    title: 'O Farol de Areia',
    year: 2012,
  })
})
