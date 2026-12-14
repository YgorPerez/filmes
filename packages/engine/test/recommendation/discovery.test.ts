import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import {
  panelSliders,
  recommendSession,
  type Recommendation,
  type RecommendRequest,
  type SessionRecommendation,
  type Vars,
  importImdb,
  importLetterboxd,
  makeEngine,
  recommend,
  shelfPage,
  shelves,
  type ShelfPage,
  type Shelf,
  type Shelves,
  tip,
  TIP_POOL,
  type Tip,
  type TipRequest,
  addToCollection,
  billboard,
  billboardModel,
  filmCard,
  filmCards,
  personState,
  sessionRedoRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, weightsWith, film, titles } from './support.ts'
import { zipOf } from '../imports/zip.ts'
import { Effect } from 'effect'
import { RECORDINGS } from '../sources/support.ts'

const BRUNO = { owner: 'bruno' }

const top = async (
  fixture: Fixture,
  request: Parameters<typeof recommend>[0],
) => (await fixture.ok(recommend(request))).films.map((f) => f.id)

// Discovery

// The slider Conhecido do gosto ↔ Descoberta (#488): the share of the
// list that goes to Apostas, from the bottom. The default step is today's
// one Aposta at `[bet] position`. As in `bet.test.ts`, only Bruno has taste
// neighbours, once `[taste_neighbors]` is lowered; with `max_facts` raised
// and their 5 in more films he has no Fact on, more films may be bets.

const NEIGHBOURS = ['k = 50\nmin_shared = 10', 'k = 3\nmin_shared = 5'] as const

/** Bruno's neighbours on; `wide` has them give 5 to three more films no
 * Presente has a Fact on, so up to four may be bets. */
const betVars = (fixture: Fixture, wide = false): Vars => {
  if (wide) {
    const db = new DatabaseSync(fixture.database)
    const insert = db.prepare(
      'INSERT OR REPLACE INTO notas_gosto_movielens VALUES (?, ?, 5.0)',
    )
    for (const user of [10, 20, 30])
      for (const film of ['tt9000602', 'tt9000801', 'tt9000901'])
        insert.run(user, film)
    db.close()
  }
  return weightsWith(fixture, ...NEIGHBOURS)
}

const bruno = (
  fixture: Fixture,
  vars: Vars,
  request: Partial<RecommendRequest> = {},
) =>
  engineRecommendation(
    fixture,
    { attendees: ['bruno'], seed: '2026-11-20-bruno', ...request },
    vars,
  )

const bets = (out: Recommendation) =>
  out.films.filter((f) => f.bet).map((f) => f.position)

describe('the slider Conhecido do gosto ↔ Descoberta', () => {
  test('panelSliders gives its shares', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'discovery')).toEqual({
      name: 'discovery',
      label: 'Conhecido do gosto ↔ Descoberta',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'só o conhecido', value: 0 },
        { step: 2, label: '10% de apostas', value: 0.1 },
        { step: 3, label: '20% de apostas', value: 0.2 },
        { step: 4, label: '40% de apostas', value: 0.4 },
        { step: 5, label: '60% de apostas', value: 0.6 },
      ],
    })
  })

  test('the default step is today’s one Aposta at its place', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const plain = await bruno(fixture, vars, { count: 10 })

    expect(
      await bruno(fixture, vars, { count: 10, panel: { discovery: 3 } }),
    ).toEqual(plain)
    expect(bets(plain)).toEqual([5])
  })

  test('step 1 has no Aposta', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture)
    const out = await bruno(fixture, vars, { panel: { discovery: 1 } })

    expect(bets(out)).toEqual([])
    expect(out.films).toHaveLength(5)
  })

  test('step 5 on 5 films puts 3 different Apostas at the bottom', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const out = await bruno(fixture, vars, { panel: { discovery: 5 } })

    expect(bets(out)).toEqual([3, 4, 5])
    const ids = out.films.filter((f) => f.bet).map((f) => f.id)
    expect(new Set(ids).size).toBe(3)
    // The Regra's first two are the same as without the Apostas.
    const known = await bruno(fixture, vars, { panel: { discovery: 1 } })
    expect(out.films.slice(0, 2).map((f) => f.id)).toEqual(
      known.films.slice(0, 2).map((f) => f.id),
    )
  })

  test('with fewer films that may be bets, the Regra fills the rest', async () => {
    const fixture = useFixture()
    const out = await bruno(fixture, betVars(fixture), {
      panel: { discovery: 5 },
    })

    expect(bets(out)).toEqual([3])
    expect(out.films).toHaveLength(5)
  })

  test('the Session keeps every Aposta, and a refazer keeps them', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture, true)
    const ask = async (request: object) =>
      JSON.parse(
        JSON.stringify(
          await fixture.ok(
            recommendSession({ attendees: ['bruno'], ...request }),
            vars,
          ),
        ),
      ) as SessionRecommendation
    const first = await ask({ panel: { discovery: 5 } })
    const [swapped, ...rest] = first.films.map((f) => f.id)
    const next = await ask({
      session: first.session.id,
      keep: rest,
      swap: [swapped ?? ''],
    })

    expect(bets(first)).toEqual([3, 4, 5])
    expect(next.films.filter((f) => f.bet).map((f) => f.id)).toEqual(
      first.films.filter((f) => f.bet).map((f) => f.id),
    )
  })
})

