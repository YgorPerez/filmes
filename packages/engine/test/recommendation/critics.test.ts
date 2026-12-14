import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  rebuild,
  recommendSession,
  panelSliders,
  type RecommendRequest,
  type RecommendedFilm,
  type Recommendation,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { RECORDED, RECORDINGS } from '../sources/support.ts'
import { engineRecommendation, film, titles, weightsWith } from './support.ts'

const request = { attendees: ['teo'], since: 2025, count: 3 }

// Critics

// The critics' score (#282): Rotten Tomatoes and Metacritic, read from the
// OMDb answer of a film in the top `[constraints] on_demand_reach`, show as
// film lines and add a bonus that reorders only within that top.

// Only the three films of `tests/fixture/critics` are from 2025: by votes,
// Meia-Luz, Os Telhados and Rua Larga, all "só palpites" for Teo.

/** Adds the critics' films to a private catalog copy, so the
 * recorded recommendations keep their inputs. */
const addCriticsFilms = async (fixture: Fixture): Promise<void> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  const csv = readFileSync(
    join(ROOT, 'tests/fixture/critics/filmes.csv'),
    'utf8',
  )
  appendFileSync(join(catalog, 'filmes.csv'), csv.slice(csv.indexOf('\n') + 1))
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
}

const criticsOf = (item: {
  filmLines: ReadonlyArray<{ source: string | null }>
}) => item.filmLines.filter((line) => line.source === 'OMDb')

describe("the critics' score", () => {
  test('a recorded OMDb answer gives the lines and moves the film up', async () => {
    const fixture = useFixture()
    await addCriticsFilms(fixture)

    const out = await fixture.ok(recommendSession(request), RECORDED)

    expect(titles(out)).toEqual(['Rua Larga', 'Meia-Luz', 'Os Telhados'])
    const scored = film(out, 'Rua Larga')
    expect(criticsOf(scored)).toMatchObject([
      {
        person: null,
        text: '93% no Rotten Tomatoes',
        date: '2026-11-20',
        contribution: 0.0465,
      },
      { person: null, text: 'nota 81 no Metacritic', contribution: 0.0405 },
    ])
    expect(scored.onlyGuesses).toBe(true)
    expect(scored.utility.teo).toBeNull()
    // No score, never a penalty: an answer without one, and no answer.
    expect(criticsOf(film(out, 'Os Telhados'))).toEqual([])
    expect(criticsOf(film(out, 'Meia-Luz'))).toEqual([])
    expect(out.warnings).toEqual([])

    const model = await fixture.ok(billboardModel({ session: out.session.id }))
    const cardOf = (id: string) => model.films.find((card) => card.id === id)
    expect(cardOf(scored.id)?.critics).toEqual([
      '93% no Rotten Tomatoes',
      'nota 81 no Metacritic',
    ])
    expect(cardOf(film(out, 'Meia-Luz').id)?.critics).toBeUndefined()
  })

  test('a film past the top the sources reach is not asked and does not move', async () => {
    const fixture = useFixture()
    await addCriticsFilms(fixture)

    const out = await engineRecommendation(fixture, request, {
      ...RECORDED,
      ...weightsWith(fixture, 'on_demand_reach = 50', 'on_demand_reach = 2'),
    })

    expect(titles(out)).toEqual(['Meia-Luz', 'Os Telhados', 'Rua Larga'])
    expect(criticsOf(film(out, 'Rua Larga'))).toEqual([])
  })

  test('with the weight at 0 the lines stay and the order does not move', async () => {
    const fixture = useFixture()
    await addCriticsFilms(fixture)

    const out = await engineRecommendation(fixture, request, {
      ...RECORDED,
      ...weightsWith(
        fixture,
        '[critics]\nweight = 0.1',
        '[critics]\nweight = 0',
      ),
    })

    expect(titles(out)).toEqual(['Meia-Luz', 'Os Telhados', 'Rua Larga'])
    expect(criticsOf(film(out, 'Rua Larga'))).toMatchObject([
      { text: '93% no Rotten Tomatoes', contribution: 0 },
      { text: 'nota 81 no Metacritic', contribution: 0 },
    ])
  })

  test('an OMDb that fails for every film asked at once warns once', async () => {
    const fixture = useFixture()
    await addCriticsFilms(fixture)
    const recordings = join(fixture.root, 'recordings')
    cpSync(RECORDINGS, recordings, { recursive: true })
    for (const id of ['tt9028201', 'tt9028202', 'tt9028203'])
      writeFileSync(
        join(recordings, 'omdb', `${id}.falha.json`),
        JSON.stringify({ motivo: 'HTTP 503' }),
      )

    const out = await engineRecommendation(fixture, request, {
      ...RECORDED,
      FILMES_GRAVACOES: recordings,
    })

    expect(titles(out)).toEqual(['Meia-Luz', 'Os Telhados', 'Rua Larga'])
    expect(criticsOf(film(out, 'Rua Larga'))).toEqual([])
    expect(out.warnings.filter((w) => w.startsWith('OMDb'))).toHaveLength(1)
  })

  test('without the OMDb key there is no score and no warning', async () => {
    const fixture = useFixture()
    await addCriticsFilms(fixture)

    const out = await engineRecommendation(fixture, request, {
      ...RECORDED,
      FILMES_OMDB_CHAVE: undefined,
    })

    expect(titles(out)).toEqual(['Meia-Luz', 'Os Telhados', 'Rua Larga'])
    expect(criticsOf(film(out, 'Rua Larga'))).toEqual([])
    expect(out.warnings).toEqual([])
  })
})

