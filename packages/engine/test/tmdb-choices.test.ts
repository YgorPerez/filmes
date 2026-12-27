// What she chooses about the people and the studios only TMDB has (#3820,
// ADR 0022): the filters, the Veto and the Declarado, before and after
// Wikidata says who they are.

import { describe, expect, test } from 'vite-plus/test'
import {
  browseCatalog,
  browseCount,
  exportMyData,
  makeEngine,
  namePage,
  personState,
  personVeto,
  personView,
  recommend,
  recommendSession,
  releases,
  restoreMyData,
  searchCatalog,
  searchFilterItems,
  signIn,
} from '../src/index.ts'
import { measureQueries } from './measure-queries.ts'
import {
  GUARDIOES,
  HELENA,
  HELENAS,
  match,
  NILO,
  NILOS,
  NINE,
  NINES,
  type Tmdb,
  useCredits,
  useTmdb,
  wikidataSays,
} from './tmdb-support.ts'

const idsOf = (films: ReadonlyArray<{ id: string }>) =>
  films.map(({ id }) => id).toSorted()

const browsed = async (tmdb: Tmdb, include: object, exclude: object = {}) =>
  idsOf((await tmdb.ok(browseCatalog({ include, exclude, limit: 60 }))).films)

const asTeo = { owner: 'teo' }
const recommended = async (tmdb: Tmdb, more: object = {}) =>
  (await tmdb.ok(recommend({ attendees: ['teo'], count: 500, ...more }), asTeo))
    .films

const veto = (tmdb: Tmdb, target: string) =>
  tmdb.ok(personVeto({ person: 'teo', text: 'nunca', target }), asTeo)

const state = (tmdb: Tmdb, target = NILO) =>
  tmdb.ok(
    personState({
      person: 'teo',
      text: 'adoro o jeito dele',
      target,
      reaction: 'love',
    }),
    asTeo,
  )

/** The films whose Evidência tells Teo's Declarado, with the texts. */
const told = async (tmdb: Tmdb) =>
  Object.fromEntries(
    (await recommended(tmdb))
      .map(({ id, evidence }) => [
        id,
        evidence['teo']!.flatMap(({ text }) =>
          text.includes('adoro o jeito dele') ? [text] : [],
        ),
      ])
      .filter(([, texts]) => texts!.length > 0),
  ) as Record<string, string[]>

describe('the filters', () => {
  test('of Explorar find them by name and give their titles', async () => {
    const tmdb = await useCredits()

    const { people } = await tmdb.ok(
      searchCatalog({ query: 'nilo', kinds: ['person'] }),
    )
    expect(people).toMatchObject([
      { id: NILO, label: 'Nilo Faria', links: ['director'] },
    ])
    expect(await tmdb.ok(searchFilterItems('studios', 'casa n'))).toEqual([
      { id: NINE, label: 'Casa Nove', exact: false },
    ])
    expect(await browsed(tmdb, { people: [NILO] })).toEqual(NILOS)
    expect(await browsed(tmdb, { studios: [NINE] })).toEqual(NINES)
    expect(
      await browsed(tmdb, { people: [NILO] }, { studios: [NINE] }),
    ).toEqual(['tt9000103', 'tt9000201'])
  })
})

describe('two of one name', () => {
  test('are told apart, and the known one still answers alone', async () => {
    const tmdb = await useCredits()

    const { people } = await tmdb.ok(
      searchCatalog({ query: 'Helena Prado', kinds: ['person'] }),
    )
    const only = await tmdb.ok(
      searchCatalog({
        query: 'Helena Prado',
        kinds: ['person'],
        onlyCatalog: true,
      }),
    )
    const composers = await tmdb.ok(searchFilterItems('composers', 'Bia Moura'))

    expect(people.map(({ id }) => id)).toEqual([HELENA, 'tmdb-person-901'])
    expect(people[1]!.knownFor.map(({ id }) => id)).toEqual(['tt9000202'])
    expect(only.people.map(({ id }) => id)).toEqual([HELENA])
    expect(composers).toHaveLength(2)
    expect(new Set(composers.map((one) => one.knownFor![0]!.id)).size).toBe(2)
  })
})

