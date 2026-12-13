// Progress on her own Listas (#631, map #586): seen / total for each Lista
// she made and each one of whom she follows, and `personStats` narrowed to
// a Lista, whose set is its films she saw. A Lista counts only when she and
// whoever asks may both see it. Maré Baixa (102) is Drama and Romance, O
// Farol de Areia (101) and Cidade de Vidro (103) Drama (tests/fixture/
// LEIAME.md, "Estatísticas").
import { expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  claimByLink,
  createClaimLink,
  follow,
  listCreate,
  personSeen,
  personStats,
  signIn,
  type RunOptions,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = { account: result.account, owner: result.login.person }
  return { person: result.login.person, as }
}

const saw = async (
  fixture: Fixture,
  person: string,
  films: ReadonlyArray<string>,
) => {
  for (const film of films)
    await fixture.ok(personSeen({ person, film, author: AUTHOR }))
}

const items = (films: ReadonlyArray<string>) => films.map((film) => ({ film }))

// personStats progress on Listas:
test('a Lista of 4 films with 2 seen, and the genres of the Lista', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await saw(fixture, ana.person, ['tt9000101', 'tt9000102', 'tt9000201'])
  const list = await fixture.ok(
    listCreate({
      title: 'Brasileiros',
      items: items(['tt9000101', 'tt9000102', 'tt9000103', 'tt9000402']),
    }),
    {},
    ana.as,
  )

  const all = await fixture.ok(
    personStats({ person: ana.person, period: 'all' }),
    {},
    ana.as,
  )
  expect(all.list).toBeNull()
  expect(all.progress.filmLists).toMatchObject([
    {
      id: list.id,
      title: 'Brasileiros',
      owner: 'ana',
      ownerName: 'Ana',
      seen: 2,
      total: 4,
      titles: [
        { filmId: 'tt9000103', seen: false },
        { filmId: 'tt9000402', seen: false },
        { filmId: 'tt9000101', seen: true },
        { filmId: 'tt9000102', seen: true },
      ],
    },
  ])

  const onList = await fixture.ok(
    personStats({ person: ana.person, period: 'all', list: list.id }),
    {},
    ana.as,
  )
  // Only O Farol de Areia and Maré Baixa: Ponte Aérea (201) is not on it.
  expect(onList.list).toEqual({
    id: list.id,
    title: 'Brasileiros',
    owner: 'ana',
  })
  expect(onList.totals.films).toBe(2)
  expect(onList.genres.mostWatched.map((g) => [g.label, g.films])).toEqual([
    ['Drama', 2],
    ['Romance', 1],
  ])
})

test('the Listas of whom she follows count while public; an empty one is out', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  const caio = await signUp(fixture, 'caio', 'Caio')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  await saw(fixture, ana.person, ['tt9000101'])
  const create = (
    as: RunOptions,
    title: string,
    films: ReadonlyArray<string>,
    visibility: 'public' | 'private' = 'public',
  ) =>
    fixture.ok(listCreate({ title, items: items(films), visibility }), {}, as)
  const mine = await create(ana.as, 'Zebra', ['tt9000101'], 'private')
  await create(ana.as, 'Vazia', [])
  const his = await create(beto.as, 'Do Beto', ['tt9000101', 'tt9000102'])
  await create(beto.as, 'Só dele', ['tt9000101'], 'private')
  await create(caio.as, 'Do Caio', ['tt9000101'])

  const { progress } = await fixture.ok(
    personStats({ person: ana.person, period: 'all' }),
    {},
    ana.as,
  )

  // Hers first, even after his by title.
  expect(progress.filmLists).toMatchObject([
    {
      id: mine.id,
      title: 'Zebra',
      owner: 'ana',
      ownerName: 'Ana',
      seen: 1,
      total: 1,
    },
    {
      id: his.id,
      title: 'Do Beto',
      owner: 'beto',
      ownerName: 'Beto',
      seen: 1,
      total: 2,
    },
  ])
})

test('a keeper never sees her private Lista in her stats', async () => {
  const fixture = useFixture()
  const vera = await fixture.ok(
    signIn({ sub: 'g-vera', email: 'vera@example.org', name: null }),
  )
  if (vera.kind !== 'account') throw new Error('no account')
  const asVera: RunOptions = { account: vera.account, owner: 'vera' }
  const { token } = await fixture.ok(
    createClaimLink({ person: 'teo' }),
    {},
    asVera,
  )
  const teo = await fixture.ok(
    claimByLink({
      token,
      identity: { sub: 'g-teo', email: 'teo@example.org', name: null },
    }),
  )
  if (teo.kind !== 'account') throw new Error('no account')
  const asTeo: RunOptions = { account: teo.account, owner: 'teo' }
  const secret = await fixture.ok(
    listCreate({
      title: 'Segredo',
      items: items(['tt9000101']),
      visibility: 'private',
    }),
    {},
    asTeo,
  )

  const his = await fixture.ok(
    personStats({ person: 'teo', period: 'all' }),
    {},
    asTeo,
  )
  expect(his.progress.filmLists.map((l) => l.title)).toEqual(['Segredo'])

  const kept = await fixture.ok(
    personStats({ person: 'teo', period: 'all' }),
    {},
    asVera,
  )
  expect(kept.progress.filmLists).toEqual([])
  const narrowed = await fixture.run(
    personStats({ person: 'teo', period: 'all', list: secret.id }),
    {},
    asVera,
  )
  expect(narrowed.output).toMatchObject({ error: { code: 'not_found' } })
})

test('Galeria shows the missing films of a Lista only to someone who can see it', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await saw(fixture, ana.person, ['tt9000101'])
  const list = await fixture.ok(
    listCreate({
      title: 'Minha lista',
      visibility: 'private',
      items: items(['tt9000101', 'tt9000102']),
    }),
    {},
    ana.as,
  )
  const request = { filmList: list.id, seen: 'unseen' } as const
  const page = await fixture.ok(browseCatalog(request), {}, ana.as)
  expect(page.films.map((f) => f.id)).toEqual(['tt9000102'])
  expect(await fixture.ok(browseCount(request), {}, ana.as)).toEqual({
    total: 1,
  })
  const denied = await fixture.run(
    browseCatalog({ filmList: list.id }),
    {},
    beto.as,
  )
  expect(denied.output).toMatchObject({ error: { code: 'not_found' } })
})

test('ten missing titles leave room for seen films and keep the full Lista count', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await saw(fixture, ana.person, ['tt9000101'])
  await fixture.ok(
    listCreate({
      title: 'Doze filmes',
      items: items([
        'tt9000101',
        'tt9000102',
        'tt9000103',
        'tt9000104',
        'tt9000105',
        'tt9000106',
        'tt9000201',
        'tt9000202',
        'tt9000203',
        'tt9000301',
        'tt9000302',
        'tt9000303',
      ]),
    }),
    {},
    ana.as,
  )
  const { progress } = await fixture.ok(
    personStats({ person: 'ana', period: 'all' }),
    {},
    ana.as,
  )
  const list = progress.filmLists[0]!
  expect(list).toMatchObject({ seen: 1, total: 12 })
  expect(list.titles).toHaveLength(11)
  expect(list.titles.filter((film) => !film.seen)).toHaveLength(10)
  expect(list.titles.at(-1)).toMatchObject({ filmId: 'tt9000101', seen: true })
})