// Acclaim

// The Painel's Aclamado ↔ Tanto faz slider (#1007, map #985): a multiplier
// on the film's own acclaim bonuses (IMDb rating, awards, curated lists,
// critics), never on the request's or anyone's utility. Step 5 ranks as if
// those bonuses weighed nothing, step 1 as if they weighed twice as much.

const ask = (fixture: Fixture, request: Partial<RecommendRequest>, vars = {}) =>
  engineRecommendation(
    fixture,
    { attendees: ['dono'], count: 50, ...request },
    vars,
  )

/** `config/weights.toml` with the acclaim bonuses at `scale` times
 * theirs. */
const acclaimWeights = (fixture: Fixture, scale: number) =>
  weightsWith(
    fixture,
    '\nweight = 0.3\n\n[no_sad]',
    `\nweight = ${0.3 * scale}\n\n[no_sad]`,
    [
      ['[awards]\nweight = 0.1', `[awards]\nweight = ${0.1 * scale}`],
      [
        '[curated_lists]\nweight = 0.1',
        `[curated_lists]\nweight = ${0.1 * scale}`,
      ],
    ],
  )

const imdbLine = (out: Awaited<ReturnType<typeof ask>>, title: string) =>
  film(out, title).filmLines.find((l) => l.text.endsWith('no IMDb'))

describe('the slider Aclamado ↔ Tanto faz', () => {
  test('has 5 steps from the acclaim ×2 to nothing', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'acclaim')).toEqual({
      name: 'acclaim',
      label: 'Aclamado ↔ Tanto faz',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem aclamado', value: 2 },
        { step: 2, label: 'mais aclamado', value: 1.5 },
        { step: 3, label: 'normal', value: 1 },
        { step: 4, label: 'menos aclamado', value: 0.5 },
        { step: 5, label: 'tanto faz', value: 0 },
      ],
    })
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { acclaim: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('scales the IMDb rating line', async () => {
    const fixture = useFixture()

    expect(imdbLine(await ask(fixture, {}), 'As Horas Lentas')).toMatchObject({
      text: 'nota 7,4 no IMDb',
      contribution: 0.04,
    })
    expect(
      imdbLine(
        await ask(fixture, { panel: { acclaim: 1 } }),
        'As Horas Lentas',
      ),
    ).toMatchObject({ contribution: 0.08 })
    expect(
      imdbLine(
        await ask(fixture, { panel: { acclaim: 5 } }),
        'As Horas Lentas',
      ),
    ).toMatchObject({ contribution: 0 })
  })

  test('step 5 orders as without the acclaim bonuses, step 1 as with them doubled', async () => {
    const fixture = useFixture()
    const plain = titles(await ask(fixture, {}))
    const none = titles(await ask(fixture, { panel: { acclaim: 5 } }))
    const twice = titles(await ask(fixture, { panel: { acclaim: 1 } }))

    expect(none).toEqual(
      titles(await ask(fixture, {}, acclaimWeights(fixture, 0))),
    )
    expect(twice).toEqual(
      titles(await ask(fixture, {}, acclaimWeights(fixture, 2))),
    )
    expect(none).not.toEqual(plain)
  })

  test("the critics' score goes with the slider", async () => {
    const fixture = useFixture()
    const catalog = join(fixture.root, 'catalog')
    cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/critics/filmes.csv'),
      'utf8',
    )
    appendFileSync(
      join(catalog, 'filmes.csv'),
      csv.slice(csv.indexOf('\n') + 1),
    )
    await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
    const request = { attendees: ['teo'], since: 2025, count: 3 }
    const critics = (out: Awaited<ReturnType<typeof ask>>) =>
      film(out, 'Rua Larga')
        .filmLines.filter((l) => l.source === 'OMDb')
        .map((l) => l.contribution)

    const loud = await fixture.ok(
      recommendSession({ ...request, panel: { acclaim: 1 } }),
      RECORDED,
    )
    const quiet = await fixture.ok(
      recommendSession({ ...request, panel: { acclaim: 5 } }),
      RECORDED,
    )

    expect(critics(loud)).toEqual([0.093, 0.081])
    expect(titles(loud)[0]).toBe('Rua Larga')
    expect(critics(quiet)).toEqual([0, 0])
    expect(titles(quiet)).toEqual(['Meia-Luz', 'Os Telhados', 'Rua Larga'])
  })
})

