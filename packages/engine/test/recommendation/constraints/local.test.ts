import { describe, expect, test } from 'vite-plus/test'
import {
  consult,
  personSeen,
  recommend,
  type EvidenceJson,
  type Recommendation,
  type RecommendedFilm,
  type RecommendRequest,
  constraintLabel,
  readConstraints,
  Sqlite,
  storedConstraints,
  billboardModel,
  recommendSession,
  type RecommendSessionRequest,
  type Vars,
  billboard,
  importTrakt,
  sessionRedoRequest,
} from '../../../src/index.ts'
import { useFixture, type Fixture } from '../../fixture.ts'
import {
  expectRanking,
  engineRecommendation,
  film,
  titles,
  weightsWith,
} from '../support.ts'
import { Effect } from 'effect'
import { RECORDINGS } from '../../sources/support.ts'
import { zipOf } from '../../imports/zip.ts'

const all = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...request,
  })

// Local

// `tests/test_restricoes.py`, the local cases: duration, language and "sem
// Já visto". Without a Restrição, Bruno gets with `count: 100` every film
// with enough votes, the ones with a Fact before the guesses. Each
// Restrição removes films before the order and puts, in each film that
// passed, a line (Evidence with `person` null) saying why. The child and
// trigger cases are in `child.test.ts`.

/** The film lines but the IMDb rating's (#56), which is no Restrição. */
const filmLines = (f: RecommendedFilm): EvidenceJson[] => {
  const lines = f.filmLines.filter((e) => !e.text.endsWith(' no IMDb'))
  for (const line of lines) expect(line.person).toBeNull()
  return lines
}

const invalid = async (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) => {
  const outcome = await fixture.run(
    recommend({ attendees: ['dono'], ...request }),
  )
  expect(outcome.exitCode).toBe(2)
  return outcome.output as { error: { code: string; message: string } }
}

describe('the maximum duration', () => {
  test('removes the longer films', async () => {
    const out = await all(useFixture(), { maxDuration: 100 })

    for (const f of out.films) expect(f.runtimeMinutes).toBeLessThanOrEqual(100)
    expect(titles(out)).toContain('Maré Baixa') // 98 min
    expect(titles(out)).toContain('A Volta do Mar') // 100 min, at the limit
    expect(titles(out)).not.toContain('As Horas Lentas') // 104 min
  })

  test('a film that fits shows the duration line', async () => {
    const out = await all(useFixture(), { maxDuration: 100 })

    const [line, ...rest] = filmLines(film(out, 'Maré Baixa'))
    expect(rest).toEqual([])
    expect(line?.text).toBe('duração 1h38, dentro do limite de 1h40')
    expect([line?.source, line?.strength, line?.kind]).toEqual([
      'IMDb',
      'strong',
      'metadata',
    ])
    expect(line?.factId).toBe('tt9000102')
    expect(line?.contribution).toBe(0)
  })

  test('the answer repeats the Restrições asked and how many films each removed', async () => {
    const out = await all(useFixture(), { maxDuration: 100 })

    const duration = out.constraints['duration'] as Record<string, number>
    expect(duration['maxMinutes']).toBe(100)
    expect(duration['removed']).toBeGreaterThan(0)
  })

  test('below 1 minute is invalid usage', async () => {
    expect((await invalid(useFixture(), { maxDuration: 0 })).error).toEqual({
      code: 'invalid_usage',
      message: '--duracao-max precisa ser 1 minuto ou mais',
    })
  })
})

test('with no Restrição there is no film line', async () => {
  const out = await all(useFixture())

  // Only the Série na ordem, on by default (#165), which writes no line.
  expect(out.constraints).toEqual({
    series_order: { mode: 'previous', removed: 2 },
  })
  // Only the group/alone line (#21), which every Session has, and the IMDb
  // rating's (#56) are left.
  for (const f of out.films)
    for (const line of filmLines(f))
      expect(line.text.startsWith('para ver sozinho:')).toBe(true)
})

