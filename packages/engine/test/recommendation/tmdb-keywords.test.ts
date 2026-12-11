// TMDB keywords as tags (#1404, map #1401). The fixture's
// `tests/fixture/tmdb_keywords` adds four recent Candidatos with keywords
// to a copy of the catalog: Volta ao Começo, Mesmo Dia de Novo and Outro
// Loop have no genome; Loop com Genoma has one. See the fixture's LEIAME.

import { appendFileSync, cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  expandSeed,
  filmDetails,
  rebuild,
  searchTags,
  type Recommendation,
  type RecommendRequest,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

/** The fixture rebuilt over a catalog copy with the films of
 * `tests/fixture/tmdb_keywords`. */
const withKeywords = async (fixture: Fixture): Promise<Fixture> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const file of ['filmes.csv', 'genoma.csv', 'palavras_chave_tmdb.csv']) {
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/tmdb_keywords', file),
      'utf8',
    )
    const target = join(catalog, file)
    appendFileSync(
      target,
      existsSync(target) ? csv.slice(csv.indexOf('\n') + 1) : csv,
    )
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  return fixture
}

/** The Dono's list of the recent films (2022 on: only the four). */
const recent = (
  fixture: Fixture,
  fields: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 10,
    since: 2022,
    ...fields,
  })

/** The film's lines whose text starts with `start`. */
const linesOf = (out: Recommendation, title: string, start: string) =>
  film(out, title)
    .filmLines.filter((l) => l.text.startsWith(start))
    .map((l) => [l.text, l.strength])

describe('the tag vocabulary', () => {
  test('a keyword joins the tag of the same name in the other sources, and a keyword only the TMDB has is a tag too', async () => {
    const fixture = await withKeywords(useFixture())

    const feelGood = await fixture.ok(searchTags({ query: 'feel good' }))
    const loop = await fixture.ok(searchTags({ query: 'time loop' }))

    expect(feelGood.tags[0]).toEqual({
      name: 'feel-good',
      label: 'alto astral',
      sources: ['genome', 'movielens', 'tmdb'],
    })
    expect(loop.tags).toEqual([
      { name: 'time loop', label: 'loop temporal', sources: ['tmdb'] },
    ])
  })

  test('a hidden keyword is not a tag', async () => {
    const fixture = await withKeywords(useFixture())

    const { tags } = await fixture.ok(searchTags({ query: 'stinger' }))

    expect(tags).toEqual([])
  })

  test('a keyword with no entry in tag_labels.toml is not a tag', async () => {
    const fixture = await withKeywords(useFixture())

    const { tags } = await fixture.ok(searchTags({ query: 'pocket universe' }))

    expect(tags).toEqual([])
  })
})

describe('a keyword backs a film with no genome', () => {
  test('a recent film gains a Clima through a keyword; the film with a genome keeps the genome', async () => {
    const out = await recent(await withKeywords(useFixture()), {
      moods: ['leve'],
    })

    expect(linesOf(out, 'Volta ao Começo', 'Clima leve')).toEqual([
      ['Clima leve: palavra-chave "alto astral" do TMDB', 'weak'],
    ])
    expect(linesOf(out, 'Loop com Genoma', 'Clima leve')).toEqual([])
    expect(titles(out)[0]).toBe('Volta ao Começo')
  })

  test('a tag asked for pulls the films whose keyword it is', async () => {
    const out = await recent(await withKeywords(useFixture()), {
      tags: ['loop temporal'],
    })

    for (const title of ['Volta ao Começo', 'Mesmo Dia de Novo', 'Outro Loop'])
      expect(linesOf(out, title, 'tag:')).toEqual([
        ['tag: loop temporal', 'weak'],
      ])
    expect(linesOf(out, 'Loop com Genoma', 'tag:')).toEqual([])
  })

  test('onlyTags keeps only the films whose keyword it is', async () => {
    const out = await recent(await withKeywords(useFixture()), {
      onlyTags: ['heist'],
    })

    expect([...titles(out)].sort()).toEqual([
      'Mesmo Dia de Novo',
      'Volta ao Começo',
    ])
  })

  test('only a Clima keeps the film whose keyword backs it, not the one with a genome', async () => {
    const out = await recent(await withKeywords(useFixture()), {
      onlyMoods: ['leve'],
    })

    expect(titles(out)).toEqual(['Volta ao Começo'])
  })
})

describe('the keywords in the Parecença', () => {
  test('films with no genome are similar by their keywords, the rarer in common first', async () => {
    const fixture = await withKeywords(useFixture())

    const tiles = await fixture.ok(
      expandSeed({ attendees: ['dono'], filmId: 'tt9140401', shown: [] }),
    )

    // Mesmo Dia de Novo shares "time loop" and "heist", Outro Loop only
    // "time loop"; "aftercreditsstinger" is on all four and weighs 0. Loop
    // com Genoma keeps the genome, with which it has nothing in common.
    expect(tiles.map((t) => t.id)).toEqual(['tt9140402', 'tt9140403'])
  })

  test('a Parecido with a recent film brings the films with its keywords', async () => {
    const out = await recent(await withKeywords(useFixture()), {
      similar: ['tt9140401'],
    })

    expect(titles(out)).toEqual(['Mesmo Dia de Novo', 'Outro Loop'])
  })

  test('the Parecido names the keywords in common by their label, never an unlabelled or hidden one', async () => {
    const out = await recent(await withKeywords(useFixture()), {
      similar: ['tt9140401'],
    })

    // "pocket universe" has no entry and "great" is hidden: both weigh in
    // the Parecença, and neither shows.
    expect(
      film(out, 'Mesmo Dia de Novo')
        .filmLines.filter((l) => l.text.startsWith('parecido com'))
        .map((l) => l.text),
    ).toEqual(['parecido com Volta ao Começo: assalto, loop temporal'])
  })
})

describe('the keywords in the Ficha técnica', () => {
  test('a film with no genome and no MovieLens tags shows its labelled keywords, the rarest first; a film with a genome, its genome', async () => {
    const fixture = await withKeywords(useFixture())

    const details = await fixture.ok(
      filmDetails({ films: ['tt9140401', 'tt9140404'] }),
    )

    // "aftercreditsstinger" is hidden; "feel good" has the label of
    // "feel-good", joined by the name.
    expect(details.map((d) => d.tags)).toEqual([
      [
        { tag: 'repeating day', label: 'dia que se repete' },
        { tag: 'feel good', label: 'alto astral' },
        { tag: 'heist', label: 'assalto' },
        { tag: 'time loop', label: 'loop temporal' },
      ],
      [{ tag: 'writers', label: 'escritores' }],
    ])
  })
})