// Awards

test('major awards and nominations raise only the film score and appear on the Cartaz', async () => {
  const fixture = useFixture()
  // Extend a private catalog copy so the recorded recommendations keep their
  // original inputs.
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const file of ['filmes.csv', 'entidades.csv', 'arestas.csv']) {
    const csv = readFileSync(join(ROOT, 'tests/fixture/awards', file), 'utf8')
    appendFileSync(join(catalog, file), csv.slice(csv.indexOf('\n') + 1))
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })

  const out = await fixture.ok(recommendSession(request))
  expect(titles(out)).toEqual(['A Travessia', 'O Pátio', 'Depois da Chuva'])
  const winner = film(out, 'O Pátio')
  const nominee = film(out, 'A Travessia')
  const unlisted = film(out, 'Depois da Chuva')
  const awardsOf = (item: typeof winner) =>
    item.filmLines.filter((line) => line.source === 'Wikidata')
  expect(awardsOf(winner)).toMatchObject([
    {
      person: null,
      text: 'Oscar de melhor filme',
      date: '2026-11-20',
      contribution: 0.1,
    },
    { person: null, text: 'indicado à Palma de Ouro', contribution: 0 },
  ])
  expect(awardsOf(nominee)).toMatchObject([
    { text: 'indicado à Palma de Ouro', contribution: 0.1 },
  ])
  expect(awardsOf(unlisted)).toEqual([])
  expect(winner.onlyGuesses).toBe(true)
  expect(winner.utility.teo).toBeNull()

  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  expect(model.films.find((card) => card.id === winner.id)?.awards).toEqual([
    'Oscar de melhor filme',
    'indicado à Palma de Ouro',
  ])
  expect(
    model.films.find((card) => card.id === unlisted.id)?.awards,
  ).toBeUndefined()

  const noBonus = await engineRecommendation(
    fixture,
    request,
    weightsWith(fixture, '[awards]\nweight = 0.1', '[awards]\nweight = 0'),
  )
  expect(titles(noBonus)).toEqual(['Depois da Chuva', 'A Travessia', 'O Pátio'])
  expect(awardsOf(film(noBonus, 'O Pátio'))).toHaveLength(2)
})

// Curated lists

// The curated lists (#411): the Criterion Collection and the main
// competition of Cannes, Berlin and Venice show as film lines and add a
// bonus to the order once per film, as the awards (#281). Not a Fato.

// Only the four films of `tests/fixture/curated_lists` are from 2025.
const curatedListsRequest = { attendees: ['teo'], since: 2025, count: 4 }

const LIST_LINES = new Set([
  'na Criterion Collection',
  'na competição de Cannes',
  'na competição de Berlim',
  'na competição de Veneza',
])

const listsOf = (item: Pick<RecommendedFilm, 'filmLines'>) =>
  item.filmLines.filter((line) => LIST_LINES.has(line.text))