describe('the original language', () => {
  const PORTUGUESE = [
    'O Farol de Areia',
    'Maré Baixa',
    'Cidade de Vidro',
    'As Horas Lentas',
    'Sal e Ferrugem',
    'Jardim Suspenso',
  ]

  test('passes only the films with that original language', async () => {
    // Helena Prado films in Portuguese; Jardim Suspenso has Portuguese and
    // Spanish.
    expect(
      new Set(titles(await all(useFixture(), { language: 'pt' }))),
    ).toEqual(new Set(PORTUGUESE))
  })

  test('holds by code, by name or by Wikidata item', async () => {
    const fixture = useFixture()
    const byCode = titles(await all(fixture, { language: 'pt' }))

    expect(titles(await all(fixture, { language: 'Português' }))).toEqual(
      byCode,
    )
    expect(titles(await all(fixture, { language: ' Q5146 ' }))).toEqual(byCode)
  })

  test('a film in that language shows the language line', async () => {
    const fixture = useFixture()
    const out = await all(fixture, { language: 'pt' })

    const [line, ...rest] = filmLines(film(out, 'Jardim Suspenso'))
    expect(rest).toEqual([])
    expect(line?.text).toBe('idioma original português')
    expect([line?.source, line?.date, line?.strength, line?.kind]).toEqual([
      'Wikidata P364',
      '2026-11-20',
      'strong',
      'metadata',
    ])
    const { rows } = await fixture.ok(
      consult(
        "SELECT fato_id FROM idiomas_originais WHERE filme_id = 'tt9000301' AND codigo = 'pt'",
      ),
    )
    expect(rows.map(([id]) => id)).toContain(line?.factId)
  })

  test('a blank language is invalid usage', async () => {
    expect((await invalid(useFixture(), { language: ' \t' })).error).toEqual({
      code: 'invalid_usage',
      message: '--idioma vazio',
    })
  })
})

test('"sem Já visto" removes the films some Presente has seen', async () => {
  const fixture = useFixture()
  const { rows } = await fixture.ok(
    consult(
      "SELECT titulo FROM filmes JOIN notas ON notas.filme_id = filmes.id WHERE pessoa = 'bruno'",
    ),
  )
  const seen = new Set(rows.map(([title]) => title))
  // With the whole list, a seen film's place does not pull in a film from
  // outside the 50.
  const withSeen = titles(await all(fixture, { count: 100 }))
  const out = await all(fixture, { count: 100, unseen: true })

  const seenShown = withSeen.filter((t) => seen.has(t))
  expect(seenShown).toContain('O Farol de Areia')
  expect(new Set(titles(out))).toEqual(
    new Set(withSeen.filter((t) => !seen.has(t))),
  )
  for (const t of ['As Horas Lentas', 'Sal e Ferrugem', 'Vento Norte'])
    expect(titles(out)).toContain(t)
  expect(out.constraints['unseen']).toEqual({ removed: seenShown.length })
})

// #1093: a Nota given on the film page before the Session is a Já visto
// the Session's "sem Já visto" reads, so the film never shows.
test('"sem Já visto" removes a film rated on its page before the Session', async () => {
  const fixture = useFixture()
  const before = await all(fixture, { unseen: true })
  const rated = film(before, 'Sal e Ferrugem')

  await fixture.ok(
    personSeen({
      person: 'bruno',
      film: rated.id,
      rating: '8/10',
      source: 'página do filme',
    }),
  )

  const after = await all(fixture, { unseen: true })
  expect(titles(after)).not.toContain('Sal e Ferrugem')
  expect(after.constraints['unseen']).toEqual({
    removed: (before.constraints['unseen'] as { removed: number }).removed + 1,
  })
})

describe('ranking and coverage', () => {
  test.each<[string, Partial<RecommendRequest>, number, string]>([
    ['duration', { maxDuration: 100 }, 49, 'tt9000102'],
    ['language', { language: 'Português' }, 6, 'tt9000104'],
    ['unseen', { unseen: true }, 74, 'tt9000104'],
    [
      'all of them',
      {
        maxDuration: 110,
        language: 'pt',
        unseen: true,
        since: 2013,
        noSlow: true,
        noSad: true,
      },
      1,
      'tt9000104',
    ],
  ])('%s', async (_, request, size, first) => {
    await expectRanking(size, first, useFixture(), {
      attendees: ['dono'],
      count: 100,
      ...request,
    })
  })
})