describe('in the Recomendação', () => {
  test('a Sessão with him, or by the studio, has their titles alone', async () => {
    const tmdb = await useCredits()

    const withNilo = await recommended(tmdb, { withPeople: [NILO] })
    const ofNine = await recommended(tmdb, {
      filters: { include: { studios: [NINE] } },
    })

    expect(idsOf(withNilo)).toEqual(NILOS)
    expect(idsOf(ofNine)).toEqual(NINES)
  })

  test.for([
    [NILO, NILOS, 'Nilo Faria'],
    [NINE, NINES, 'Casa Nove'],
  ] as const)(
    'a Veto on %s takes its titles out, and nothing else',
    async ([target, films, label]) => {
      const tmdb = await useCredits()
      const before = idsOf(await recommended(tmdb))

      const { veto: kept } = await veto(tmdb, target)

      expect(kept.label).toBe(label)
      expect(before).toEqual(expect.arrayContaining([...films]))
      expect(idsOf(await recommended(tmdb))).toEqual(
        before.filter((id) => !films.includes(id as never)),
      )
    },
  )

  test('with no such choice asks nothing of TMDB, and with any asks once for the Vetos and once for the Declarados', async () => {
    const tmdb = await useCredits()
    const queries = async () => {
      const engine = makeEngine({ ...tmdb.fixture.vars, ...tmdb.vars })
      let asked = 0
      await measureQueries(
        () => engine.run(searchCatalog({ query: 'farol' })),
        () => engine.run(recommend({ attendees: ['teo'] }), asTeo),
        (sql) => {
          if (/creditos_tmdb|itens_tmdb/.test(sql)) asked++
        },
      ).finally(engine.dispose)
      return asked
    }

    const none = await queries()
    await veto(tmdb, NILO)
    await state(tmdb, 'tmdb-person-902')
    const one = await queries()
    await veto(tmdb, NINE)
    await state(tmdb, 'tmdb-person-903')
    const two = await queries()

    expect([none, one, two]).toEqual([0, 2, 2])
  })

  test('a Declarado counts once for each of his titles', async () => {
    const tmdb = await useCredits()

    await state(tmdb)

    expect(await told(tmdb)).toEqual({
      tt9000102: ['disse "adoro o jeito dele"; dirigido por Nilo Faria'],
      tt9000103: ['disse "adoro o jeito dele"; dirigido por Nilo Faria'],
      tt9000201: ['disse "adoro o jeito dele"; montagem: Nilo Faria'],
    })
  })

  test('a Declarado names him as the director, whatever else he did', async () => {
    const tmdb = useTmdb()
    await tmdb.rebuildWith(
      'creditos_tmdb',
      'filme_id,tipo,tmdb_id,papel,nome,fonte,data',
      ...['originalAuthor', 'casting', 'director'].map(
        (role) => `tt9000102,person,900,${role},Nilo Faria,TMDB,2026-11-20`,
      ),
    )

    await state(tmdb)

    expect(await told(tmdb)).toEqual({
      tt9000102: ['disse "adoro o jeito dele"; dirigido por Nilo Faria'],
    })
  })
})

describe("a studio of the Catálogo, with TMDB's credits (#4149)", () => {
  /** Estúdio Aurora, whom Wikidata credits on no film of these. */
  const AURORA = 'Q9055807'
  const isNine = (tmdb: Tmdb) => wikidataSays(tmdb, `company,950,${AURORA}`)
  const session = async (tmdb: Tmdb, more: object) =>
    tmdb.ok(recommendSession({ attendees: ['teo'], ...more }), asTeo)

  test('a Sessão by it has the titles of its page, and the count before it says as many', async () => {
    const tmdb = await useCredits()
    await isNine(tmdb)
    const filters = { include: { studios: [AURORA] } }

    const opened = await session(tmdb, { filters })
    const redone = await session(tmdb, { session: opened.session.id })
    const { total } = await tmdb.ok(
      browseCount({ ...filters, candidates: true }),
    )

    expect(idsOf(opened.films)).toEqual(NINES)
    expect(idsOf(redone.films)).toEqual(NINES)
    expect(total).toBe(NINES.length)
  })

  test('a film kept by a refazer stays when only TMDB credits the excluded studio on it', async () => {
    const tmdb = await useCredits()
    const opened = await session(tmdb, {
      count: 60,
      filters: { exclude: { studios: [AURORA] } },
    })
    // The two per director leave one of the studio's.
    const shown = idsOf(opened.films).find((id) => NINES.includes(id))!
    await isNine(tmdb)
    const redo = async (more: object) =>
      idsOf(
        (
          await session(tmdb, {
            session: opened.session.id,
            count: 60,
            ...more,
          })
        ).films,
      )

    expect(await redo({ keep: [shown] })).toContain(shown)
    expect(await redo({})).not.toContain(shown)
  })
})