describe('the Histórico de apostas with several Apostas', () => {
  test('a no to the second Aposta of a version counts', async () => {
    const fixture = useFixture()
    const vars = betVars(fixture)
    const seeds = Array.from({ length: 12 }, (_, i) => `next-${i}`)
    const draw = () =>
      Promise.all(
        seeds.map((seed) => bruno(fixture, vars, { seed, panel: {} })),
      )
    for (let i = 1; i <= 20; i++)
      fixture.docs.write(
        `sessions/two-bets-${i}.md`,
        `---
date: 2026-11-19
owner: iara
attendees: [iara, bruno]
rule: {name: default}
recommendation: [{position: 4, id: tt9000101, bet: true}, {position: 5, id: tt9000105, bet: true}]
votes: [{person: bruno, film: tt9000105, vote: 'no', date: 2026-11-19}]
---
`,
      )

    expect(
      (await draw()).filter((out) => bets(out).length).length,
    ).toBeLessThan(4)
  })
})

// Shelves

// The Prateleiras [shelves] (#653): what one Pessoa can browse outside a
// Session, each a Recomendação with her alone as Presente and `unseen` on.
// Bruno has Notas (the fixture's LEIAME), so each of them is a Já visto of
// his; Teo's watchlist comes from a Letterboxd or an IMDb import, as in
// watchlist.test.ts.

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const shelvesOf = async (fixture: Fixture, person: string) =>
  JSON.parse(JSON.stringify(await fixture.ok(shelves({ person })))) as Shelves

const shelf = (out: Shelves, key: string, mood?: string): Shelf | undefined =>
  out.shelves.find(
    (s) => s.key === key && (mood === undefined || s.mood === mood),
  )

const ids = (s: Shelf | undefined) => s?.films.map((film) => film.id) ?? []

/** Teo's IMDb watchlist with these films, as the export writes it. */
const imdbWatchlist = (films: ReadonlyArray<string>) =>
  new TextEncoder().encode(
    [
      'Position,Const,Created,Title Type',
      ...films.map((id, i) => `${i + 1},${id},2025-04-12,Movie`),
    ].join('\n') + '\n',
  )

/** The first films of the fixture's Catálogo with more than 1,000 votes. */
const WATCHLISTED = [
  'tt9000101',
  'tt9000102',
  'tt9000103',
  'tt9000104',
  'tt9000105',
  'tt9000201',
  'tt9000202',
  'tt9000203',
  'tt9000301',
  'tt9000302',
  'tt9000303',
  'tt9000401',
  'tt9000402',
  'tt9000403',
  'tt9000501',
  'tt9000502',
  'tt9000503',
  'tt9000601',
  'tt9000602',
  'tt9000701',
]

/** The films her "já viu" weighs against, in a round without `unseen`. */
const seenBy = async (fixture: Fixture, person: string) => {
  const all = await fixture.ok(recommend({ attendees: [person], count: 500 }))
  return new Set(
    all.films
      .filter((f) => f.evidence[person]?.some((e) => e.text === 'já viu'))
      .map((f) => f.id),
  )
}