// Min duration

// Duração mínima (`minDuration`, #540): "nada curto", "pelo menos 2h". The
// film shorter than the minimum is out; a film with no runtime in the
// Catálogo passes, since nobody can say it is short. Maré Baixa is set to
// 75 minutes and Cidade de Vidro to no runtime on this copy.

const change = (sql: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    yield* sqlite.write((db) => db.run(sql))
  })

/** Maré Baixa down to 75 minutes, Cidade de Vidro with no runtime. */
const shorten = async (fixture: Fixture): Promise<Fixture> => {
  await fixture.ok(
    change("UPDATE filmes SET duracao_min = 75 WHERE id = 'tt9000102'"),
  )
  await fixture.ok(
    change("UPDATE filmes SET duracao_min = NULL WHERE id = 'tt9000103'"),
  )
  return fixture
}

test('removes the 75-minute film and keeps the one with no runtime', async () => {
  const fixture = await shorten(useFixture())
  expect(titles(await all(fixture))).toContain('Maré Baixa')

  const out = await all(fixture, { minDuration: 90 })

  expect(titles(out)).not.toContain('Maré Baixa') // 75 min
  expect(titles(out)).toContain('Cidade de Vidro') // no runtime
  expect(titles(out)).toContain('As Horas Lentas') // 104 min
  const runtimes = out.films.flatMap((f) =>
    f.runtimeMinutes === null ? [] : [f.runtimeMinutes],
  )
  expect(Math.min(...runtimes)).toBeGreaterThanOrEqual(90)
  expect(out.constraints['min_duration']).toMatchObject({
    minMinutes: 90,
    removed: expect.any(Number),
  })
})

test('a film that lasts long enough shows the line, one with no runtime shows none', async () => {
  const out = await all(await shorten(useFixture()), { minDuration: 90 })

  expect(
    film(out, 'As Horas Lentas').filmLines.map((line) => line.text),
  ).toContain('duração 1h44, acima do mínimo de 1h30')
  expect(
    film(out, 'Cidade de Vidro').filmLines.some((line) =>
      line.text.startsWith('duração'),
    ),
  ).toBe(false)
})

test('with the maximum, only the films in between pass', async () => {
  const out = await all(await shorten(useFixture()), {
    minDuration: 100,
    maxDuration: 104,
  })

  for (const f of out.films) {
    expect(f.runtimeMinutes).toBeGreaterThanOrEqual(100)
    expect(f.runtimeMinutes).toBeLessThanOrEqual(104)
  }
  expect(titles(out)).toContain('As Horas Lentas')
})

test('below 1 minute is invalid usage', async () => {
  const outcome = await useFixture().run(
    recommend({ attendees: ['dono'], minDuration: 0 }),
  )

  expect(outcome).toEqual({
    exitCode: 2,
    output: {
      error: {
        code: 'invalid_usage',
        message: 'a duração mínima precisa ser 1 minuto ou mais',
      },
    },
  })
})

test('the Session stores it, and it reads "pelo menos 1h30"', async () => {
  const asked = await Effect.runPromise(readConstraints({ minDuration: 90 }))

  expect(storedConstraints(asked)).toEqual([
    { name: 'min_duration', min_minutes: 90 },
  ])
  expect(constraintLabel({ name: 'min_duration', min_minutes: 90 })).toBe(
    'pelo menos 1h30',
  )
})

// Min rating

// Nota mínima and votos mínimos (`minRating`, `minVotes`, #648): above the
// Catálogo's fixed floor (IMDb 7 and 1.000 votes), the film below what was
// asked leaves. In the fixture (LEIAME) only As Horas Lentas (7,4, 28.000
// votes) and Obra-Prima (8,5, 1.000 votes) have an IMDb rating.

const minRatingInvalid = async (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) => {
  const outcome = await fixture.run(
    recommend({ attendees: ['dono'], ...request }),
  )
  expect(outcome.exitCode).toBe(2)
  return (outcome.output as { error: { code: string; message: string } }).error
}