describe('someone of a Lançamento', () => {
  test('is found, and is in the filter, as soon as the title comes in', async () => {
    const tmdb = useTmdb()
    await tmdb.ok(releases({}))

    const { people } = await tmdb.ok(
      searchCatalog({ query: 'whitfield', kinds: ['person'] }),
    )

    expect(people.map(({ id }) => id)).toEqual(['tmdb-person-502'])
    expect(await browsed(tmdb, { people: ['tmdb-person-502'] })).toEqual([
      GUARDIOES,
    ])
  })
})

/** Whom Wikidata has only as an editor. */
const EDITOR = 'Q9381111'
/** TMDB's 900 is `item`: the cast of one film and the editor of another. */
const credit = async (tmdb: Tmdb, item: string) => {
  await tmdb.rebuildWith(
    'creditos_tmdb',
    'filme_id,tipo,tmdb_id,papel,nome,fonte,data',
    'tt9000201,person,900,cast,Nilo Faria,TMDB,2026-11-20',
    'tt9000202,person,900,editor,Nilo Faria,TMDB,2026-11-20',
  )
  await wikidataSays(tmdb, `person,900,${item}`)
}
const opens = async (tmdb: Tmdb, more: object) =>
  tmdb.ok(recommendSession({ attendees: ['teo'], count: 60, ...more }), asTeo)

test("a Sessão with a person of the Catálogo has TMDB's credits in the roles that count, and the count before it says as many (#4227)", async () => {
  const tmdb = useTmdb()
  await credit(tmdb, HELENA)
  const filters = { include: { people: [HELENA] } }

  const opened = await opens(tmdb, { withPeople: [HELENA] })
  const redone = await opens(tmdb, { session: opened.session.id })
  const filtered = await opens(tmdb, { filters })
  const { total } = await tmdb.ok(browseCount({ ...filters, candidates: true }))

  expect(idsOf(opened.films)).toContain('tt9000201')
  expect(idsOf(opened.films)).not.toContain('tt9000202')
  expect(idsOf(redone.films)).toEqual(idsOf(opened.films))
  expect(idsOf(filtered.films)).toEqual(idsOf(opened.films))
  expect(total).toBe(opened.films.length)
})

test('someone only TMDB credits in one of those roles is taken, and with none is not (#4227)', async () => {
  const tmdb = useTmdb()
  await credit(tmdb, EDITOR)

  expect(idsOf(await recommended(tmdb, { withPeople: [EDITOR] }))).toEqual([
    'tt9000201',
  ])
  expect(await tmdb.ok(namePage({ id: EDITOR }))).toMatchObject({
    withPeople: true,
  })
  const without = await useTmdb().run(
    recommend({ attendees: ['teo'], withPeople: [EDITOR] }),
    asTeo,
  )
  expect(without.output).toMatchObject({ error: { code: 'unknown_target' } })
})

test('a film kept by a refazer stays when only TMDB credits the excluded person on it (#4227)', async () => {
  const tmdb = useTmdb()
  const opened = await opens(tmdb, {
    filters: { exclude: { people: [HELENA] } },
  })
  expect(idsOf(opened.films)).toContain('tt9000201')
  await tmdb.rebuildWith(
    'creditos_tmdb',
    'filme_id,tipo,tmdb_id,papel,nome,fonte,data',
    'tt9000201,person,900,cast,Nilo Faria,TMDB,2026-11-20',
  )
  await match(tmdb)
  const redo = async (more: object) =>
    idsOf((await opens(tmdb, { session: opened.session.id, ...more })).films)

  expect(await redo({ keep: ['tt9000201'] })).toContain('tt9000201')
  expect(await redo({})).not.toContain('tt9000201')
})

