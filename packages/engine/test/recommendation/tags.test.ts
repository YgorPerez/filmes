// A request by any tag or subgenre (#587): `tags` pulls the film one of
// them backs, as a Clima tag does, and `onlyTags` keeps only those films.
// In the fixture, Dia de Feira has "enemies to lovers" from 3 MovieLens users;
// Outro Dia Qualquer, tied with it on taste, ranks above it without the tag
// (more votes). See the fixture's LEIAME.

import { describe, expect, test } from 'vite-plus/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  billboardModel,
  recommendSession,
  popularTags,
  searchTags,
  sessionRedoRequest,
  type Recommendation,
  type RecommendRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

const ask = (
  fixture: Fixture,
  fields: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 50,
    ...fields,
  })

describe('a tag asked for', () => {
  test('pulls the film with that own tag above one without it', async () => {
    const fixture = useFixture()
    const without = titles(await ask(fixture))
    const out = await ask(fixture, { tags: ['Enemies to Lovers'] })
    const pulled = titles(out)

    expect(without.indexOf('Outro Dia Qualquer')).toBeLessThan(
      without.indexOf('Dia de Feira'),
    )
    expect(pulled.indexOf('Dia de Feira')).toBeLessThan(
      pulled.indexOf('Outro Dia Qualquer'),
    )
    expect([...pulled].sort()).toEqual([...without].sort())
    // The line says the tag by its label in config/tag_labels.toml.
    expect(
      film(out, 'Dia de Feira').filmLines.map((l) => [l.text, l.contribution]),
    ).toContainEqual(['tag: de inimigos a amantes', 0.18])
  })
})

describe('a tag that is an IMDb genre', () => {
  test('backs a film by its IMDb genre when no own tag or Wikidata genre does', async () => {
    const out = await ask(useFixture(), { tags: ['Romance'] })

    const lines = out.films.flatMap((f) =>
      f.filmLines
        .filter((l) => l.text === 'tag: romance')
        .map((l) => [f.title, l.source]),
    )
    expect(lines).toEqual([
      ['Maré Baixa', 'IMDb'],
      ['Carta de Amor', 'Wikidata'],
      ['Baile de Formatura', 'IMDb'],
    ])
  })

  test('onlyTags keeps the films of either tag, by IMDb or Wikidata genre', async () => {
    const out = await ask(useFixture(), { onlyTags: ['Romance', 'Terror'] })

    expect(titles(out)).toEqual([
      'Maré Baixa',
      'Explosão Final',
      'Porão Escuro',
      'A Casa do Fim',
      'Carta de Amor',
      'Baile de Formatura',
    ])
  })
})

describe('only the films of a tag', () => {
  test('onlyTags removes every film the tag does not back', async () => {
    const out = await ask(useFixture(), { onlyTags: ['enemies to lovers'] })

    expect(titles(out)).toEqual(['Dia de Feira'])
    expect(out.constraints['only_tag']).toMatchObject({
      tags: ['enemies to lovers'],
    })
  })

  test('a tag outside the vocabulary is a warning and removes nothing', async () => {
    const fixture = useFixture()
    const out = await ask(fixture, { onlyTags: ['no such tag here'] })

    expect(titles(out)).toEqual(titles(await ask(fixture)))
    expect(out.warnings).toContain(
      "a tag 'no such tag here' não está no vocabulário e ficou de fora.",
    )
  })
})

describe('the tag search', () => {
  test('finds a tag by its English name, once over all sources', async () => {
    const { tags } = await useFixture().ok(searchTags({ query: 'FEEL good' }))

    expect(tags).toEqual([
      {
        name: 'feel-good',
        label: 'alto astral',
        sources: ['genome', 'movielens'],
      },
      { name: 'feel good movie', label: 'alto astral', sources: ['genome'] },
    ])
  })

  test('finds a tag by letters in the middle of a word, after the starts', async () => {
    const { tags } = await useFixture().ok(searchTags({ query: 'omanc' }))

    expect(tags.map((t) => t.name)).toEqual(['Romance'])
  })

  test('refuses a query too short and a limit out of range', async () => {
    const fixture = useFixture()
    const short = await fixture.run(searchTags({ query: 'a' }))
    const limit = await fixture.run(searchTags({ query: 'feel', limit: 0 }))

    for (const out of [short, limit])
      expect(out).toMatchObject({
        exitCode: 2,
        output: { error: { code: 'invalid_usage' } },
      })
  })

  test('finds "enemies to lovers" by its pt-BR label', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["enemies to lovers"]\nlabel = "de inimigos a amantes"\n\n[funny]\nhidden = true\n',
    )

    const found = await fixture.ok(searchTags({ query: 'inimigos' }))
    expect(found.tags).toEqual([
      {
        name: 'enemies to lovers',
        label: 'de inimigos a amantes',
        sources: ['movielens'],
      },
    ])
    expect((await fixture.ok(searchTags({ query: 'funny' }))).tags).toEqual([])
    const out = await ask(fixture, { onlyTags: ['de inimigos a amantes'] })
    expect(titles(out)).toEqual(['Dia de Feira'])
  })

  test('finds a tag by the start of its pt-BR label alone (#933)', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '[writers]\nlabel = "escritores"\n',
    )

    const found = await fixture.ok(searchTags({ query: 'escri' }))
    expect(found.tags).toEqual([
      expect.objectContaining({ name: 'writers', label: 'escritores' }),
    ])
  })

  test('the same tag by its name and its label is asked once', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["enemies to lovers"]\nlabel = "de inimigos a amantes"\n\n[writers]\nhidden = false\n',
    )

    const out = await ask(fixture, {
      tags: ['enemies to lovers', 'de inimigos a amantes'],
    })
    expect(
      film(out, 'Dia de Feira').filmLines.filter((l) =>
        l.text.startsWith('tag:'),
      ),
    ).toEqual([expect.objectContaining({ text: 'tag: de inimigos a amantes' })])
    expect((await fixture.ok(searchTags({ query: 'writers' }))).tags).toEqual([
      expect.objectContaining({ name: 'writers', label: null }),
    ])
  })
})