describe('the minimum IMDb rating', () => {
  test('a film at 7,4 leaves with 7,5, and so does one with no rating', async () => {
    const out = await all(useFixture(), { minRating: 7.5 })

    expect(titles(out)).toEqual(['Obra-Prima'])
    expect(out.constraints['min_rating']).toMatchObject({ rating: 7.5 })
  })

  test('at the floor it removes nothing', async () => {
    const fixture = useFixture()
    const before = titles(await all(fixture))

    const out = await all(fixture, { minRating: 7 })

    expect(titles(out)).toEqual(before)
    expect(out.constraints['min_rating']).toMatchObject({ removed: 0 })
  })

  test('goes from 7 to 9,5 in steps of 0,5', async () => {
    expect(await minRatingInvalid(useFixture(), { minRating: 7.3 })).toEqual({
      code: 'invalid_usage',
      message: 'a nota mínima vai de 7 a 9,5, de meio em meio ponto (veio 7,3)',
    })
    expect((await minRatingInvalid(useFixture(), { minRating: 10 })).code).toBe(
      'invalid_usage',
    )
    expect(
      (await minRatingInvalid(useFixture(), { minRating: 6.5 })).code,
    ).toBe('invalid_usage')
  })

  test('the Session stores it, and it reads "nota 7,5+ no IMDb"', async () => {
    const asked = await Effect.runPromise(readConstraints({ minRating: 7.5 }))

    expect(storedConstraints(asked)).toEqual([
      { name: 'min_rating', rating: 7.5 },
    ])
    expect(constraintLabel({ name: 'min_rating', rating: 7.5 })).toBe(
      'nota 7,5+ no IMDb',
    )
  })
})

describe('the minimum IMDb votes', () => {
  test('the film with fewer votes leaves', async () => {
    const fixture = useFixture()
    expect(titles(await all(fixture))).toContain('Obra-Prima')

    const after = titles(await all(fixture, { minVotes: 20_000 }))

    expect(after).toContain('As Horas Lentas') // 28.000
    expect(after).not.toContain('Obra-Prima') // 1.000
  })

  test('goes from 1.000 to 1.000.000', async () => {
    expect(
      await minRatingInvalid(useFixture(), { minVotes: 2_000_000 }),
    ).toEqual({
      code: 'invalid_usage',
      message: 'os votos mínimos vão de 1.000 a 1.000.000 (veio 2.000.000)',
    })
    expect((await minRatingInvalid(useFixture(), { minVotes: 999 })).code).toBe(
      'invalid_usage',
    )
  })

  test('the Session stores it, and it reads "50.000+ votos no IMDb"', async () => {
    const asked = await Effect.runPromise(readConstraints({ minVotes: 50_000 }))

    expect(storedConstraints(asked)).toEqual([
      { name: 'min_votes', votes: 50_000 },
    ])
    expect(constraintLabel({ name: 'min_votes', votes: 50_000 })).toBe(
      '50.000+ votos no IMDb',
    )
  })
})

// Year

// `tests/test_restricao_ano.py`: `since` and `until` (`--desde`, `--ate`),
// both inclusive. Years in the fixture: O Farol de Areia 2012, Maré Baixa
// 2015, A Volta do Mar 2016, Cidade de Vidro 2018, As Horas Lentas 2021, Sal
// e Ferrugem 2023. The Cartaz's reading of the range is the label (the
// Cartaz is ported apart).

test('since removes the films released before the year', async () => {
  const out = titles(await all(useFixture(), { since: 2016 }))

  expect(out).toContain('A Volta do Mar') // 2016, at the limit
  expect(out).toContain('As Horas Lentas') // 2021
  expect(out).not.toContain('Maré Baixa') // 2015
  expect(out).not.toContain('O Farol de Areia') // 2012
})

test('until removes the films released after the year', async () => {
  const out = titles(await all(useFixture(), { until: 2018 }))

  expect(out).toContain('Cidade de Vidro') // 2018, at the limit
  expect(out).toContain('O Farol de Areia') // 2012
  expect(out).not.toContain('As Horas Lentas') // 2021
})