describe('her data', () => {
  const signUp = async (tmdb: Tmdb, name: string) => {
    const email = `${name.toLowerCase()}@example.org`
    const result = await tmdb.ok(signIn({ sub: `sub-${name}`, email, name }))
    if (result.kind !== 'account') throw new Error('no account')
    const { account, login } = result
    return {
      account,
      person: login.person,
      as: { account, owner: login.person },
      author: { name, email },
    }
  }

  test('leaves and comes back with the choices, one per entity', async () => {
    const tmdb = await useCredits()
    const ana = await signUp(tmdb, 'Ana')
    const beto = await signUp(tmdb, 'Beto')
    for (const target of [NILO, NINE])
      await tmdb.ok(
        personVeto({ person: ana.person, text: 'nunca', target }),
        ana.as,
      )
    await tmdb.ok(
      personState({
        person: ana.person,
        text: 'gosto dele',
        target: NILO,
        reaction: 'like',
      }),
      ana.as,
    )
    const { content: zip } = await tmdb.ok(
      exportMyData({ account: ana.account }),
    )
    await match(tmdb)
    // Beto already vetoed the one Nilo turned out to be.
    await tmdb.ok(
      personVeto({ person: beto.person, text: 'não', target: HELENA }),
      beto.as,
    )
    const restore = () =>
      tmdb.ok(
        restoreMyData({ account: beto.account, zip, author: beto.author }),
        beto.as,
      )

    const first = await restore()
    const again = await restore()

    const { vetoes, stated } = await tmdb.ok(personView(beto.person), beto.as)
    expect(first.added).toMatchObject({ vetoes: 1, stated: 1 })
    expect(again.added).toMatchObject({ vetoes: 0, stated: 0 })
    expect(vetoes.map(({ target }) => target)).toEqual([HELENA, NINE])
    expect(stated.map(({ target }) => target)).toEqual([NILO])
  })
})

describe('after Wikidata says who he is', () => {
  /** His titles by both words, each once. */
  const both = [...HELENAS, 'tt9000201']

  test('the filter gives the titles of both, each once', async () => {
    const tmdb = await useCredits()
    await match(tmdb)

    const films = await browsed(tmdb, { people: [NILO] })
    const { people } = await tmdb.ok(
      searchCatalog({ query: 'Nilo Faria', kinds: ['person'] }),
    )

    expect(films.filter((id) => both.includes(id))).toEqual(both)
    expect(new Set(films).size).toBe(films.length)
    expect(films).toEqual(
      expect.arrayContaining(await browsed(tmdb, { people: [HELENA] })),
    )
    // His name on TMDB is not Helena's: it still finds him, once.
    expect(people.map(({ id }) => id)).toEqual([NILO])
  })

  test('the Veto takes out the titles of both, and is one with the entity', async () => {
    const tmdb = await useCredits()
    await veto(tmdb, NILO)
    await match(tmdb)

    const films = idsOf(await recommended(tmdb))
    const again = await veto(tmdb, HELENA)
    const teo = await tmdb.ok(personView('teo'), asTeo)

    expect(films.filter((id) => both.includes(id))).toEqual([])
    expect(films.length).toBeGreaterThan(10)
    expect(again.new).toBe(false)
    expect(teo.vetoes.map(({ target }) => target)).toEqual([NILO])
  })

  test('the Declarado counts once for each title, by the name of the entity', async () => {
    const tmdb = await useCredits()
    await state(tmdb)
    const before = await told(tmdb)
    await match(tmdb)

    const after = await told(tmdb)
    const page = await tmdb.ok(namePage({ id: HELENA, viewer: 'teo' }), asTeo)

    expect(Object.keys(after)).toEqual(
      expect.arrayContaining(Object.keys(before)),
    )
    expect(Object.keys(after).length).toBeGreaterThan(3)
    for (const texts of Object.values(after)) expect(texts).toHaveLength(1)
    expect(after['tt9000102']).toEqual([
      'disse "adoro o jeito dele"; dirigido por Helena Prado',
    ])
    expect(page.viewer!.statements).toHaveLength(1)
  })

  test('the open Sessão is done again with its filters', async () => {
    const tmdb = await useCredits()
    const opened = await tmdb.ok(
      recommendSession({
        attendees: ['teo'],
        withPeople: [NILO],
        filters: { exclude: { studios: [NINE] } },
      }),
      asTeo,
    )
    await match(tmdb)

    const redone = await tmdb.ok(
      recommendSession({
        attendees: ['teo'],
        session: opened.session.id,
        count: 20,
      }),
      asTeo,
    )

    expect(idsOf(opened.films)).toEqual(['tt9000103', 'tt9000201'])
    const found = idsOf(redone.films)
    expect(found).toEqual(
      expect.arrayContaining(['tt9000101', 'tt9000103', 'tt9000201']),
    )
    expect(found.some((id) => NINES.includes(id))).toBe(false)
    expect(new Set(found).size).toBe(found.length)
  })
})