describe('the shelves', () => {
  test('Para você has up to 12 films, none of her Já vistos', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const seen = await seenBy(fixture, 'bruno')

    const forYou = shelf(out, 'for_you')

    expect(out.person).toBe('bruno')
    expect(forYou?.title).toBe('Para você')
    expect(forYou?.films.length).toBe(12)
    expect(seen.size).toBeGreaterThan(0)
    expect(ids(forYou).filter((id) => seen.has(id))).toEqual([])
  })

  test('Para você is the plain Regra order with her alone and unseen', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const plain = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 12, unseen: true }),
    )

    expect(ids(shelf(out, 'for_you'))).toEqual(plain.films.map((f) => f.id))
  })

  test('with no Session, the Clima shelves are leve, tenso and pra pensar', async () => {
    const out = await shelvesOf(useFixture(), 'bruno')

    expect(
      out.shelves.filter((s) => s.key === 'mood').map((s) => s.mood),
    ).toEqual(expect.arrayContaining(['leve']))
    for (const s of out.shelves.filter((s) => s.key === 'mood'))
      expect(['leve', 'tenso', 'pra pensar']).toContain(s.mood)
  })

  test('a Clima shelf only has films that sustain the Clima', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const leve = shelf(out, 'mood', 'leve')
    const sustain = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 500, onlyMoods: ['leve'] }),
    )

    expect(leve?.title).toBe('Leve')
    expect(ids(leve)).toContain('tt9001101') // Dia de Feira, "feel-good"
    const allowed = new Set(sustain.films.map((f) => f.id))
    expect(ids(leve).filter((id) => !allowed.has(id))).toEqual([])
  })

  test('her most frequent Climas in her last Sessions come first', async () => {
    const fixture = useFixture()
    for (const moods of [['pra rir'], ['pra rir', 'leve'], ['leve'], ['leve']])
      await fixture.ok(
        recommendSession({ attendees: ['dono'], count: 3, moods }),
      )

    const out = await shelvesOf(fixture, 'bruno')
    const moods = out.shelves.filter((s) => s.key === 'mood').map((s) => s.mood)

    // leve (3), pra rir (2), then the first fallback not taken (tenso),
    // left out when no film of the fixture sustains it.
    expect(moods.slice(0, 2)).toEqual(['leve', 'pra rir'])
    expect(moods.slice(2).every((m) => m === 'tenso')).toBe(true)
  })

  test('Da sua lista only has her watchlist, without what Para você shows', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importImdb({
        person: 'teo',
        original: 'WATCHLIST.csv',
        content: imdbWatchlist(WATCHLISTED),
        author: AUTHOR,
      }),
    )

    const out = await shelvesOf(fixture, 'teo')
    const listed = ids(shelf(out, 'watchlist'))

    expect(shelf(out, 'watchlist')?.title).toBe('Da sua lista')
    expect(listed.length).toBeGreaterThan(0)
    expect(listed.filter((id) => !WATCHLISTED.includes(id))).toEqual([])
    const forYou = new Set(ids(shelf(out, 'for_you')))
    expect(listed.filter((id) => forYou.has(id))).toEqual([])
  })

  test('a watchlist that Para você already shows whole has no shelf', async () => {
    const fixture = useFixture()
    await fixture.ok(
      importLetterboxd({
        person: 'teo',
        original: 'letterboxd-teo.zip',
        content: zipOf([
          [
            'watchlist.csv',
            'Date,Name,Year,Letterboxd URI\n2024-10-01,Jardim Suspenso,2017,https://boxd.it/9b1\n',
          ],
        ]),
        author: AUTHOR,
      }),
    )

    const out = await shelvesOf(fixture, 'teo')

    // Jardim Suspenso is on her list: Para você lifts it to its top.
    expect(ids(shelf(out, 'for_you'))).toContain('tt9000301')
    expect(shelf(out, 'watchlist')).toBe(undefined)
    // Bruno has no watchlist: no shelf.
    expect(shelf(await shelvesOf(fixture, 'bruno'), 'watchlist')).toBe(
      undefined,
    )
  })

  test('Aposta has the films that may be the Aposta, by Nota prevista', async () => {
    const fixture = useFixture()
    // Bruno's taste neighbours on, as in bet.test.ts: Pequenos Milagres
    // (601) is his one film with a good Nota prevista and no Fact.
    const vars = weightsWith(
      fixture,
      'k = 50\nmin_shared = 10',
      'k = 3\nmin_shared = 5',
    )
    const out = JSON.parse(
      JSON.stringify(await fixture.ok(shelves({ person: 'bruno' }), vars)),
    ) as Shelves

    const bets = shelf(out, 'bet')

    expect(bets?.title).toBe('Aposta')
    expect(ids(bets)).toEqual(['tt9000601'])
    expect(bets?.films[0]?.predictedRating?.['bruno']?.value).toBeGreaterThan(8)
    // Without taste neighbours, no Aposta: no shelf.
    expect(shelf(await shelvesOf(fixture, 'bruno'), 'bet')).toBe(undefined)
  })

  test('a shelf skips the films the shelves above it show, and fills up from the next', async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')
    const leve = await fixture.ok(
      recommend({
        attendees: ['bruno'],
        count: 500,
        moods: ['leve'],
        onlyMoods: ['leve'],
        unseen: true,
      }),
    )

    const shown = out.shelves.flatMap(ids)
    expect(new Set(shown).size).toBe(shown.length)
    const above = new Set(ids(shelf(out, 'for_you')))
    expect(ids(shelf(out, 'mood', 'leve'))).toEqual(
      leve.films
        .map((f) => f.id)
        .filter((id) => !above.has(id))
        .slice(0, 12),
    )
  })

  test('the films of her Session of today are on no shelf but Para você', async () => {
    const fixture = useFixture()
    const before = await shelvesOf(fixture, 'bruno')
    const session = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 6, moods: ['leve'] }),
    )
    const tonight = new Set(session.films.map((f) => f.id))
    const lower = (shelves: Shelves) =>
      shelves.shelves.filter((s) => s.key !== 'for_you').flatMap(ids)
    // Without the Session, its films were on the shelves below.
    expect(lower(before).filter((id) => tonight.has(id))).not.toEqual([])

    const out = await shelvesOf(fixture, 'bruno')

    expect(ids(shelf(out, 'for_you'))).toEqual(ids(shelf(before, 'for_you')))
    const below = lower(out)
    expect(below.length).toBeGreaterThan(0)
    expect(below.filter((id) => tonight.has(id))).toEqual([])
  })

  test('her Vetos hold', async () => {
    const fixture = useFixture()
    const withVeto = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 500, unseen: true }),
    )
    const out = await shelvesOf(fixture, 'bruno')

    const allowed = new Set(withVeto.films.map((f) => f.id))
    for (const s of out.shelves)
      expect(ids(s).filter((id) => !allowed.has(id))).toEqual([])
  })

  test('cached for the day: a second call on the same engine gives the same shelves', async () => {
    const fixture = useFixture()
    const engine = makeEngine(fixture.vars)
    try {
      const first = await engine.run(shelves({ person: 'bruno' }))
      const second = await engine.run(shelves({ person: 'bruno' }))
      expect(first.exitCode).toBe(0)
      expect(second.output).toBe(first.output)
      const other = await engine.run(shelves({ person: 'teo' }))
      expect(other.output).not.toBe(first.output)
    } finally {
      await engine.dispose()
    }
  })

  test('an unknown Pessoa is an error', async () => {
    const outcome = await useFixture().run(shelves({ person: 'ninguem' }))

    expect(outcome.exitCode).not.toBe(0)
  })
})

