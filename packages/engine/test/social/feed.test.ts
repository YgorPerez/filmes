import { AUTHOR, signUp } from '../data/accounts.ts'
import { expect, test, describe } from 'vite-plus/test'
import {
  block,
  diaryAdd,
  diaryEdit,
  feed,
  follow,
  listCreate,
  listEdit,
  setProfilePublic,
  unfollow,
  type FeedItem,
  type RunOptions,
  consult,
  diaryEntry,
  diaryList,
  diaryRemove,
  personCreate,
  publicProfile,
  confirmTonight,
  feedWatched,
  personRate,
  profileWatched,
  recommendSession,
  recordFeedback,
  setShowWatched,
  watchedMark,
  comment,
  commentRemove,
  deleteMyAccount,
  exportMyData,
  flag,
  heart,
  hide,
  publicComments,
  socialCounts,
  socialTarget,
  watchedTarget,
  friendsWatched,
  favoritedBy,
  favoritesSet,
  listsWithFilm,
  profileHide,
  reloadData,
} from '../../src/index.ts'
import {
  FIXTURE_TODAY,
  useFixture,
  type Fixture,
  onSqlite,
} from '../fixture.ts'
import { unzipStored } from '../imports/zip.ts'
import { DatabaseSync } from 'node:sqlite'

const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

const on = (day: string) => ({ FILMES_HOJE: day })

const FILM = 'tt9000101'

// Feed

// The Feed (#598, map #459): what the Pessoas she follows wrote in the
// Diário and the Listas they made or changed, newest first, a page at a
// time, each item through the visibility rule. The Sessão picks and the
// undated watched marks (#1677) are in feed-watched.test.ts.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */

/** What each item is about: the film of an entry, the title of a Lista. */
const what = (items: readonly FeedItem[]) =>
  items.map((item) =>
    item.kind === 'diary'
      ? `${item.person.handle}:${item.entry.film}`
      : item.kind === 'list'
        ? `${item.person.handle}:${item.list.title}`
        : `${item.person.handle}:${item.pick.film}`,
  )