test('since and until together ask for the range', async () => {
  const out = await all(useFixture(), { since: 2015, until: 2016 })

  expect(out.films.length).toBeGreaterThan(0)
  for (const f of out.films) expect([2015, 2016]).toContain(f.year)
  expect(titles(out)).toEqual(
    expect.arrayContaining(['Maré Baixa', 'A Volta do Mar']),
  )
})

test('the answer repeats the range and how many films it removed', async () => {
  const fixture = useFixture()
  // Off, the Série na ordem (#165) takes no film the year left.
  const without = await all(fixture, { seriesOrder: 'off' })
  const out = await all(fixture, { since: 2016, seriesOrder: 'off' })

  expect(out.constraints['year']).toMatchObject({ since: 2016, until: null })
  const before = titles(without).filter((t) => !titles(out).includes(t))
  expect(before).toEqual(
    expect.arrayContaining(['Maré Baixa', 'O Farol de Areia']),
  )
  expect(out.constraints['year']?.['removed']).toBe(before.length)
})

test('a film in the range shows the year line', async () => {
  const out = await all(useFixture(), { since: 2015, until: 2016 })

  const [line, ...rest] = film(out, 'Maré Baixa').filmLines.filter(
    (l) => !l.text.startsWith('para ver sozinho:'),
  )
  expect(rest).toEqual([])
  expect(line?.person).toBeNull()
  expect(line?.text).toBe('lançado em 2015, entre 2015 e 2016')
  expect([line?.source, line?.strength, line?.kind]).toEqual([
    'IMDb',
    'strong',
    'metadata',
  ])
  expect(line?.factId).toBe('tt9000102')
  expect(line?.contribution).toBe(0)
})

test('the year line says the limit asked', async () => {
  const fixture = useFixture()
  const text = async (request: Partial<RecommendRequest>) =>
    film(await all(fixture, request), 'Maré Baixa')
      .filmLines.map((l) => l.text)
      .filter((t) => t.startsWith('lançado'))

  expect(await text({ since: 1990 })).toEqual([
    'lançado em 2015, de 1990 em diante',
  ])
  expect(await text({ until: 2015 })).toEqual(['lançado em 2015, até 2015'])
})

test('an inverted range is invalid usage', async () => {
  const outcome = await useFixture().run(
    recommend({ attendees: ['dono'], since: 2020, until: 2010 }),
  )

  expect(outcome).toEqual({
    exitCode: 2,
    output: {
      error: {
        code: 'invalid_usage',
        message: '--desde 2020 depois de --ate 2010',
      },
    },
  })
})

test('the stored range reads as the Cartaz shows it', () => {
  const label = (since: number | null, until: number | null) =>
    constraintLabel({ name: 'year', since, until })

  expect(label(1990, null)).toBe('de 1990 em diante')
  expect(label(null, 2015)).toBe('até 2015')
  expect(label(2012, 2016)).toBe('entre 2012 e 2016')
})

describe('ranking and coverage', () => {
  test.each<[Partial<RecommendRequest>, number, string]>([
    [{ since: 2016 }, 54, 'tt9000104'],
    [{ until: 2018 }, 59, 'tt9000103'],
    [{ since: 2015, until: 2016 }, 17, 'tt9000102'],
  ])('%j', async (request, size, first) => {
    await expectRanking(size, first, useFixture(), {
      attendees: ['dono'],
      count: 100,
      ...request,
    })
  })
})

// Only ours

// "só o que temos" (`onlyOurs`, #496): only a film offered in Brazil on one
// of the services, as a subscription, free or with ads, stays. Recorded
// TMDB offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix
// and Claro video (subscription), free on Pluto TV, for rent and to buy on
// Apple TV; Sal & Ferrugem and Noite de Estreia have no Brazilian offer;
// TMDB does not know the others.

const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS } as const
const NETFLIX = 8
const PLUTO = 300
const APPLE = 2

const withServices = (
  fixture: Fixture,
  services?: ReadonlyArray<number>,
  vars: Vars = TMDB,
) =>
  engineRecommendation(
    fixture,
    {
      attendees: ['dono'],
      count: 100,
      ...(services && { onlyOurs: { services } }),
    },
    vars,
  )