describe('the shelf pages (#1479)', () => {
  const pageOf = async (
    fixture: Fixture,
    shelf: string,
    cursor?: number,
    size?: number,
  ) =>
    JSON.parse(
      JSON.stringify(
        await fixture.ok(shelfPage({ person: 'bruno', shelf, cursor, size })),
      ),
    ) as ShelfPage

  test("the first page is the home's row", async () => {
    const fixture = useFixture()
    const out = await shelvesOf(fixture, 'bruno')

    for (const row of out.shelves) {
      const first = await pageOf(fixture, row.slug)
      expect(first.shelf.title).toBe(row.title)
      expect(first.films.map((f) => f.id).slice(0, row.films.length)).toEqual(
        ids(row),
      )
    }
    expect(shelf(out, 'for_you')?.slug).toBe('para-voce')
    expect(shelf(out, 'mood', 'leve')?.slug).toBe('leve')
  })

  test('the pages walk the shelf in its order, no film twice, up to 100', async () => {
    const fixture = useFixture()
    const walked: string[] = []
    let cursor: number | null = 0
    while (cursor !== null) {
      const page: ShelfPage = await pageOf(fixture, 'para-voce', cursor, 24)
      walked.push(...page.films.map((f) => f.id))
      cursor = page.next
    }
    const plain = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 100, unseen: true }),
    )

    expect(walked.length).toBeGreaterThan(12)
    expect(new Set(walked).size).toBe(walked.length)
    expect(walked).toEqual(plain.films.map((f) => f.id))
    const out = await shelvesOf(fixture, 'bruno')
    expect(shelf(out, 'for_you')?.total).toBe(walked.length)
  })

  test('a shelf she has none of, or a page of another size, is refused', async () => {
    const fixture = useFixture()

    const unknown = await fixture.run(
      shelfPage({ person: 'bruno', shelf: 'nenhuma' }),
    )
    const size = await fixture.run(
      shelfPage({ person: 'bruno', shelf: 'para-voce', size: 13 }),
    )

    const codeOf = (outcome: { output: unknown }) =>
      (outcome.output as { error: { code: string } }).error.code
    expect(codeOf(unknown)).toBe('not_found')
    expect(codeOf(size)).toBe('invalid_usage')
  })
})