// the Feed:
test('has the public entries of whom she follows, not the private ones nor those of whom she does not', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)

  const shown = await fixture.ok(
    diaryAdd({
      film: 'tt9000101',
      watched: '2026-11-18',
      rating: 9,
      writeup: 'O farol no fim.',
      spoiler: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    diaryAdd({ film: 'tt9000102', visibility: 'private' }),
    {},
    beto.as,
  )
  await fixture.ok(diaryAdd({ film: 'tt9000103' }), {}, caio.as)

  const page = await fixture.ok(feed({ viewer: 'ana' }))

  expect(page).toEqual({
    next: null,
    items: [
      {
        kind: 'diary',
        at: FIXTURE_TODAY,
        person: { handle: 'beto', name: 'Beto' },
        entry: {
          id: shown.id,
          film: 'tt9000101',
          title: shown.title,
          year: expect.any(Number),
          watched: '2026-11-18',
          rating: 9,
          rewatched: false,
          writeup: 'O farol no fim.',
          spoiler: true,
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
  await fixture.ok(diaryAdd({ film: 'tt9000104' }), {}, ana.as)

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
  await fixture.ok(diaryAdd({ film: 'tt9000105' }), on('2026-11-01'), beto.as)
  for (const film of ['tt9000101', 'tt9000102', 'tt9000103'])
    await fixture.ok(diaryAdd({ film }), {}, beto.as)
  await fixture.ok(diaryAdd({ film: 'tt9000104' }), {}, caio.as)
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

test('a later entry on the same day comes before an earlier one, and an edit does not move it', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  const first = await fixture.ok(
    diaryAdd({ film: 'tt9000101' }),
    on('2026-11-18'),
    beto.as,
  )
  for (const film of ['tt9000102', 'tt9000103', 'tt9000104', 'tt9000105'])
    await fixture.ok(diaryAdd({ film }), on('2026-11-18'), beto.as)
  await fixture.ok(diaryEdit({ id: first.id, rating: 7 }), {}, beto.as)

  const { items } = await fixture.ok(feed({ viewer: 'ana' }))

  expect(what(items)).toEqual([
    'beto:tt9000105',
    'beto:tt9000104',
    'beto:tt9000103',
    'beto:tt9000102',
    'beto:tt9000101',
  ])
})

test('unfollowing empties it, and a Perfil closed later drops out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await fixture.ok(follow({ handle: 'caio' }), {}, ana.as)
  await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, beto.as)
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
  await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, beto.as)
  await fixture.ok(listCreate({ title: 'Do Caio' }), {}, caio.as)
  await fixture.ok(diaryAdd({ film: 'tt9000102' }), {}, ana.as)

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

// Diary

// The Diário (#592, map #459): a Pessoa with her own Conta keeps an entry
// per time she watched a film. Each entry is also a Já visto of hers with
// the Fonte "diário", and its Nota a Nota like the rating screen's: editing
// the entry edits that Fato, removing it removes it. Reads go through the
// Visibilidade: a private entry is hers alone.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code and reason. */
const failure = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error
}

/** Her Fatos of the film, from notas and ja_visto. */
const factsOf = async (fixture: Fixture, person: string, film: string) =>
  (
    await fixture.ok(
      consult(
        `SELECT v.fato_id, v.tipo, n.nota, v.data, v.fonte FROM ja_vistos v LEFT JOIN notas n ON n.fato_id = v.fato_id WHERE v.pessoa = '${person}' AND v.filme_id = '${film}' ORDER BY v.data, v.fato_id`,
      ),
    )
  ).rows

// writing the Diário:
test('an entry is a document, and its Nota a Fato of the Fonte "diário"', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  const entry = await fixture.ok(
    diaryAdd({
      film: 'tt9000101',
      watched: '2026-11-18',
      rating: 9,
      writeup: '  O farol   no fim. ',
    }),
    {},
    ana.as,
  )

  expect(entry).toEqual({
    id: '2026-11-20-1',
    author: 'ana',
    film: 'tt9000101',
    title: 'O Farol de Areia',
    watched: '2026-11-18',
    rating: 9,
    rewatched: false,
    writeup: 'O farol   no fim.',
    spoiler: false,
    visibility: 'public',
    created: FIXTURE_TODAY,
    factId: entry.factId,
  })
  expect(entry.factId).toMatch(/^diario:/)
  const file = fixture.docs.read('diary/ana/2026-11-20-1.md')
  expect(file).toContain('film: tt9000101\n')
  expect(file).toContain('O farol   no fim.')
  expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([
    [entry.factId, 'nota', 4.5, '2026-11-18', 'diário'],
  ])
})

test('without a Nota it is a Já visto, dated today when she does not remember', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')

  const entry = await fixture.ok(
    diaryAdd({ film: 'tt9000102', watched: null }),
    {},
    ana.as,
  )

  expect(entry).toMatchObject({ watched: null, rating: null, writeup: null })
  expect(await factsOf(fixture, 'ana', 'tt9000102')).toEqual([
    [entry.factId, 'declarado', null, FIXTURE_TODAY, 'diário'],
  ])
})

test('editing the Nota edits the same Fato; removing the entry removes it', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const added = await fixture.ok(
    diaryAdd({ film: 'tt9000101', rating: 6 }),
    {},
    ana.as,
  )

  const edited = await fixture.ok(
    diaryEdit({
      id: added.id,
      rating: 8,
      spoiler: true,
      writeup: 'Ele morre.',
    }),
    {},
    ana.as,
  )
  expect(edited).toMatchObject({
    id: added.id,
    rating: 8,
    spoiler: true,
    writeup: 'Ele morre.',
    edited: FIXTURE_TODAY,
    factId: added.factId,
  })
  expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([
    [added.factId, 'nota', 4, FIXTURE_TODAY, 'diário'],
  ])

  const unrated = await fixture.ok(
    diaryEdit({ id: added.id, rating: null, writeup: null, watched: null }),
    {},
    ana.as,
  )
  expect(unrated).toMatchObject({
    rating: null,
    writeup: null,
    watched: null,
  })
  expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([
    [added.factId, 'declarado', null, FIXTURE_TODAY, 'diário'],
  ])

  const removed = await fixture.ok(diaryRemove({ id: added.id }), {}, ana.as)
  expect(removed).toEqual({ id: added.id, removed: true })
  expect(await factsOf(fixture, 'ana', 'tt9000101')).toEqual([])
  expect(fixture.docs.exists(`diary/ana/${added.id}.md`)).toBe(false)
})

test('a Revisão is a second entry, and still one Nota in force', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const first = await fixture.ok(
    diaryAdd({ film: 'tt9000101', watched: '2025-01-10', rating: 6 }),
    {},
    ana.as,
  )

  const again = await fixture.ok(
    diaryAdd({
      film: 'tt9000101',
      watched: '2026-11-19',
      rating: 10,
      rewatched: true,
    }),
    {},
    ana.as,
  )

  expect(again).toMatchObject({ id: '2026-11-20-2', rewatched: true })
  expect((await factsOf(fixture, 'ana', 'tt9000101')).length).toBe(2)
  const inForce = await fixture.ok(
    consult(
      "SELECT fato_id, nota FROM notas_vigentes WHERE pessoa = 'ana' AND filme_id = 'tt9000101'",
    ),
  )
  expect(inForce.rows).toEqual([[again.factId, 5]])
  expect(first.factId).not.toBe(again.factId)
})

