import { appendFileSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  billboardModel,
  choiceSettings,
  choiceSettingsSet,
  filmPage,
  personState,
  personVeto,
  programSave,
  rebuild,
  recommendSession,
  withProgram,
  type RecommendedFilm,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

// The signals with no measured gain left the engine (#3823): director, writer, genre, photography, producer and creator
// as links of the taste path, and the bonus of the curated lists. The prizes left by the Owner's decision (#4017). What
// the Pessoa says herself and what a request asks for still read those facts, and so do the pages.

const HELENA_PRADO = 'Q9000001'
const WESTERN = 'Q9001904'
const STUDIO = 'Q9055807'
const CRITERION = 'Q1204187'
const CANNES = 'Q42369'
const PALME = 'Q179808'
const OSCAR = 'Q102427'
const HOURS = 'tt9000104'

/** The fixture with a film of a director she rated high that won the Palma de Ouro and is on the Criterion Collection,
 * and Pequenos Milagres made by a studio; `more` are other edges. */
const withFacts = async (fixture: Fixture, more = ''): Promise<Fixture> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  appendFileSync(
    join(catalog, 'arestas.csv'),
    `${HOURS},colecao,${CRITERION},Wikidata,2026-11-20
${HOURS},competicao,${CANNES},Wikipedia,2026-11-20
${HOURS},premio,${PALME},Wikidata,2026-11-20
tt9000601,estudio,${STUDIO},Wikidata,2026-11-20
${more}`,
  )
  appendFileSync(
    join(catalog, 'entidades.csv'),
    `${CRITERION},Criterion Collection
${CANNES},Festival de Cannes
${PALME},Palma de Ouro
${OSCAR},Oscar de melhor filme
`,
  )
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

const linesOf = (one: RecommendedFilm) =>
  [...one.filmLines, ...Object.values(one.evidence).flat()].map((e) => e.text)

const REMOVED =
  /dirigido por|também de |escrito por|do gênero|fotografia de|produzido por|criada por|Criterion|Cannes|Palma/

/** A weight for each signal that left, as a file saved before keeps it. */
const SAVED = {
  links: {
    director: 3,
    writer: 0,
    genre: 2,
    cinematography: 1,
    producer: 1,
    creator: 2,
  },
  bonuses: { curated_lists: 5, awards: 5 },
}

const saveOldWeights = (fixture: Fixture) => {
  const file = 'people/bruno.md'
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace('---\n', `---\nsettings: ${JSON.stringify(SAVED)}\n`),
  )
}

const bruno = (fixture: Fixture, more: object = {}) =>
  engineRecommendation(fixture, { attendees: ['bruno'], count: 100, ...more })