// Tip

// The Dica (#1179): one film for one Pessoa outside a Session, drawn among
// the first positions of her Recomendação alone with `unseen`. The draw is
// seeded by her slug, Hoje and the films already drawn, so the same
// question gives the same film and nothing is written. The TMDB offers are
// the recorded ones of only-ours.test.ts: As Horas Lentas is on Netflix.

/** Draws with "Outra" until nothing is left, on one engine. */
const drawAll = (request: TipRequest) =>
  Effect.gen(function* () {
    const draws: Tip[] = []
    for (;;) {
      const out = yield* tip({
        ...request,
        after: draws.map((d) => d.film!.id),
      })
      if (out.film === null) return draws
      draws.push(out)
    }
  })

describe('the Dica', () => {
  test('the same question gives the same film, one of her first, and writes nothing', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const first = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
    })

    const one = await fixture.ok(tip({ person: 'bruno' }))
    const again = await fixture.ok(tip({ person: 'dono' }), undefined, BRUNO)

    expect(one.person).toBe('bruno')
    expect(first).toContain(one.film?.id)
    expect(again.film?.id).toBe(one.film?.id)
    expect(one.left).toBe(first.length - 1)
    expect(one.film?.evidence['bruno']).toBeDefined()
    expect(changes()).toEqual([])
  })

  test('"Outra" never repeats a film and ends with none', async () => {
    const fixture = useFixture()
    const first = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
    })

    const draws = await fixture.ok(drawAll({ person: 'bruno' }))

    const films = draws.map((d) => d.film!.id)
    expect(new Set(films).size).toBe(films.length)
    expect(films.toSorted()).toEqual(first.toSorted())
    expect(draws.map((d) => d.left)).toEqual(
      first.map((_, i) => first.length - 1 - i),
    )
  })
})

describe('what the Dica is asked for', () => {
  test('a Clima keeps only its films, and a Série de TV comes when asked', async () => {
    const fixture = useFixture()
    const light = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
      moods: ['leve'],
      onlyMoods: ['leve'],
    })
    const shows = await top(fixture, {
      attendees: ['bruno'],
      count: TIP_POOL,
      unseen: true,
      kind: 'show',
    })

    const mood = await fixture.ok(tip({ person: 'bruno', mood: 'Leve' }))
    const show = await fixture.ok(tip({ person: 'bruno', kind: 'show' }))

    expect(light.length).toBeGreaterThan(0)
    expect(light).toContain(mood.film?.id)
    expect(shows).toContain(show.film?.id)
  })

  test('an unknown Clima is refused', async () => {
    const out = await useFixture().run(tip({ person: 'bruno', mood: 'azul' }))

    expect(out).toMatchObject({ exitCode: 2 })
  })
})

describe('the Dica, its Motivo’s title (#1348)', () => {
  test('says "gosta de" only through a link that lets it, else the link alone', async () => {
    const fixture = useFixture()
    const draws = await fixture.ok(drawAll({ person: 'bruno' }))
    const titles = new Map(draws.map((d) => [d.reason?.name, d.reasonTitle]))

    // A director she loves; a writer is a link capped below strong.
    expect(titles.get('Helena Prado')).toBe('Porque você gosta de Helena Prado')
    expect(titles.get('Ana Ruiz')).toBe('Escrito por Ana Ruiz')
    expect(titles.get('Fronteira (2008)')).toBe(
      'Porque você gostou de Fronteira (2008)',
    )
  })
})