test('the logged-in Pessoa writes without a Conta, as a script would', async () => {
  const fixture = useFixture()

  const entry = await fixture.ok(
    diaryAdd({ film: 'tt9000103' }),
    {},
    { owner: 'bruno' },
  )

  expect(entry).toMatchObject({ author: 'bruno', watched: FIXTURE_TODAY })
})

test('what it refuses', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const add = (input: Parameters<typeof diaryAdd>[0], as = ana.as) =>
    failure(fixture.run(diaryAdd(input), {}, as))

  expect(await add({ film: 'tt9000101' }, {})).toMatchObject({
    code: 'invalid_usage',
  })
  expect(await add({ film: 'nm0000001' })).toMatchObject({
    code: 'invalid_usage',
  })
  expect(await add({ film: 'tt0000000' })).toMatchObject({
    code: 'unknown_target',
  })
  expect(await add({ film: 'tt9000101', rating: 11 })).toMatchObject({
    code: 'invalid_usage',
  })
  expect(await add({ film: 'tt9000101', watched: 'ontem' })).toMatchObject({
    code: 'invalid_usage',
  })
  expect(await add({ film: 'tt9000101', watched: '2026-11-21' })).toMatchObject(
    { code: 'invalid_usage' },
  )
  expect(
    await add({ film: 'tt9000101', writeup: 'a'.repeat(20_001) }),
  ).toMatchObject({ code: 'invalid_usage' })
})

test('only her own entries are hers to edit or remove', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const entry = await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)

  for (const id of [entry.id, 'nenhuma', '../ana/x'])
    expect(
      await failure(fixture.run(diaryEdit({ id, rating: 3 }), {}, beto.as)),
    ).toMatchObject({ code: 'not_found' })
  expect(
    await failure(fixture.run(diaryRemove({ id: entry.id }), {}, beto.as)),
  ).toMatchObject({ code: 'not_found' })
  expect(fixture.docs.exists(`diary/ana/${entry.id}.md`)).toBe(true)
})