describe('só o que temos', () => {
  test('keeps a film on one of the services, by subscription or free', async () => {
    const fixture = useFixture()

    expect(titles(await withServices(fixture, [NETFLIX]))).toEqual([
      'As Horas Lentas',
    ])
    expect(titles(await withServices(fixture, [PLUTO]))).toEqual([
      'As Horas Lentas',
    ])
  })

  test('a service counts the offers under its other TMDB id (#1186)', async () => {
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938).
    expect(titles(await withServices(useFixture(), [1796]))).toEqual([
      'As Horas Lentas',
    ])
  })

  test('a film only for rent or to buy on the services is out', async () => {
    const out = await withServices(useFixture(), [APPLE])

    expect(titles(out)).toEqual([])
    expect(out.constraints['only_ours']).toMatchObject({
      services: [APPLE],
      removed: expect.any(Number),
    })
  })

  test('a film with no Brazilian offer, or that TMDB does not know, is out', async () => {
    const fixture = useFixture()
    const before = titles(await withServices(fixture))
    expect(before).toEqual(
      expect.arrayContaining(['Sal & Ferrugem', 'Noite de Estreia']),
    )

    const after = titles(await withServices(fixture, [NETFLIX, 73]))

    expect(after).not.toContain('Sal & Ferrugem') // Tubi only in the US
    expect(after).not.toContain('Noite de Estreia')
  })

  test('past its own reach the film is not asked, and is out', async () => {
    const fixture = useFixture()
    // As Horas Lentas, on Netflix, is first in the order: with a reach of
    // 0 it is not asked, and cannot be confirmed.
    const weights = weightsWith(fixture, 'reach = 200', 'reach = 0')

    const out = await withServices(fixture, [NETFLIX], { ...TMDB, ...weights })

    expect(titles(out)).toEqual([])
  })

  test('without the TMDB key nothing is out, and a warning says so', async () => {
    const fixture = useFixture()
    const before = titles(await withServices(fixture, undefined, {}))

    const out = await withServices(fixture, [NETFLIX], {
      FILMES_GRAVACOES: RECORDINGS,
    })

    expect(titles(out)).toEqual(before)
    expect(out.warnings.join(' ')).toContain(
      'Só o que temos não vale nesta Recomendação',
    )
  })
})

test('the Session stores the services, and it reads "só no que vocês têm"', async () => {
  const asked = await Effect.runPromise(
    readConstraints({ onlyOurs: { services: [NETFLIX, 337, NETFLIX] } }),
  )

  expect(storedConstraints(asked)).toEqual([
    { name: 'only_ours', services: [NETFLIX, 337] },
  ])
  expect(constraintLabel({ name: 'only_ours', services: [NETFLIX] })).toBe(
    'só no que vocês têm',
  )
  const none = await Effect.runPromise(readConstraints({}))
  expect(none.map((c) => c.name)).not.toContain('only_ours')
})