// Tip where

// Where the Dica is (#1179): some services, or a Casa's Serviços and
// Coleção, by the Só o que temos rule. The TMDB offers are the recorded
// ones of only-ours.test.ts: As Horas Lentas is on Netflix.

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8

describe('where the Dica is', () => {
  test('only a film on one of the services comes', async () => {
    const fixture = useFixture()

    const out = await fixture.ok(
      tip({ person: 'dono', services: [NETFLIX] }),
      TMDB,
    )
    const other = await fixture.ok(
      tip({ person: 'dono', services: [NETFLIX], after: [out.film!.id] }),
      TMDB,
    )

    expect(out.film?.title).toBe('As Horas Lentas')
    expect(out.left).toBe(0)
    expect(other.film).toBeNull()
  })

  test("a Casa's Coleção counts, and a Casa with nothing gives no film", async () => {
    const fixture = useFixture()
    const none = await fixture.ok(
      tip({ person: 'bruno', household: 'casa-do-bruno' }),
      undefined,
      BRUNO,
    )
    const [film] = await top(fixture, {
      attendees: ['bruno'],
      count: 1,
      unseen: true,
    })
    await fixture.ok(
      addToCollection({
        household: 'casa-do-bruno',
        film: film!,
        format: 'disc',
      }),
      undefined,
      BRUNO,
    )

    const owned = await fixture.ok(
      tip({ person: 'bruno', household: 'casa-do-bruno' }),
      undefined,
      BRUNO,
    )

    expect(none.film).toBeNull()
    expect(owned.film?.id).toBe(film)
  })
})

describe('whose Casa the Dica reads', () => {
  test('a Casa she is not in does not exist, and a Casa with services is refused', async () => {
    const fixture = useFixture()

    const stranger = await fixture.run(
      tip({ person: 'vera', household: 'casa-do-bruno' }),
      undefined,
      { owner: 'vera' },
    )
    const both = await fixture.run(
      tip({ person: 'bruno', household: 'casa-do-bruno', services: [8] }),
      undefined,
      BRUNO,
    )

    expect(stranger).toMatchObject({
      output: { error: { code: 'unknown_household' } },
    })
    expect(both).toMatchObject({
      output: { error: { code: 'invalid_usage' } },
    })
  })
})

// Shows

// A Recomendação of Séries de TV (#512, map #460 decisions 4 and 5): one
// kind per list, and the Restrições read a show by its episodes.
//
// The fixture's shows (LEIAME, "Séries de TV"): Vila Serena (45-minute
// episodes), O Vale Calado (55) and Estação Norte, whose runtime the IMDb
// does not give, with episodes of 29, 31 and 30 minutes.

const SHOWS = ['Vila Serena', 'O Vale Calado', 'Estação Norte']

// a Recomendação of Séries de TV:
test('kind show returns only shows, with the Evidência for them', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personState({
      person: 'bruno',
      text: 'adora Vila Serena',
      target: 'tt9050701',
      reaction: 'love',
    }),
  )

  const out = await engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 10,
    kind: 'show',
  })

  expect(titles(out).toSorted()).toEqual(SHOWS.toSorted())
  const evidence = (title: string) =>
    out.films
      .find((f) => f.title === title)
      ?.evidence['bruno']?.map((e) => [e.text, e.kind])
  // A Declarado of love on a title reads as a seen one.
  expect(evidence('Vila Serena')).toEqual([['já viu', 'stated']])
  // Its creator, Leo Matos, also made Estação Norte (#509).
  expect(titles(out)[0]).toBe('Estação Norte')
  expect(evidence('Estação Norte')).toEqual([
    ['disse que ama Vila Serena (2019), também criada por Leo Matos', 'stated'],
    [
      'criada por Leo Matos, como 1 série a que deu nota alta: Vila Serena (2019)',
      'metadata',
    ],
  ])
})

test('without kind the list has only films', async () => {
  const out = await engineRecommendation(useFixture(), {
    attendees: ['dono'],
    count: 200,
  })

  expect(titles(out)).not.toContain('Vila Serena')
  expect(out.films.length).toBeGreaterThan(10)
})