describe('a tag in the Session', () => {
  test('the Falta says which tag ran out, and a redo asks for it again', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        count: 3,
        onlyTags: ['enemies to lovers'],
      }),
    )

    expect(opened.films.map((f) => f.title)).toEqual(['Dia de Feira'])
    expect(opened.shortfall).toEqual({
      asked: 3,
      found: 1,
      similar: [],
      relaxed: [],
      tags: ['enemies to lovers'],
    })
    const request = await fixture.ok(sessionRedoRequest(opened.session.id))
    expect(request.onlyTags).toEqual(['enemies to lovers'])
    const board = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )
    expect(board.shortfall).toBe(
      'Acabaram os filmes com a tag enemies to lovers: veio 1 dos 3 filmes pedidos.',
    )
  })
})

describe('several tags in the Session', () => {
  test("the Cartaz's top names every tag asked for and every tag kept", async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        count: 3,
        tags: ['Romance', 'enemies to lovers'],
        onlyTags: ['Romance', 'Comedy'],
      }),
    )
    const board = await fixture.ok(
      billboardModel({ session: opened.session.id }),
    )

    expect(board.request.parts).toEqual(
      expect.arrayContaining([
        'tags Romance, enemies to lovers',
        'só as tags Romance ou Comedy',
      ]),
    )
  })
})

describe('the popular tags', () => {
  test('are the own tags of the most Candidatos, most first, ties by name', async () => {
    const { tags } = await useFixture().ok(popularTags({ limit: 3 }))

    expect(tags).toEqual([
      { name: 'writers', label: 'escritores', films: 3 },
      { name: 'road trip', label: 'viagem de carro', films: 2 },
      { name: 'teen', label: 'adolescentes', films: 2 },
    ])
  })

  test('leave out the genres and the Climas, which the chips offer (#1097)', async () => {
    const names = (await useFixture().ok(popularTags({ limit: 50 }))).tags.map(
      (tag) => tag.name,
    )

    // family is an IMDb genre; feel-good is a tag of leve, suspense of tenso
    expect(names).not.toContain('family')
    expect(names).not.toContain('feel-good')
    expect(names).not.toContain('suspense')
  })

  test('leave out a tag that names a list or an award, and the ones under it', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'popular_tags.toml'),
      'lists = ["writers", "road"]\n',
    )

    const names = (await fixture.ok(popularTags({ limit: 50 }))).tags.map(
      (tag) => tag.name,
    )
    expect(names).not.toContain('writers')
    expect(names).not.toContain('road trip')
    expect(names).toContain('teen')
  })

  test('leave out a tag whose label names an award (#1239)', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["road trip"]\nlabel = "vencedor do Oscar"\n',
    )

    const names = (await fixture.ok(popularTags({ limit: 50 }))).tags.map(
      (tag) => tag.name,
    )
    expect(names).not.toContain('road trip')
    expect(names).toContain('teen')
  })

  test('leave out a hidden tag and carry the pt-BR label', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '[writers]\nhidden = true\n\n[boring]\nlabel = "chato"\n',
    )

    const { tags } = await fixture.ok(popularTags())
    expect(tags.slice(0, 2)).toEqual([
      { name: 'boring', label: 'chato', films: 2 },
      { name: 'road trip', label: null, films: 2 },
    ])
    expect(tags.map((tag) => tag.name)).not.toContain('writers')
  })

  test('refuse a limit out of range', async () => {
    const out = await useFixture().run(popularTags({ limit: 0 }))
    expect(out.exitCode).toBe(2)
  })
})