describe('reading the Diário', () => {
  test('a private entry is hers alone; a spoiler comes flagged', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const beto = await signUp(fixture, 'beto', 'Beto')
    const secret = await fixture.ok(
      diaryAdd({ film: 'tt9000101', visibility: 'private' }),
      {},
      ana.as,
    )
    const spoiler = await fixture.ok(
      diaryAdd({ film: 'tt9000102', writeup: 'Ele morre.', spoiler: true }),
      {},
      ana.as,
    )

    for (const viewer of [null, beto.person]) {
      const list = await fixture.ok(diaryList({ handle: 'ana', viewer }))
      expect(list.entries.map((e) => e.id)).toEqual([spoiler.id])
      expect(list.entries[0]).toMatchObject({
        writeup: 'Ele morre.',
        spoiler: true,
      })
      expect(
        await failure(fixture.run(diaryEntry({ id: secret.id, viewer }))),
      ).toMatchObject({ code: 'not_found' })
    }
    const hers = await fixture.ok(diaryList({ handle: 'ana', viewer: 'ana' }))
    expect(hers.entries.map((e) => e.id)).toEqual([spoiler.id, secret.id])
    expect(
      await fixture.ok(diaryEntry({ id: secret.id, viewer: 'ana' })),
    ).toMatchObject({ visibility: 'private' })
    expect(
      (await fixture.ok(publicProfile({ handle: 'ana', viewer: null }))).counts
        .diary,
    ).toBe(1)
  })

  test('newest watched first, a page at a time', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    for (const watched of ['2026-01-01', null, '2026-03-01'])
      await fixture.ok(diaryAdd({ film: 'tt9000101', watched }), {}, ana.as)
    const dates = (list: { entries: readonly { watched: string | null }[] }) =>
      list.entries.map((e) => e.watched)

    const all = await fixture.ok(diaryList({ handle: 'ana', viewer: null }))
    expect(dates(all)).toEqual(['2026-03-01', '2026-01-01', null])
    expect(all).toMatchObject({ page: 1, total: 3 })

    const second = await fixture.ok(
      diaryList({ handle: 'ana', viewer: null, page: 2, pageSize: 2 }),
    )
    expect(dates(second)).toEqual([null])
    expect(
      await failure(
        fixture.run(diaryList({ handle: 'ana', viewer: null, page: 0 })),
      ),
    ).toMatchObject({ code: 'invalid_usage' })
  })

  test('a closed Perfil, a Pessoa without a Conta and an unknown handle are not found', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    const entry = await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)
    await fixture.ok(
      setProfilePublic({ person: 'ana', public: false }),
      {},
      ana.as,
    )
    await fixture.ok(personCreate({ name: 'Lia' }), {}, ana.as)

    for (const handle of ['ana', 'lia', 'bruno', 'ninguem'])
      expect(
        await failure(fixture.run(diaryList({ handle, viewer: null }))),
      ).toMatchObject({ code: 'not_found' })
    expect(
      await failure(fixture.run(diaryEntry({ id: entry.id, viewer: null }))),
    ).toMatchObject({ code: 'not_found' })
    expect(
      (await fixture.ok(diaryList({ handle: 'ana', viewer: 'ana' }))).total,
    ).toBe(1)
  })
})

describe('the Diário’s documents', () => {
  test('a file out of the format is invalid_data; one that is not an entry is skipped', async () => {
    const fixture = useFixture()
    const ana = await signUp(fixture, 'ana', 'Ana')
    await fixture.ok(diaryAdd({ film: 'tt9000101' }), {}, ana.as)
    fixture.docs.write('diary/ana/notes.md', 'not an entry')
    fixture.docs.write('diary/ana/old/2026-01-01-1.md', 'not an entry')

    expect(
      (await fixture.ok(diaryList({ handle: 'ana', viewer: null }))).total,
    ).toBe(1)

    fixture.docs.write('diary/ana/2026-11-20-9.md', '---\nfilm: 3\n---\n')
    expect(
      await failure(fixture.run(diaryList({ handle: 'ana', viewer: null }))),
    ).toMatchObject({ code: 'invalid_data' })
  })
})