// the Restrições on a show:
test('the duration reads the episodes: the show’s runtime, else their median', async () => {
  const out = await engineRecommendation(useFixture(), {
    attendees: ['dono'],
    count: 10,
    kind: 'show',
    maxDuration: 50,
  })

  // O Vale Calado's episodes run 55 minutes.
  expect(titles(out).toSorted()).toEqual(['Estação Norte', 'Vila Serena'])
  const lines = (title: string) =>
    out.films
      .find((f) => f.title === title)
      ?.filmLines.filter((e) => e.text.includes('dentro do limite'))
      .map((e) => e.text)
  expect(lines('Vila Serena')).toEqual([
    'episódios de 45min, dentro do limite de 50min',
  ])
  // No runtime in the IMDb; episodes of 29, 31 and 30 minutes.
  expect(lines('Estação Norte')).toEqual([
    'episódios de 30min, dentro do limite de 50min',
  ])
})

test('maxDuration 60 keeps a show with 45-minute episodes', async () => {
  const out = await engineRecommendation(useFixture(), {
    attendees: ['dono'],
    count: 10,
    kind: 'show',
    maxDuration: 60,
  })

  expect(titles(out)).toContain('Vila Serena')
})

// a Sessão of Séries de TV:
test('the version keeps the kind, and a refazer inherits it', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 2, kind: 'show' }),
  )
  const id = opened.session.id
  const file = fixture.docs.read(`sessions/${id}.md`)

  const redone = await fixture.ok(
    recommendSession({ attendees: ['dono'], session: id, swap: [] }),
  )

  expect(opened.kind).toBe('show')
  expect(file).toContain('kind: show')
  expect(titles(redone).every((t) => SHOWS.includes(t))).toBe(true)
  expect(redone.kind).toBe('show')
  expect(await fixture.ok(sessionRedoRequest(id))).toMatchObject({
    kind: 'show',
  })
})

test('a refazer cannot change the kind: the other kind is another Sessão', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 2 }),
  )

  const outcome = await fixture.run(
    recommendSession({
      attendees: ['dono'],
      session: opened.session.id,
      kind: 'show',
    }),
  )

  expect(outcome).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage' } },
  })
})

test('a Sessão of films writes no kind', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 2 }),
  )
  const file = fixture.docs.read(`sessions/${opened.session.id}.md`)

  expect(file).not.toContain('kind: show')
  expect(opened).not.toHaveProperty('kind')
})

// the Cartaz of a Sessão of Séries de TV:
test('a show’s card says its seasons and its episodes’ runtime', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 3, kind: 'show' }),
  )

  const model = await fixture.ok(billboardModel({ session: opened.session.id }))
  const card = (title: string) => model.films.find((f) => f.title === title)

  expect(card('Vila Serena')?.show).toBe(
    'série · 3 temporadas · episódios de ~45 min',
  )
  // A miniseries; Estação Norte's runtime is its episodes' median.
  expect(card('O Vale Calado')?.show).toBe(
    'série · 1 temporada · episódios de ~55 min',
  )
  expect(card('Estação Norte')?.show).toBe(
    'série · 2 temporadas · episódios de ~30 min',
  )
  // The year and the genres stay chips; the runtime is the show line's.
  expect(card('Vila Serena')?.chips).not.toContain('45min')
})

test('a film’s card has no show line', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 1 }),
  )

  const model = await fixture.ok(billboardModel({ session: opened.session.id }))

  expect(model.films[0]).not.toHaveProperty('show')
})

test('the Cartaz of a show Sessão says its kind (#804)', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 1, kind: 'show' }),
  )

  const model = await fixture.ok(billboardModel({ session: opened.session.id }))

  expect(model.kind).toBe('show')
})

test('a film Sessão’s Cartaz carries no kind', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 1 }),
  )

  const model = await fixture.ok(billboardModel({ session: opened.session.id }))

  expect(model).not.toHaveProperty('kind')
})

// TMDB for a show (#510): the recordings answer the /find with
// `tv_results` and the /tv/<id> endpoints; a request to /movie/<id> for a
// show finds a failing recording and the source warns.
//   Vila Serena (9501): pt-BR poster and overview, a pt-BR trailer, rated
//     16 in BR (TV-14 in the US).
//   O Vale Calado (9502): no pt-BR overview (the English one from
//     /tv/9502), TV-PG in the US, 15 in GB.
//   Estação Norte (9503): a poster, no overview in the /find (the card
//     has none), a pt-BR one from /tv/9503 for the Cartaz (#934), rated
//     only in DE.
const SHOWS_TMDB = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
} as const

