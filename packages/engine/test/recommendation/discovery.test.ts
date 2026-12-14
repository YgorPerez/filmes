import { describe, expect, test } from 'vite-plus/test'
import {
  recommendSession,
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
} from '../../src/index.ts'
import { useFixture, type Fixture, suiteFixture } from '../fixture.ts'
import { weightsWith } from './support.ts'
import { zipOf } from '../imports/zip.ts'
import { Effect } from 'effect'
import { RECORDINGS } from '../sources/support.ts'

const BRUNO = { owner: 'bruno' }

const top = async (
  fixture: Fixture,
  request: Parameters<typeof recommend>[0],
) => (await fixture.ok(recommend(request))).films.map((f) => f.id)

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

const forBruno = suiteFixture((fixture) => shelvesOf(fixture, 'bruno'))

describe('the shelves', () => {
  test('Para você has up to 12 films, none of her Já vistos', async () => {
    const fixture = useFixture()
    const out = forBruno()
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
    const out = forBruno()
    const plain = await fixture.ok(
      recommend({ attendees: ['bruno'], count: 12, unseen: true }),
    )

    expect(ids(shelf(out, 'for_you'))).toEqual(plain.films.map((f) => f.id))
  })

  test('with no Session, the Clima shelves are leve, tenso and pra pensar', async () => {
    const out = forBruno()

    expect(
      out.shelves.filter((s) => s.key === 'mood').map((s) => s.mood),
    ).toEqual(expect.arrayContaining(['leve']))
    for (const s of out.shelves.filter((s) => s.key === 'mood'))
      expect(['leve', 'tenso', 'pra pensar']).toContain(s.mood)
  })

  test('a Clima shelf only has films that sustain the Clima', async () => {
    const fixture = useFixture()
    const out = forBruno()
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
    const out = forBruno()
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
    const out = forBruno()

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
    const out = forBruno()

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
    const out = forBruno()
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

const brunoTips = suiteFixture((fixture) =>
  fixture.ok(drawAll({ person: 'bruno' })),
)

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

    const draws = brunoTips()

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
    const draws = brunoTips()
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