describe('the signals with no measured gain', () => {
  test('give no reason and no place in the order', async () => {
    const fixture = await withFacts(useFixture())
    const out = await bruno(fixture)

    expect(out.films.flatMap(linesOf).filter((l) => REMOVED.test(l))).toEqual(
      [],
    )
    // Three high Notas for her director, and the list: nothing to say.
    expect(film(out, 'As Horas Lentas').evidence['bruno']).toMatchObject([
      { text: 'sem fato', contribution: 0 },
    ])
    // Her prize and her lists leave the film where it was.
    const plain = await bruno(useFixture())
    expect(titles(out)).toEqual(titles(plain))
    expect(film(out, 'As Horas Lentas').filmLines).toEqual(
      film(plain, 'As Horas Lentas').filmLines,
    )
    // The links that stay still speak.
    expect(linesOf(film(out, 'Voo Noturno'))).toContainEqual(
      expect.stringContaining('também com Rita Lobo'),
    )
    expect(linesOf(film(out, 'Fronteira II'))).toContainEqual(
      expect.stringContaining('também da série Trilogia da Fronteira'),
    )
  })

  test('the page of the film still says who directed it, its prize and its list', async () => {
    const page = await (
      await withFacts(useFixture())
    ).ok(filmPage({ id: HOURS }))

    expect(page.directors.map((d) => d.name)).toEqual(['Helena Prado'])
    expect(page.awards).toEqual([
      { id: PALME, name: 'Palma de Ouro', won: true, text: 'Palma de Ouro' },
    ])
    // The Palma already says it competed in Cannes.
    expect(page.curatedLists).toEqual([
      {
        id: CRITERION,
        name: 'Criterion Collection',
        text: 'na Criterion Collection',
      },
    ])
  })

  test('the page tells a nomination from a win, and a prize it won and was nominated for is a win', async () => {
    const page = await (
      await withFacts(
        useFixture(),
        `${HOURS},indicacao,${PALME},Wikidata,2026-11-20
${HOURS},indicacao,${OSCAR},Wikidata,2026-11-20
`,
      )
    ).ok(filmPage({ id: HOURS }))

    expect(page.awards).toEqual([
      { id: PALME, name: 'Palma de Ouro', won: true, text: 'Palma de Ouro' },
      {
        id: OSCAR,
        name: 'Oscar de melhor filme',
        won: false,
        text: 'indicado ao Oscar de melhor filme',
      },
    ])
  })

  // Teo has no Nota and Iara two, both only linked by a director; the Escala of either is the population's.
  test.each(['teo', 'iara'])(
    'someone with few Notas (%s) still gets a full list',
    async (person) => {
      const out = await engineRecommendation(useFixture(), {
        attendees: [person],
        count: 10,
      })

      expect(out.films).toHaveLength(10)
    },
  )
})

describe('Como o app escolhe', () => {
  test('offers only the weights the engine reads', async () => {
    const { defaults } = await useFixture().ok(
      choiceSettings({ person: 'bruno' }),
    )

    expect(Object.keys(defaults.links)).toEqual(['cast', 'series'])
    expect(Object.keys(defaults.bonuses)).toEqual([
      'imdb_rating',
      'critics',
      'era',
    ])
  })
})

describe('a weight saved before for one of them', () => {
  test('is ignored', async () => {
    const plain = await bruno(useFixture())
    const fixture = useFixture()
    saveOldWeights(fixture)

    expect(
      (await fixture.ok(choiceSettings({ person: 'bruno' }))).settings,
    ).toEqual({})
    expect(await bruno(fixture)).toEqual(plain)
    // An app from before still sends them.
    const saved = await fixture.ok(
      choiceSettingsSet({
        person: 'bruno',
        settings: { ...SAVED, links: { ...SAVED.links, cast: 1 } },
      }),
    )
    expect(saved.settings).toEqual({ links: { cast: 1 } })
  })

  test('is ignored also in a Programa and in a Casa', async () => {
    const fixture = useFixture()
    saveOldWeights(fixture)
    const owner = { owner: 'bruno' }
    await fixture.ok(
      programSave({ name: 'Sexta', fields: { moods: ['leve'] } }),
      {},
      owner,
    )

    const program = await fixture.ok(withProgram('Sexta', {}), {}, owner)
    const inProgram = await fixture.ok(
      recommendSession({ ...program, attendees: ['bruno'] }),
      {},
      owner,
    )
    const inHousehold = await fixture.ok(
      recommendSession({
        attendees: ['bruno', 'iara'],
        household: 'casa-do-bruno',
      }),
      {},
      owner,
    )

    expect(inProgram.films.length).toBeGreaterThan(0)
    expect(inHousehold.films.length).toBeGreaterThan(0)
    expect(inProgram.settings).toBeUndefined()
    expect(inHousehold.settings).toBeUndefined()
  })
})