// TMDB for a Série de TV (#510):
test('the card of a show: poster and synopsis from the tv lookup, the year range and the seasons', async () => {
  const card = await useFixture().ok(
    filmCard({ film: 'tt9050701' }),
    SHOWS_TMDB,
  )

  expect(card).toMatchObject({
    title: 'Vila Serena',
    originalTitle: null,
    kind: 'show',
    year: 2019,
    endYear: 2022,
    seasons: 3,
    poster: 'https://image.tmdb.org/t/p/w185/vIlAsErEnA9501.jpg',
    synopsis: expect.stringContaining('vila de pescadores'),
  })
  expect(card.attributions).toHaveLength(1)
})

test('a film’s card says it is a film, with no seasons', async () => {
  const card = await useFixture().ok(filmCard({ film: 'tt9000601' }))

  expect(card).toMatchObject({ kind: 'film', endYear: null, seasons: null })
})

test('the public card carries the kind, the year range and the seasons', async () => {
  const [show, film] = await useFixture().ok(
    filmCards(['tt9050703', 'tt9000102']),
    SHOWS_TMDB,
  )

  expect(show).toMatchObject({
    kind: 'show',
    year: 2015,
    endYear: null,
    seasons: 2,
    poster: 'https://image.tmdb.org/t/p/w342/eStAcAoNoRtE9503.jpg',
    synopsis: null,
  })
  expect(film).toMatchObject({ kind: 'film', seasons: null })
})

test('the Cartaz of a show: the tv trailer and the English synopsis, no /movie/ request', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 3, kind: 'show' }),
  )

  const out = await fixture.ok(
    billboard({ session: opened.session.id }),
    SHOWS_TMDB,
  )

  const byId = new Map(out.billboard.films.map((f) => [f.id, f]))
  expect(byId.get('tt9050701')).toMatchObject({
    trailer: 'https://www.youtube.com/watch?v=vIlAsErEnA1',
    synopsis: expect.stringContaining('vila de pescadores'),
  })
  expect(byId.get('tt9050702')).toMatchObject({
    synopsis: expect.stringContaining('A detective returns'),
    synopsisLanguage: 'en',
  })
  expect(byId.get('tt9050702')).not.toHaveProperty('trailer')
  expect(out.warnings).toEqual([])
})

test('a show whose /find has no pt-BR overview takes the one /tv gives in pt-BR (#934)', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['dono'], count: 3, kind: 'show' }),
  )

  const out = await fixture.ok(
    billboard({ session: opened.session.id }),
    SHOWS_TMDB,
  )

  const show = out.billboard.films.find((f) => f.id === 'tt9050703')
  expect(show?.synopsis).toContain('fim da linha')
  expect(show).not.toHaveProperty('synopsisLanguage')
})

// the child Restrição on a show (#510):
test('reads the TMDB content rating, BR first, then US; with neither, the show is out', async () => {
  const out = await engineRecommendation(
    useFixture(),
    { attendees: ['dono'], count: 10, kind: 'show', child: 10 },
    SHOWS_TMDB,
  )

  // Vila Serena is 16 in BR (its TV-14 does not count); Estação Norte
  // has only a German rating.
  expect(titles(out)).toEqual(['O Vale Calado'])
  expect(
    film(out, 'O Vale Calado')
      .filmLines.filter((e) => e.text.startsWith('classificação'))
      .map((e) => [e.text, e.source]),
  ).toEqual([
    ['classificação 10 (TV Parental Guidelines TV-PG convertida)', 'TMDB'],
  ])
})

test('childAge 16 lets the show rated 16 in BR in', async () => {
  const out = await engineRecommendation(
    useFixture(),
    { attendees: ['dono'], count: 10, kind: 'show', child: 16 },
    SHOWS_TMDB,
  )

  expect(titles(out).toSorted()).toEqual(['O Vale Calado', 'Vila Serena'])
  expect(
    film(out, 'Vila Serena').filmLines.find((e) =>
      e.text.startsWith('classificação'),
    )?.text,
  ).toBe('classificação 16 (ClassInd)')
})