describe('in a Session', () => {
  const open = (fixture: Fixture, request: RecommendSessionRequest) =>
    fixture.ok(recommendSession({ count: 5, ...request }), TMDB)

  test('is said at the top, kept by a refazer, and never relaxed', async () => {
    const fixture = useFixture()
    const session = await open(fixture, {
      attendees: ['dono'],
      onlyOurs: { services: [NETFLIX] },
    })
    const id = session.session.id

    expect(session.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
    expect(session.shortfall).toMatchObject({
      asked: 5,
      found: 1,
      ours: true,
    })
    expect(session.shortfall?.relaxed ?? []).toEqual([])
    const shown = await fixture.ok(billboardModel({ session: id }))
    expect(shown.request.parts).toContain('só no que vocês têm')
    // The Falta names it: Só o que temos is what emptied the list (#500).
    expect(shown.shortfall).toBe(
      'Só 1 filme no que vocês têm passou, dos 5 pedidos.',
    )

    const redone = await open(fixture, { attendees: ['dono'], session: id })
    expect(redone.constraints['only_ours']).toMatchObject({
      services: [NETFLIX],
    })
    expect(redone.films.map((f) => f.title)).toEqual(['As Horas Lentas'])
  })

  test('no services on a refazer turns it off', async () => {
    const fixture = useFixture()
    const session = await open(fixture, {
      attendees: ['dono'],
      onlyOurs: { services: [NETFLIX] },
    })

    const redone = await open(fixture, {
      attendees: ['dono'],
      session: session.session.id,
      onlyOurs: { services: [] },
    })

    expect(redone.constraints).not.toHaveProperty('only_ours')
    expect(redone.films).toHaveLength(5)
  })
})

// With person

// Com fulano (`withPeople`, #649): only the films with one of the people
// asked in a direção, roteiro, elenco (any billing), fotografia or produtor
// edge pass. In the fixture (LEIAME) Helena Prado (Q9000001) directs 101–106
// and Sombra Morna (3401); 106 has too few votes and Sombra Morna too low a
// rating to be Candidates. Rita Lobo (Q9001902) is in the cast of Ponte
// Aérea (201), Voo Noturno (1902) and Escala em Lisboa (3501), where she is
// past the first 3 credits.

const HELENA_PRADO = 'Q9000001'
const RITA_LOBO = 'Q9001902'

const failure = async (
  fixture: Fixture,
  request: Partial<RecommendRequest>,
) => {
  const outcome = await fixture.run(
    recommend({ attendees: ['dono'], ...request }),
  )
  return (outcome.output as { error: { code: string; message: string } }).error
}

describe('with a person', () => {
  test("a director's films pass and the rest leave", async () => {
    const out = await all(useFixture(), { withPeople: [HELENA_PRADO] })

    expect(new Set(titles(out))).toEqual(
      new Set([
        'O Farol de Areia',
        'Maré Baixa',
        'Cidade de Vidro',
        'As Horas Lentas',
        'Sal e Ferrugem',
      ]),
    )
    expect(out.constraints['with_person']).toMatchObject({
      people: [HELENA_PRADO],
      names: ['Helena Prado'],
    })
  })

  test('a cast member past the first 3 credits still passes', async () => {
    const out = await all(useFixture(), { withPeople: [RITA_LOBO] })

    expect(titles(out)).toContain('Escala em Lisboa')
    expect(new Set(titles(out))).toEqual(
      new Set(['Ponte Aérea', 'Voo Noturno', 'Escala em Lisboa']),
    )
  })

  test('with several people, a film with any of them passes', async () => {
    const out = await all(useFixture(), {
      withPeople: [HELENA_PRADO, RITA_LOBO],
    })

    expect(titles(out)).toHaveLength(8)
  })

  test('a person out of the Catálogo is unknown_target', async () => {
    expect(await failure(useFixture(), { withPeople: ['Q123456789'] })).toEqual(
      {
        code: 'unknown_target',
        message: "'Q123456789' não está no Catálogo",
      },
    )
  })

  test('an id that is not a Wikidata QID is invalid usage', async () => {
    expect(
      (await failure(useFixture(), { withPeople: ['Helena Prado'] })).code,
    ).toBe('invalid_usage')
  })

  test('the Session stores it, and it reads "com Helena Prado"', async () => {
    const asked = await Effect.runPromise(
      readConstraints({ withPeople: [HELENA_PRADO] }),
    )

    expect(storedConstraints(asked)).toEqual([
      { name: 'with_person', people: [HELENA_PRADO], names: [] },
    ])
    expect(
      constraintLabel({
        name: 'with_person',
        people: [HELENA_PRADO, RITA_LOBO],
        names: ['Helena Prado', 'Rita Lobo'],
      }),
    ).toBe('com Helena Prado e Rita Lobo')
  })
})

// Watchlist only

// "das nossas listas" (`watchlistOnly`, #504): only the film on some
// Presente's current Watchlist stays. Teo puts Jardim Suspenso and Dia de
// Feira on his Trakt watchlist, Iara puts Dia de Feira and Piada Pronta on
// hers. A Já visto takes the film off her list (as the Watchlist signal
// reads it), but the film stays while it is on the other's.

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const JARDIM = 'tt9000301'
const FEIRA = 'tt9001101'
const PIADA = 'tt9005602'

const onTrakt = (imdb: string, rank: number) => ({
  rank,
  id: 7000 + rank,
  listed_at: '2025-03-10T21:00:00.000Z',
  notes: null,
  type: 'movie',
  movie: { title: imdb, year: 2017, ids: { imdb } },
})

const watchlistOf = (fixture: Fixture, person: string, films: string[]) =>
  fixture.ok(
    importTrakt({
      person,
      original: `trakt-${person}.zip`,
      content: zipOf([
        [
          'trakt-export/watchlist.json',
          JSON.stringify(films.map((f, i) => onTrakt(f, i + 1))),
        ],
      ]),
      author: AUTHOR,
    }),
  )

const withLists = async (fixture: Fixture) => {
  await watchlistOf(fixture, 'teo', [JARDIM, FEIRA])
  await watchlistOf(fixture, 'iara', [FEIRA, PIADA])
  return fixture
}

const both = (fixture: Fixture) =>
  engineRecommendation(fixture, {
    attendees: ['teo', 'iara'],
    count: 100,
    watchlistOnly: true,
  })

test('only the films on either Presente watchlist pass', async () => {
  const out = await both(await withLists(useFixture()))

  expect(titles(out).toSorted()).toEqual([
    'Dia de Feira',
    'Jardim Suspenso',
    'Piada Pronta',
  ])
  expect(out.constraints['watchlist_only']?.['removed']).toBeGreaterThan(0)
})

test('a film she has seen leaves her list, but stays on the other one', async () => {
  const fixture = await withLists(useFixture())
  await fixture.ok(personSeen({ person: 'teo', film: JARDIM }))
  await fixture.ok(personSeen({ person: 'teo', film: FEIRA }))

  expect(titles(await both(fixture)).toSorted()).toEqual([
    'Dia de Feira',
    'Piada Pronta',
  ])
})

test('a Presente with no watchlist adds nothing', async () => {
  const fixture = await withLists(useFixture())

  const out = await engineRecommendation(fixture, {
    attendees: ['teo', 'vera'],
    count: 100,
    watchlistOnly: true,
  })

  expect(titles(out).toSorted()).toEqual(['Dia de Feira', 'Jardim Suspenso'])
})

test('reads as "só das listas" and is stored', async () => {
  const fixture = useFixture()
  const read = await fixture.ok(readConstraints({ watchlistOnly: true }))
  const stored = storedConstraints(read)

  expect(stored).toEqual([{ name: 'watchlist_only' }])
  expect(constraintLabel({ name: 'watchlist_only' })).toBe('só das listas')
  const off = await fixture.ok(readConstraints({ watchlistOnly: false }))
  expect(off.map((c) => c.name)).not.toContain('watchlist_only')
})

test('the Session stores it, a redo keeps it, and the Cartaz says how many came from the lists', async () => {
  const fixture = await withLists(useFixture())
  const first = await fixture.ok(
    recommendSession({
      attendees: ['teo', 'iara'],
      count: 10,
      watchlistOnly: true,
    }),
  )
  const cartaz = await fixture.ok(billboard({ session: first.session.id }))

  expect(first.shortfall).toMatchObject({ asked: 10, found: 3, lists: true })
  expect(cartaz.billboard.shortfall).toBe(
    'Só 3 filmes das listas passaram, dos 10 pedidos.',
  )
  const redo = await fixture.ok(sessionRedoRequest(first.session.id))
  expect(redo.watchlistOnly).toBe(true)
  const again = await fixture.ok(recommendSession(redo))
  expect(again.films.map((f) => f.title).toSorted()).toEqual(
    first.films.map((f) => f.title).toSorted(),
  )
})

test('one film from the lists, and none', async () => {
  const fixture = useFixture()
  await watchlistOf(fixture, 'teo', [JARDIM])
  const strip = async (attendees: string[]) => {
    const out = await fixture.ok(
      recommendSession({ attendees, count: 5, watchlistOnly: true }),
    )
    return (await fixture.ok(billboard({ session: out.session.id }))).billboard
      .shortfall
  }

  expect(await strip(['teo'])).toBe(
    'Só 1 filme das listas passou, dos 5 pedidos.',
  )
  expect(await strip(['vera'])).toBe(
    'Nenhum filme das listas passou nas Restrições.',
  )
})