// Watched

// Everything watched on the public side (#1677, map #1676): the Sessão picks
// on the Feed's timeline, the undated marks in "Também viram" and the
// Perfil's "Já viu", each through the visibility rule and her switch.

/** A new Conta and her own Pessoa. */

/** `ok`, or the error's code. */

/** Ana follows Beto, who rated two films on Dar notas, saw a third without
 * a Nota, wrote one public and one private Diário entry. */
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
  await fixture.ok(diaryAdd({ film: 'tt9000401', rating: 8 }), {}, beto.as)
  await fixture.ok(
    diaryAdd({ film: 'tt9000501', rating: 2, visibility: 'private' }),
    {},
    beto.as,
  )
  return { ana, beto }
}

const films = (marks: readonly { film: string }[]) => marks.map((m) => m.film)

test('Também viram has her undated marks, newest first, with her Nota, and not her Diário', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const page = await fixture.ok(feedWatched({ viewer: 'ana' }))

  expect(page.next).toBeNull()
  expect(page.rows).toHaveLength(1)
  const row = page.rows[0]!
  expect(row.person).toEqual({ handle: 'beto', name: 'Beto' })
  expect(row.total).toBe(3)
  expect(row.films.map((f) => [f.film, f.rating, f.recorded])).toEqual([
    ['tt9000201', 6, '2026-11-12'],
    ['tt9000301', null, '2026-11-12'],
    ['tt9000101', 9, '2026-11-10'],
  ])
  expect(row.films[0]).toMatchObject({ kind: 'film', nights: [] })
})

test('the Perfil shows the same Já viu, counts it, and one film of it opens', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  const profile = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'ana' }),
  )

  expect(films(page.films)).toEqual(['tt9000201', 'tt9000301', 'tt9000101'])
  expect(page.total).toBe(3)
  expect(profile.counts.watched).toBe(3)
  expect(profile.showWatched).toBeUndefined()
  expect(
    await fixture.ok(
      watchedMark({ handle: 'beto', film: 'tt9000101', viewer: 'ana' }),
    ),
  ).toMatchObject({ film: 'tt9000101', rating: 9, nights: [] })
  for (const film of ['tt9000401', 'tt9000501'])
    expect(
      await codeOf(
        fixture.run(watchedMark({ handle: 'beto', film, viewer: 'ana' })),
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

  expect(films(first.films)).toEqual(['tt9000201', 'tt9000301'])
  expect(films(second.films)).toEqual(['tt9000101'])
  expect(second.next).toBeNull()
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: null, limit: 0 })),
    ),
  ).toBe('invalid_usage')
})

test('a told Sessão is a pick on its day, with her Nota that night, naming no other Presente', async () => {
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

  const page = await fixture.ok(feed({ viewer: 'ana' }))
  const watched = await fixture.ok(feedWatched({ viewer: 'ana' }))
  const perfil = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )

  const picks = page.items.filter((item) => item.kind === 'session')
  expect(picks).toEqual([
    {
      kind: 'session',
      at: '2026-11-15',
      person: { handle: 'beto', name: 'Beto' },
      pick: {
        id: expect.stringMatching(/^[0-9a-f]{16}$/),
        film,
        title: expect.any(String),
        year: expect.any(Number),
        kind: 'film',
        day: '2026-11-15',
        rating: 8,
      },
    },
  ])
  expect(JSON.stringify(picks)).not.toContain('caio')
  expect(films(watched.rows[0]!.films)).not.toContain(film)
  expect(perfil.films.find((f) => f.film === film)).toMatchObject({
    nights: ['2026-11-15'],
    recorded: null,
  })
})

test('the confirmed Hoje é este of an open Sessão is a pick too', async () => {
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

  const page = await fixture.ok(feed({ viewer: 'ana' }))

  expect(
    page.items.flatMap((item) =>
      item.kind === 'session'
        ? [[item.pick.film, item.at, item.pick.rating]]
        : [],
    ),
  ).toEqual([[film, '2026-11-18', null]])
})

