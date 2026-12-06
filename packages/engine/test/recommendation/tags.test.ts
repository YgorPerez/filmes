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
    expect(
      film(out, 'Dia de Feira').filmLines.map((l) => [l.text, l.contribution]),
    ).toContainEqual(['tag: enemies to lovers', 0.18])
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

describe('the popular tags', () => {
  test('are the own tags of the most Candidatos, most first, ties by name', async () => {
    const { tags } = await useFixture().ok(popularTags({ limit: 4 }))

    expect(tags).toEqual([
      { name: 'feel-good', label: 'alto astral', films: 4 },
      { name: 'family', label: 'família', films: 3 },
      { name: 'suspense', label: 'suspense', films: 3 },
      { name: 'writers', label: 'escritores', films: 3 },
    ])
  })

  test('leave out a hidden tag and carry the pt-BR label', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '[feel-good]\nhidden = true\n\n[family]\nlabel = "família"\n',
    )

    const { tags } = await fixture.ok(popularTags())
    expect(tags.slice(0, 2)).toEqual([
      { name: 'family', label: 'família', films: 3 },
      { name: 'suspense', label: null, films: 3 },
    ])
    expect(tags).toHaveLength(8)
  })

  test('refuse a limit out of range', async () => {
    const out = await useFixture().run(popularTags({ limit: 0 }))
    expect(out.exitCode).toBe(2)
  })
})