describe('what she says and what she asks for', () => {
  test.each([
    ['a director', HELENA_PRADO, 'As Horas Lentas'],
    ['a genre', WESTERN, 'Poeira'],
    ['a studio', STUDIO, 'Pequenos Milagres'],
  ])('a Declarado about %s still counts', async (_, target, title) => {
    const fixture = await withFacts(useFixture())
    const text = 'adoro isso'
    await fixture.ok(
      personState({ person: 'bruno', text, target, reaction: 'love' }),
    )

    const said = film(await bruno(fixture), title).evidence['bruno'] ?? []
    expect(said).toContainEqual(
      expect.objectContaining({
        kind: 'stated',
        text: expect.stringContaining(text) as string,
      }),
    )
    expect(said[0]?.contribution).toBeGreaterThan(0)
  })

  test.each([
    ['a director', HELENA_PRADO, 'As Horas Lentas'],
    ['a genre', WESTERN, 'Poeira'],
    ['a studio', STUDIO, 'Pequenos Milagres'],
  ])('a Veto to %s still takes the film out', async (_, target, title) => {
    const fixture = await withFacts(useFixture())
    expect(titles(await bruno(fixture))).toContain(title)
    await fixture.ok(personVeto({ person: 'bruno', text: 'nunca', target }))

    expect(titles(await bruno(fixture))).not.toContain(title)
  })

  test('"com Helena Prado" and the filters still find the films', async () => {
    const fixture = await withFacts(useFixture())

    expect(
      titles(await bruno(fixture, { withPeople: [HELENA_PRADO] })),
    ).toContain('As Horas Lentas')
    expect(
      titles(
        await bruno(fixture, { filters: { include: { studios: [STUDIO] } } }),
      ),
    ).toEqual(['Pequenos Milagres'])
    expect(
      titles(
        await bruno(fixture, { filters: { include: { awards: [PALME] } } }),
      ),
    ).toEqual(['As Horas Lentas'])
  })
})

/** A Sessão as the engine wrote it on 2026-12-26, before the removal. */
const OLD_SESSION = `---
date: 2026-11-20
owner: bruno
attendees: [bruno]
context:
  request: null
  max_duration: null
  moods: []
  constraints: []
rule: {name: default}
recommendation:
- position: 1
  id: tt9000104
  title: As Horas Lentas
  utility: {bruno: 0.8131}
  awards: [Palma de Ouro]
  reason:
    kind: entity
    name: Helena Prado
    people: [bruno]
warnings: []
chosen: null
chosen_in_recommendation: null
feedback: null
opened_at: '2026-12-27T01:01:37.754Z'
join_code: UNENSG
---
## Recomendação

1. As Horas Lentas (2021, 1h44) · tt9000104
   - Bruno
     - Evidência: dirigido por Helena Prado, como 3 filmes a que deu nota alta: O Farol de Areia (2012), Maré Baixa (2015) e Cidade de Vidro (2018) · Fonte: Wikidata, 2026-11-20 · Força: forte · Tipo: metadado
     - Evidência: deu 10 de 10 a O Farol de Areia (2012), também de Helena Prado · Fonte: Letterboxd do Bruno, 2025-06-01 · Força: forte · Tipo: nota
     - Evidência: deu 9 de 10 a Maré Baixa (2015), também de Helena Prado · Fonte: Letterboxd do Bruno, 2024-02-10 · Força: forte · Tipo: nota
     - Evidência: deu 8 de 10 a Cidade de Vidro (2018), também de Helena Prado · Fonte: Letterboxd do Bruno, 2023-09-15 · Força: moderada · Tipo: nota
   - Filme
     - Evidência: nota 7,4 no IMDb · Fonte: IMDb · Força: forte · Tipo: metadado
`

test('a Sessão saved before opens with the reasons it recorded', async () => {
  const fixture = useFixture()
  fixture.docs.write('sessions/2026-11-20-bruno.md', OLD_SESSION)

  const { films } = await fixture.ok(
    billboardModel({ session: '2026-11-20-bruno' }),
  )

  const said = JSON.stringify(films)
  expect(films.map((f) => f.id)).toEqual([HOURS])
  expect(said).toContain('dirigido por Helena Prado')
  expect(said).toContain('também de Helena Prado')
  expect(films[0]?.awards).toEqual(['Palma de Ouro'])
})