test('the Criterion Collection and the festival competitions raise only the film score and appear on the Cartaz', async () => {
  const fixture = useFixture()
  // Extend a private catalog copy so the recorded recommendations keep their
  // original inputs.
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const file of ['filmes.csv', 'entidades.csv', 'arestas.csv']) {
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/curated_lists', file),
      'utf8',
    )
    appendFileSync(join(catalog, file), csv.slice(csv.indexOf('\n') + 1))
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })

  const out = await fixture.ok(recommendSession(curatedListsRequest))
  expect(titles(out)).toEqual([
    'A Palma',
    'O Festival',
    'A Coleção',
    'Fora da Lista',
  ])
  const both = film(out, 'A Coleção')
  expect(listsOf(both)).toMatchObject([
    {
      person: null,
      text: 'na Criterion Collection',
      source: 'Wikidata',
      date: '2026-11-20',
      contribution: 0.1,
    },
    {
      person: null,
      text: 'na competição de Cannes',
      source: 'Wikipedia',
      contribution: 0,
    },
  ])
  expect(both.onlyGuesses).toBe(true)
  expect(both.utility.teo).toBeNull()
  // A festival outside the config shows nothing.
  expect(listsOf(film(out, 'O Festival'))).toMatchObject([
    { text: 'na competição de Veneza', contribution: 0.1 },
  ])
  // The Palma de Ouro already says it competed in Cannes.
  const palme = film(out, 'A Palma')
  expect(listsOf(palme)).toEqual([])
  expect(palme.filmLines.map((line) => line.text)).toContain(
    'indicado à Palma de Ouro',
  )
  expect(listsOf(film(out, 'Fora da Lista'))).toEqual([])
  // The competitions come from the English Wikipedia, under CC BY-SA.
  expect(out.attributions.map((a) => a.source)).toContain('Wikipedia')

  const model = await fixture.ok(billboardModel({ session: out.session.id }))
  const cardOf = (id: string) => model.films.find((card) => card.id === id)
  expect(cardOf(both.id)?.curatedLists).toEqual([
    'na Criterion Collection',
    'na competição de Cannes',
  ])
  expect(cardOf(palme.id)?.curatedLists).toBeUndefined()
  expect(cardOf(film(out, 'Fora da Lista').id)?.curatedLists).toBeUndefined()

  const noBonus = await engineRecommendation(
    fixture,
    curatedListsRequest,
    weightsWith(
      fixture,
      '[curated_lists]\nweight = 0.1',
      '[curated_lists]\nweight = 0',
    ),
  )
  expect(titles(noBonus)).toEqual([
    'A Palma',
    'Fora da Lista',
    'O Festival',
    'A Coleção',
  ])
  expect(listsOf(film(noBonus, 'A Coleção'))).toHaveLength(2)
})

// Popularity mood

// The Climas conhecido and desconhecido (#387): the pull comes from the
// film's IMDb votes, on a log scale from 1,000 to 1,000,000 votes centred at
// 31,623 (#386). In the fixture, Pequenos Milagres has 80,000 votes, Maré
// Baixa 32,000, Dia de Feira 13,000 and Mar Aberto 1,000.

const popularityMoodAsk = (
  fixture: Fixture,
  moods: string[],
): Promise<Recommendation> =>
  engineRecommendation(fixture, { attendees: ['dono'], count: 100, moods })

const moodLines = (out: Recommendation, title: string) =>
  film(out, title).filmLines.filter((l) => l.text.startsWith('Clima'))

describe('the Clima conhecido', () => {
  test('a film with many votes gets a line with its votes, as strong metadata', async () => {
    const out = await popularityMoodAsk(useFixture(), ['conhecido'])

    const [line] = moodLines(out, 'Pequenos Milagres')
    expect(line).toMatchObject({
      person: null,
      text: 'Clima conhecido: 80.000 votos no IMDb',
      source: 'IMDb',
      strength: 'strong',
      kind: 'metadata',
    })
    // (log10(80,000) − 3) / 3 = 0.634; 2 × 0.634 − 1 = 0.269; × 0.1.
    expect(line?.contribution).toBeCloseTo(0.0269, 4)
  })

  test('a film below 31,623 votes gets no line, one just above a small one', async () => {
    const out = await popularityMoodAsk(useFixture(), ['conhecido'])

    expect(moodLines(out, 'Dia de Feira')).toEqual([])
    // (log10(32,000) − 3) / 3 = 0.5017; 2 × 0.5017 − 1 = 0.0034; × 0.1.
    expect(moodLines(out, 'Maré Baixa')[0]?.contribution).toBe(0.0003)
  })
})

describe('the Clima desconhecido', () => {
  test('a film with few votes gets the line, one with many none', async () => {
    const out = await popularityMoodAsk(useFixture(), ['desconhecido'])

    expect(moodLines(out, 'Mar Aberto')).toMatchObject([
      {
        text: 'Clima desconhecido: 1.000 votos no IMDb',
        strength: 'strong',
        kind: 'metadata',
        contribution: 0.1,
      },
    ])
    // (log10(13,000) − 3) / 3 = 0.371; 1 − 2 × 0.371 = 0.257; × 0.1.
    expect(moodLines(out, 'Dia de Feira')[0]?.contribution).toBeCloseTo(
      0.0257,
      4,
    )
    expect(moodLines(out, 'Pequenos Milagres')).toEqual([])
  })
})

describe('a Clima of popularity', () => {
  test('pulls the order, removes no film and is no Fact', async () => {
    const fixture = useFixture()
    const without = await popularityMoodAsk(fixture, [])
    const unknown = await popularityMoodAsk(fixture, ['desconhecido'])

    expect(titles(unknown).sort()).toEqual(titles(without).sort())
    expect(titles(unknown).indexOf('Mar Aberto')).toBeLessThan(
      titles(without).indexOf('Mar Aberto'),
    )
    // Dono has no Fact about Mar Aberto: it stays "só palpites".
    expect(film(unknown, 'Mar Aberto').onlyGuesses).toBe(true)
  })
})
