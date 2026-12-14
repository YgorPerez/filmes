// A watch given in the app (#1742, map #1740): the day she watched it, "o
// que achou" with its spoiler, "só eu" and "já tinha visto", each a watch
// of the Histórico, editable while keeping its id; and a Letterboxd review
// as the text of its watch.

import { expect, test } from 'vite-plus/test'
import {
  history,
  importLetterboxd,
  personCreate,
  personEdit,
  personSeen,
  personStats,
  signIn,
  type RunOptions,
  type Vars,
} from '../../src/index.ts'
import { doc, FIXTURE_TODAY, useFixture, type Fixture } from '../fixture.ts'
import { zipOf } from '../imports/zip.ts'
import { RECORDINGS } from '../sources/support.ts'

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
  const as: RunOptions = { account: result.account, owner: result.login.person }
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
      (await fixture.run(personSeen({ person: 'ana', film: FAROL, ...extra })))
        .output,
    ).toMatchObject({ error: { code: 'invalid_usage' } })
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
