import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vite-plus/test'
import {
  personState,
  rebuild,
  recommend,
  type Recommendation,
  type RecommendedFilm,
  type RecommendRequest,
  type Vars,
} from '../../src/index.ts'
import { ROOT, type Fixture } from '../fixture.ts'
import { titledCatalog } from '../titled-catalog.ts'

/** The Pessoa says she loves Helena Prado, so her films lead the list: the director alone gives no Evidence (#3823). */
export const loveHelena = (fixture: Fixture, person = 'bruno') =>
  fixture.ok(
    personState({
      person,
      text: 'adoro Helena Prado',
      target: 'Q9000001',
      reaction: 'love',
    }),
  )

/** Rebuilds the fixture with these films linked to one entity by `predicate`, as the catalog files write it. */
export const linkedFilms = (
  fixture: Fixture,
  predicate: 'elenco' | 'serie',
  [entity, label]: readonly [string, string],
  films: ReadonlyArray<string>,
) => {
  const read = (name: string) =>
    readFileSync(join(ROOT, 'tests/fixture/catalogo', name), 'utf8')
  const edges = films.map(
    (id) => `${id},${predicate},${entity},Wikidata,2026-11-20\n`,
  )
  return titledCatalog(fixture, {
    files: {
      'arestas.csv': read('arestas.csv') + edges.join(''),
      'entidades.csv': `${read('entidades.csv')}${entity},${label}\n`,
      // A series edge counts only for an entity Wikidata calls a film series.
      ...(predicate === 'serie' && {
        'series_de_filmes.csv': `${read('series_de_filmes.csv')}${entity},Q24856,Q24856\n`,
      }),
    },
  })
}

/** The engine's recommendation, as JSON (what an edge prints). */
export const engineRecommendation = async (
  fixture: Fixture,
  request: RecommendRequest,
  vars: Vars = {},
): Promise<Recommendation> =>
  JSON.parse(
    JSON.stringify(await fixture.ok(recommend(request), vars)),
  ) as Recommendation

export const expectRanking = async (
  size: number,
  first: string,
  fixture: Fixture,
  request: RecommendRequest,
  vars: Vars = {},
): Promise<Recommendation> => {
  const out = await engineRecommendation(fixture, request, vars)
  expect(out.films).toHaveLength(size)
  expect(out.films[0]?.id).toBe(first)
  expect(new Set(out.films.map((film) => film.id)).size).toBe(size)
  for (const film of out.films) {
    expect(film.coverage.attendees).toBe(out.attendees.length)
    expect(film.coverage.withFact + film.coverage.withoutFact.length).toBe(
      out.attendees.length,
    )
  }
  return out
}

/** A copy of `config/weights.toml` with `from` replaced by `to`, and each
 * pair of `more` too: the engine's `FILMES_PESOS`. */
export const weightsWith = (
  fixture: Fixture,
  from: string,
  to: string,
  more: ReadonlyArray<readonly [string, string]> = [],
): Vars => {
  let text = readFileSync(join(ROOT, 'config/weights.toml'), 'utf8')
  for (const [a, b] of [[from, to] as const, ...more]) {
    if (!text.includes(a)) throw new Error(`weights.toml has no ${a}`)
    text = text.replace(a, b)
  }
  const file = join(fixture.root, 'weights-test.toml')
  writeFileSync(file, text)
  return { FILMES_PESOS: file }
}

/** `config/weights.toml` with `[taste_neighbors]`'s `k` and `min_shared`
 * changed, and `[rating_percentile] min_ratings` when given. */
export const tasteWeights = (
  fixture: Fixture,
  k: number,
  minShared: number,
  minRatings?: number,
): Vars => {
  let text = readFileSync(join(ROOT, 'config/weights.toml'), 'utf8')
  text = text.replace(
    'k = 50\nmin_shared = 10',
    `k = ${k}\nmin_shared = ${minShared}`,
  )
  if (minRatings !== undefined)
    text = text.replace('min_ratings = 20', `min_ratings = ${minRatings}`)
  const file = join(fixture.root, 'weights-test.toml')
  writeFileSync(file, text)
  return { FILMES_PESOS: file }
}

export const titles = (out: Recommendation): string[] =>
  out.films.map((film) => film.title)

export const film = (out: Recommendation, title: string): RecommendedFilm => {
  const found = out.films.filter((f) => f.title === title)
  expect(found).toHaveLength(1)
  return found[0] as RecommendedFilm
}

/** One Presente's Evidence on a film, as (text, strength, kind,
 * contribution). */
export const evidenceOf = (
  out: Recommendation,
  title: string,
  person: string,
): Array<[string, string, string, number]> =>
  (film(out, title).evidence[person] ?? []).map((e) => [
    e.text,
    e.strength,
    e.kind,
    e.contribution,
  ])

/** The warnings without TMDB's, which every request without a key gets. */
export const withoutPosterWarning = (
  warnings: ReadonlyArray<string>,
): string[] => warnings.filter((w) => !w.startsWith('TMDB '))

/** Rebuilds the fixture over a catalog copy with the six films of
 * `tests/fixture/model_tags` (`model-tags.test.ts`). */
export const addModelTags = async (fixture: Fixture): Promise<void> => {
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