test('her switch off leaves only the Diário and Listas; only her Conta turns it', async () => {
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
      setShowWatched({ person: 'lia', show: false }),
      {},
      ana.as,
    ),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage', reason: 'not_self' } },
  })
  const off = await fixture.ok(
    setShowWatched({ person: 'beto', show: false }),
    {},
    beto.as,
  )

  expect(off).toEqual({ person: 'beto', show: false, new: true })
  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toEqual([])
  expect(
    (await fixture.ok(feed({ viewer: 'ana' }))).items.map((item) => item.kind),
  ).toEqual(['diary'])
  const page = await fixture.ok(
    profileWatched({ handle: 'beto', viewer: 'ana' }),
  )
  expect(page).toEqual({ films: [], total: 0, next: null })
  const own = await fixture.ok(
    publicProfile({ handle: 'beto', viewer: 'beto' }),
  )
  expect(own.showWatched).toBe(false)
  expect(own.counts.watched).toBe(0)

  await fixture.ok(setShowWatched({ person: 'beto', show: true }), {}, beto.as)
  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toHaveLength(
    1,
  )
})

test('a closed Perfil and a Bloqueio keep her marks out', async () => {
  const fixture = useFixture()
  const { ana, beto } = await setUp(fixture)
  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false }),
    {},
    beto.as,
  )

  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toEqual([])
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
  expect((await fixture.ok(feedWatched({ viewer: 'ana' }))).rows).toEqual([])
  expect(
    await codeOf(
      fixture.run(profileWatched({ handle: 'beto', viewer: 'ana' })),
    ),
  ).toBe('not_found')
})

test('nobody logged in has no Também viram, and a bad page size is invalid usage', async () => {
  const fixture = useFixture()
  await setUp(fixture)

  expect(await fixture.ok(feedWatched({ viewer: null }))).toEqual({
    rows: [],
    next: null,
  })
  expect(
    await codeOf(fixture.run(feedWatched({ viewer: 'ana', limit: 0 }))),
  ).toBe('invalid_usage')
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
  await fixture.ok(diaryAdd({ film: 'tt9000401', rating: 8 }), {}, beto.as)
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

  // Her Diário's film has the entry's own reactions; a film she never saw
  // and a Pessoa nobody is have no mark.
  for (const target of [
    watchedTarget('beto', 'tt9000401'),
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

  await fixture.ok(setShowWatched({ person: 'beto', show: false }), {}, beto.as)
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

  await fixture.ok(setShowWatched({ person: 'beto', show: true }), {}, beto.as)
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
    diaryAdd({
      film: FILM,
      watched: '2026-11-18',
      rating: 8,
      writeup: 'O farol no fim.',
      spoiler: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    diaryAdd({ film: FILM, rating: 3, visibility: 'private' }),
    {},
    caio.as,
  )
  await fixture.ok(diaryAdd({ film: FILM, rating: 10 }), {}, dani.as)
  await fixture.ok(diaryAdd({ film: 'tt9000102', rating: 9 }), {}, beto.as)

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
    diaryAdd({ film: FILM, watched: '2026-10-01', rating: 5 }),
    {},
    beto.as,
  )
  await fixture.ok(
    diaryAdd({
      film: FILM,
      watched: '2026-11-10',
      rating: 9,
      rewatched: true,
    }),
    {},
    beto.as,
  )
  await fixture.ok(
    diaryAdd({ film: FILM, watched: '2026-11-15', rating: 6 }),
    {},
    caio.as,
  )
  await fixture.ok(diaryAdd({ film: FILM, watched: '2026-11-19' }), {}, eva.as)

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
  await fixture.ok(diaryAdd({ film: FILM, rating: 7 }), {}, beto.as)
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
