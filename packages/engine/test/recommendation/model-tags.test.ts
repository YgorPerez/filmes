// The Tags do modelo (#390): the tone of a film without a genome, read by
// Claude Code subagents. They pull the Clima and count in the Parecido like
// the genome from `[model_tags] min_confidence` (0.5, as a genome 0.6), and
// remove a film (Veto by group, `no_mood`) only from `min_removal` (0.7).
// Never a Fato nor a line.
//
// The six films of `tests/fixture/model_tags` are the only ones from 2026:
// Riso Solto (Comedy; funny 0.8, comedy 0.7, silly 0.75, goofy 0.65), Meio
// Riso (Comedy; funny 0.45, silly 0.6, suspense 0.45), Noite Escura
// (Thriller; dark 0.75, grim 0.6, tense 0.55, suspense 0.7), Sem Tags
// (Drama; none), Riso Frouxo (Comedy; funny 0.7, comedy 0.6) and Noite Fria
// (Thriller; suspense 0.65, funny 0.45). More votes from the first to the
// last.

import { appendFileSync, cpSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  personVeto,
  rebuild,
  type Recommendation,
  type RecommendRequest,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture } from '../fixture.ts'
import { engineRecommendation, titles } from './support.ts'

/** Rebuilds the fixture over a catalog copy with the six films. */
const addModelTags = async (fixture: Fixture): Promise<void> => {
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  for (const file of ['filmes.csv', 'generos_imdb.csv', 'tags_do_modelo.csv']) {
    const csv = readFileSync(
      join(ROOT, 'tests/fixture/model_tags', file),
      'utf8',
    )
    appendFileSync(
      join(catalog, file),
      file === 'tags_do_modelo.csv' ? csv : csv.slice(csv.indexOf('\n') + 1),
    )
  }
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
}

const ask = (
  fixture: Fixture,
  request: Partial<RecommendRequest> = {},
): Promise<Recommendation> =>
  engineRecommendation(fixture, {
    attendees: ['teo'],
    since: 2026,
    count: 10,
    ...request,
  })

const allLines = (out: Recommendation) =>
  out.films.flatMap((film) => film.filmLines.map((line) => line.text))

test('a model tag from 0.5 pulls the Clima without a line or a Fato', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)

  const plain = await ask(fixture)
  const funny = await ask(fixture, { moods: ['pra rir'] })

  expect(titles(plain)).toEqual([
    'Noite Fria',
    'Riso Frouxo',
    'Sem Tags',
    'Noite Escura',
    'Meio Riso',
    'Riso Solto',
  ])
  // funny 0.7, silly 0.6 and funny 0.8 pull, by votes; Noite Fria's funny
  // 0.45 does not.
  expect(titles(funny)).toEqual([
    'Riso Frouxo',
    'Meio Riso',
    'Riso Solto',
    'Noite Fria',
    'Sem Tags',
    'Noite Escura',
  ])
  expect(allLines(funny).filter((text) => text.includes('Clima'))).toEqual([])
  expect(funny.films.every((film) => film.onlyGuesses)).toBe(true)
})

test('a Veto to a tag group removes by a model tag only from 0.7', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)
  await fixture.ok(
    personVeto({
      person: 'teo',
      text: 'não quer comédia boba',
      target: 'silly_comedy',
      group: true,
    }),
  )

  const out = await ask(fixture)

  // silly 0.75 removes Riso Solto; Meio Riso's silly 0.6 does not.
  expect(titles(out)).toEqual([
    'Noite Fria',
    'Riso Frouxo',
    'Sem Tags',
    'Noite Escura',
    'Meio Riso',
  ])
  // Before the year: Turma do Recreio and Piada Pronta too (vetoes.test.ts).
  expect(out.vetoes).toMatchObject([
    { person: 'teo', target: 'silly_comedy', filmsRemoved: 3 },
  ])
})

test('"Nada de um Clima" removes by a model tag only from 0.7', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)

  const noDark = await ask(fixture, { noMoods: ['sombrio'] })
  const noTense = await ask(fixture, { noMoods: ['tenso'] })

  // dark 0.75 removes Noite Escura; its tense 0.55 and suspense 0.7 count
  // for "nada tenso" only through suspense, and Noite Fria's 0.65 stays.
  expect(titles(noDark)).not.toContain('Noite Escura')
  expect(titles(noTense)).toEqual([
    'Noite Fria',
    'Riso Frouxo',
    'Sem Tags',
    'Meio Riso',
    'Riso Solto',
  ])
})

test('a model tag from 0.5 counts in the Parecido like the genome, with no theme', async () => {
  const fixture = useFixture()
  await addModelTags(fixture)

  // Dia de Feira has suspense 0.8 in the genome.
  const fromGenome = await ask(fixture, { similar: ['tt9001101'] })
  const fromModel = await ask(fixture, { similar: ['tt9043103'] })

  // suspense 0.7 and 0.65 count as a genome 0.6; Meio Riso's 0.45 does not.
  expect(titles(fromGenome)).toEqual(['Noite Fria', 'Noite Escura'])
  expect(titles(fromModel)).toEqual(['Noite Fria'])
  expect(
    allLines(fromGenome).filter((text) => text.startsWith('parecido')),
  ).toEqual(['parecido com Dia de Feira', 'parecido com Dia de Feira'])
  expect(allLines(fromModel)).toContain('parecido com Noite Escura')
})

test('a show reads its model tags like a film without a genome (#511)', async () => {
  const fixture = useFixture()
  const catalog = join(fixture.root, 'catalog')
  cpSync(join(ROOT, 'tests/fixture/catalogo'), catalog, { recursive: true })
  // The tone the shows' batch gives Estação Norte: heartwarming 0.8, of the
  // leve Clima.
  appendFileSync(
    join(catalog, 'tags_do_modelo.csv'),
    'filme_id,tag,confianca\ntt9050703,heartwarming,0.8\n',
  )
  await fixture.ok(rebuild, { FILMES_CATALOGO: catalog })
  const shows = (moods: ReadonlyArray<string>) =>
    engineRecommendation(fixture, {
      attendees: ['teo'],
      count: 10,
      kind: 'show',
      moods: [...moods],
    })

  const plain = await shows([])
  const light = await shows(['leve'])

  expect(titles(plain).at(-1)).toBe('Estação Norte')
  expect(titles(light)[0]).toBe('Estação Norte')
  expect(allLines(light).filter((text) => text.includes('Clima'))).toEqual([])
})
