// Parecença [similarity] between a reference film and the others in the
// Catálogo (`recomendacao/parecenca.py`, #67).
//
// Each source gives the pair (reference, film) a number from 0 to 1:
//
// - genome: the reference's most distinctive Tag Genome tags (relevance
//   above the tag's mean) and how much of each excess the film has too. A
//   film with no genome reads its Tags do modelo (#390) instead: one at
//   `[model_tags] min_confidence` counts as relevance `as_relevance`, and
//   gives no theme, so no line names it;
// - movielens_tags: cosine of the TF-IDF vectors of tags.csv (log of 1 +
//   users, times the tag's rarity);
// - neighbors: the lift of the reference's neighbour, its share over its
//   base rate of 4+ (#534), over the strongest one's; a neighbour with no
//   base rate reads the item-item cosine, both / sqrt(reference's base ×
//   neighbour's base), over the strongest such one's; a MovieLens film
//   outside its neighbours counts 0;
// - tmdb_keywords (#1404): only between two films with no genome, the
//   cosine of their TMDB keyword vectors, each keyword weighted by its
//   rarity over the films with keywords (IDF: ln(films / films with it));
// - tmdb_recommendations: reciprocal rank in the TMDB list, only when
//   neither film appears in the MovieLens neighbourhood;
// - plot_embedding: cosine of the dequantized plot embeddings of the same
//   model, weighted more when either film has no Tag Genome;
// - genre: Jaccard of the IMDb genres;
// - people: 1 if it shares the director; else how many of the first 3
//   actors it shares, over 3.
//
// A source with no data on one side stays out of the pair, and the
// similarity is the mean of the present ones with the `[similar.weight]`
// weights (the missing one's weight spreads over the others). Only a film
// with genome, tags, keywords, neighbours or a TMDB recommendation above
// 0, the same director, or a plot cosine above the configured minimum
// comes in: genre and actors in common, alone, do not make a film similar.
//
// The tag means, the tag rarities and each film's vector norm are ready
// from the rebuild (`banco/etapas/70_parecenca.py`).
//
// The order of everything summed is Python's: a pair's sources keep their
// insertion order (it feeds `pySum`), and every query has a total `ORDER BY`.

import { Effect } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import { pyLog1pInt } from '../compat/log1p.ts'
import { pySum } from '../compat/number.ts'
import type { Weights } from '../runtime/Weights.ts'
import { num, numOrNull, text, textOrNull } from '../sqlite/row.ts'
import type { Connection, Row, SqliteError } from '../sqlite/Sqlite.ts'
import { noGenomeSql, noNeighbourRowSql } from './data-guards.ts'
import { plotEmbeddingCosines } from './plot-embedding-similarity.ts'

/** The similarity sources, by their `[similar.weight]` key. */
export type SimilaritySource =
  | 'genome'
  | 'movielens_tags'
  | 'neighbors'
  | 'tmdb_keywords'
  | 'tmdb_recommendations'
  | 'plot_embedding'
  | 'plot_embedding_without_genome'
  | 'genre'
  | 'people'

/** Where a theme, a neighbour or the director edge came from. */
export interface Cited {
  readonly source: string
  readonly date: string | null
}

export interface Theme extends Cited {
  readonly weight: number
}

export interface Neighbor extends Cited {
  readonly base: number
  readonly both: number
}

/** One pair (reference, film) (Python's `Par`). */
export interface Pair {
  /** Source → similarity from 0 to 1, in the order Python inserted them. */
  readonly sources: Map<SimilaritySource, number>
  /** Tag in common → its weight and citation, for the explanation. */
  readonly themes: Map<string, Theme>
  /** TMDB keyword in common → its weight and citation (#1404): shown only
   * by its label (`mainThemes`). */
  readonly keywords: Map<string, Theme>
  /** The reference's neighbour row, if the film is one. */
  neighbor: Neighbor | null
  /** The reference's TMDB recommendation row, if the film is one. */
  tmdbRecommendation: ({ readonly position: number } & Cited) | null
  /** The director edge, if it shares the director. */
  director: Cited | null
}

const newPair = (): Pair => ({
  sources: new Map(),
  themes: new Map(),
  keywords: new Map(),
  neighbor: null,
  tmdbRecommendation: null,
  director: null,
})

const weightOf = (
  weights: Weights['similar']['weight'],
  source: SimilaritySource,
): number => {
  const weight = weights[source]
  if (weight === undefined) throw new TypeError(`KeyError: '${source}'`)
  return weight
}

/** The weighted mean of the pair's sources (`Par.valor`). */
export const pairValue = (
  pair: Pair,
  weights: Weights['similar']['weight'],
): number => {
  const present = [...pair.sources]
  const total = pySum(present.map(([source]) => weightOf(weights, source)))
  return total
    ? pySum(present.map(([source, v]) => weightOf(weights, source) * v)) / total
    : 0
}

/** The heaviest tags in common: (tag, citation), at most `count`
 * (`Par.temas_principais`). A TMDB keyword counts by its label, and one
 * `keywordLabel` gives none for never shows (#1404). */
export const mainThemes = (
  pair: Pair,
  keywordLabel: (keyword: string) => string | undefined,
  count = 3,
): ReadonlyArray<readonly [string, Cited]> => {
  const themes = new Map(pair.themes)
  for (const [keyword, theme] of pair.keywords) {
    const label = keywordLabel(keyword)
    if (label !== undefined) setTheme(themes, label, theme.weight, theme)
  }
  return [...themes]
    .sort((a, b) => compareTuple([-a[1].weight, a[0]], [-b[1].weight, b[0]]))
    .slice(0, count)
}

/** Ids as a JSON list, for `IN (SELECT value FROM json_each(?))`
 * (`lista_json`; membership only, so the order is free). */
const jsonList = (ids: Iterable<string>): string =>
  JSON.stringify([...ids].sort())

type Pairs = Map<string, Pair>

const RECOMMENDATION_DATA: ReadonlyArray<SimilaritySource> = [
  'genome',
  'movielens_tags',
  'neighbors',
  'tmdb_keywords',
  'tmdb_recommendations',
]

/** Shared themes or neighbours, or the same director
 * (`_tem_algo_em_comum`). */
const hasSomethingInCommon = (pair: Pair): boolean =>
  RECOMMENDATION_DATA.some((source) => (pair.sources.get(source) ?? 0) > 0) ||
  pair.director !== null

interface WithDataParams {
  /** The films still without the source, as a JSON list. */
  readonly missing: string
  readonly reference: string
  readonly model: Weights['model_tags']
}

const onlyMissing = ({ missing }: WithDataParams) => [missing]

/** The films of a list that have data in a source (`_COM_DADO`), each
 * query with its own parameters. */
const WITH_DATA: ReadonlyArray<{
  readonly source: SimilaritySource
  readonly sql: string
  readonly params: (of: WithDataParams) => ReadonlyArray<string | number>
}> = [
  {
    source: 'genome',
    sql: `SELECT DISTINCT filme_id FROM genoma WHERE filme_id IN (SELECT value FROM json_each(?1))
     UNION SELECT filme_id FROM tags_do_modelo WHERE confianca >= ?2 AND filme_id IN (SELECT value FROM json_each(?1))`,
    params: ({ missing, model }) => [missing, model.min_confidence],
  },
  {
    source: 'movielens_tags',
    sql: 'SELECT DISTINCT filme_id FROM tags_movielens WHERE filme_id IN (SELECT value FROM json_each(?))',
    params: onlyMissing,
  },
  {
    source: 'neighbors',
    sql: 'SELECT DISTINCT filme_id FROM vizinhos WHERE filme_id IN (SELECT value FROM json_each(?))',
    params: onlyMissing,
  },
  {
    source: 'tmdb_keywords',
    sql: `SELECT DISTINCT filme_id FROM palavras_chave_tmdb k WHERE filme_id IN (SELECT value FROM json_each(?))
       AND ${noGenomeSql('k.filme_id')}`,
    params: onlyMissing,
  },
  {
    source: 'tmdb_recommendations',
    sql: `SELECT DISTINCT r.recomendado_id AS filme_id
       FROM recomendacoes_tmdb r
      WHERE r.filme_id = ?1
        AND ${noNeighbourRowSql('r.filme_id', 'r.recomendado_id')}
        AND r.recomendado_id IN (SELECT value FROM json_each(?2))`,
    params: ({ missing, reference }) => [reference, missing],
  },
  {
    source: 'people',
    sql: `SELECT filme_id FROM arestas WHERE predicado = 'diretor'
       AND filme_id IN (SELECT value FROM json_each(?1))
     UNION SELECT filme_id FROM elenco_principal_imdb WHERE filme_id IN (SELECT value FROM json_each(?1))`,
    params: onlyMissing,
  },
]

/** Limits a query to some films: `AND <column> IN (...)` and its
 * parameter, or nothing when every film counts. */
interface Among {
  readonly ids: ReadonlySet<string> | undefined
  readonly sql: (column: string) => string
  readonly params: ReadonlyArray<string>
  readonly has: (filmId: string) => boolean
}

const amongOf = (films: Iterable<string> | undefined): Among => {
  if (films === undefined)
    return { ids: undefined, sql: () => '', params: [], has: () => true }
  const set = new Set(films)
  return {
    ids: set,
    sql: (column) => ` AND ${column} IN (SELECT value FROM json_each(?))`,
    params: [jsonList(set)],
    has: (filmId) => set.has(filmId),
  }
}

/** How `measure` reads. */
export interface MeasureOptions {
  /** Only for an order of the pairs by value (the Grade de sementes,
   * #1557): skips the genome rows at or under the tag's mean, which add
   * exactly 0. A pair can then list its sources in another order, so its
   * value can differ in the last bit; the Parecido keeps Python's order. */
  readonly forOrder?: boolean
}

/** The pairs with something in common, then the plot cosine of each film;
 * one close enough comes back with what it had (#1414). */
const withPlots = (
  db: Connection,
  reference: string,
  config: Weights['similar'],
  ids: Parameters<typeof plotEmbeddingCosines>[2],
  measured: Pairs,
) =>
  Effect.gen(function* () {
    const pairs: Pairs = new Map(
      [...measured].filter(([, pair]) => hasSomethingInCommon(pair)),
    )
    for (const { id, cosine, bothHaveGenome } of yield* plotEmbeddingCosines(
      db,
      reference,
      ids,
    )) {
      let pair = pairs.get(id)
      if (!pair && cosine > config.plot_embedding_min_cosine) {
        pair = measured.get(id) ?? newPair()
        pairs.set(id, pair)
      }
      pair?.sources.set(
        bothHaveGenome ? 'plot_embedding' : 'plot_embedding_without_genome',
        cosine,
      )
    }
    return pairs
  })

/** A source the reference has: the film with data in it and nothing in
 * common gets 0. */
const zeroWithoutCommon = (
  db: Connection,
  reference: string,
  model: Weights['model_tags'],
  present: ReadonlyMap<SimilaritySource, boolean>,
  pairs: Pairs,
) =>
  Effect.gen(function* () {
    for (const { source, sql, params } of WITH_DATA) {
      if (!present.get(source)) continue
      const missing = jsonList(
        [...pairs]
          .filter(([, pair]) => !pair.sources.has(source))
          .map(([filmId]) => filmId),
      )
      for (const row of yield* db.all(
        sql,
        ...params({ missing, reference, model }),
      ))
        pairs.get(text(row, 'filme_id'))?.sources.set(source, 0)
    }
  })

/** The similarity of every film that has something in common with the
 * reference (`medir`), or only of the films `among` when given: each
 * film's pair is the same either way, and the limited one reads far fewer
 * rows. */
export const measure = (
  db: Connection,
  reference: string,
  config: Weights['similar'],
  model: Weights['model_tags'],
  among?: Iterable<string>,
  options: MeasureOptions = {},
): Effect.Effect<Pairs, SqliteError> =>
  Effect.gen(function* () {
    const limit = amongOf(among)
    const measured: Pairs = new Map()
    const pairOf = (filmId: string): Pair => {
      const found = measured.get(filmId)
      if (found) return found
      const created = newPair()
      measured.set(filmId, created)
      return created
    }
    // A source the reference has: the film with data in it and nothing in
    // common gets 0.
    const present = new Map<SimilaritySource, boolean>([
      [
        'genome',
        yield* genome(db, reference, config, model, limit, pairOf, options),
      ],
      ['movielens_tags', yield* tags(db, reference, config, limit, pairOf)],
      ['neighbors', yield* neighbors(db, reference, limit, pairOf)],
      ['tmdb_keywords', yield* keywords(db, reference, limit, pairOf)],
      [
        'tmdb_recommendations',
        yield* tmdbRecommendations(db, reference, limit, pairOf),
      ],
      ['people', yield* people(db, reference, limit, pairOf)],
    ])
    measured.delete(reference)
    // A film with nothing in common leaves; one whose plot is close enough
    // comes back with what it had (the cast it shares, #1414).
    const pairs = yield* withPlots(db, reference, config, limit.ids, measured)
    yield* zeroWithoutCommon(db, reference, model, present, pairs)
    yield* genres(db, reference, pairs)
    return pairs
  })

function setTheme(
  themes: Map<string, Theme>,
  tag: string,
  weight: number,
  cited: Cited,
): void {
  if (weight > 0 && weight > (themes.get(tag)?.weight ?? 0))
    themes.set(tag, { weight, source: cited.source, date: cited.date })
}

const cited = (row: Row): Cited => ({
  source: text(row, 'fonte'),
  date: textOrNull(row, 'data'),
})

/** The value ready for each tag in a source (`_por_tag`,
 * `tags_no_catalogo`). */
const byTag = (
  db: Connection,
  source: 'genoma' | 'tags_movielens',
  tagList: Iterable<string>,
): Effect.Effect<Map<string, number>, SqliteError> =>
  db
    .all(
      'SELECT tag, valor FROM tags_no_catalogo WHERE fonte = ? AND tag IN (SELECT value FROM json_each(?))',
      source,
      jsonList(tagList),
    )
    .pipe(
      Effect.map(
        (rows) =>
          new Map(rows.map((row) => [text(row, 'tag'), num(row, 'valor')])),
      ),
    )

const valueOf = (values: ReadonlyMap<string, number>, tag: string): number => {
  const value = values.get(tag)
  if (value === undefined) throw new TypeError(`KeyError: '${tag}'`)
  return value
}

/** A film's genome rows, or its Tags do modelo as genome rows (#390): the
 * model's from `min_confidence`, at `as_relevance`, with `modelo` 1. A film
 * has one or the other, never both. */
const GENOME_ROWS = `
    SELECT filme_id, tag, relevancia, fonte, data, 0 AS modelo FROM genoma
    UNION ALL
    SELECT filme_id, tag, ?1 AS relevancia, NULL AS fonte, NULL AS data, 1 AS modelo
      FROM tags_do_modelo WHERE confianca >= ?2`

/** `GENOME_ROWS` above each tag's mean, the only rows whose `common` is
 * above 0 (the mean `byTag` reads), for an order by value (#1557). The
 * `+` on the films keeps SQLite on the tag index: with every Candidato in
 * `among`, a lookup per film and tag read ten times the rows. */
const GENOME_ROWS_ABOVE_MEAN = `
    SELECT g.filme_id, g.tag, g.relevancia, g.fonte, g.data, 0 AS modelo FROM genoma g
      JOIN tags_no_catalogo c ON c.fonte = 'genoma' AND c.tag = g.tag AND g.relevancia > c.valor
    UNION ALL
    SELECT m.filme_id, m.tag, ?1 AS relevancia, NULL AS fonte, NULL AS data, 1 AS modelo
      FROM tags_do_modelo m JOIN tags_no_catalogo c ON c.fonte = 'genoma' AND c.tag = m.tag AND ?1 > c.valor
     WHERE m.confianca >= ?2`

const genome = (
  db: Connection,
  reference: string,
  config: Weights['similar'],
  model: Weights['model_tags'],
  limit: Among,
  pairOf: (filmId: string) => Pair,
  options: MeasureOptions,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const own = yield* db.all(
      `SELECT tag, relevancia FROM (${GENOME_ROWS}) WHERE filme_id = ?3 ORDER BY relevancia DESC, tag LIMIT ?4`,
      model.as_relevance,
      model.min_confidence,
      reference,
      config.genome_tags_considered,
    )
    if (own.length === 0) return false
    const mean = yield* byTag(
      db,
      'genoma',
      own.map((row) => text(row, 'tag')),
    )
    // A model tag the genome lacks has no mean, and stays out.
    const ofReference = own.filter((row) => mean.has(text(row, 'tag')))
    const excess = new Map(
      ofReference.map((row) => {
        const tag = text(row, 'tag')
        return [tag, num(row, 'relevancia') - valueOf(mean, tag)] as const
      }),
    )
    const distinct = new Map(
      [...excess]
        .filter(([, e]) => e > 0)
        .sort((a, b) => compareTuple([-a[1], a[0]], [-b[1], b[0]]))
        .slice(0, config.genome_tags),
    )
    const total = pySum(distinct.values())
    if (!total) return false
    for (const row of yield* db.all(
      `SELECT filme_id, tag, relevancia, fonte, data, modelo FROM (${options.forOrder ? GENOME_ROWS_ABOVE_MEAN : GENOME_ROWS}) WHERE tag IN (SELECT value FROM json_each(?3))${limit.sql(options.forOrder ? '+filme_id' : 'filme_id')} ORDER BY filme_id, tag`,
      model.as_relevance,
      model.min_confidence,
      jsonList(distinct.keys()),
      ...limit.params,
    )) {
      const tag = text(row, 'tag')
      const common = Math.min(
        valueOf(distinct, tag),
        Math.max(num(row, 'relevancia') - valueOf(mean, tag), 0),
      )
      const pair = pairOf(text(row, 'filme_id'))
      pair.sources.set(
        'genome',
        (pair.sources.get('genome') ?? 0) + common / total,
      )
      if (num(row, 'modelo') === 0)
        setTheme(pair.themes, tag, common / total, cited(row))
    }
    return true
  })

/** The reference's MovieLens tags as a TF-IDF vector, with each tag's
 * rarity and the vector's norm; null with no tags or a zero norm. */
const tagVector = (
  db: Connection,
  reference: string,
): Effect.Effect<
  {
    readonly vector: ReadonlyMap<string, number>
    readonly rarity: ReadonlyMap<string, number>
    readonly norm: number
  } | null,
  SqliteError
> =>
  Effect.gen(function* () {
    const ofReference = new Map(
      (yield* db.all(
        'SELECT tag, usuarios FROM tags_movielens WHERE filme_id = ? ORDER BY tag',
        reference,
      )).map((row) => [text(row, 'tag'), num(row, 'usuarios')]),
    )
    if (ofReference.size === 0) return null
    // TF-IDF: log(1 + users) times the tag's rarity. "overrated" and "love"
    // are on thousands of films and say little; "writers" says more.
    const rarity = yield* byTag(db, 'tags_movielens', ofReference.keys())
    const vector = new Map(
      [...ofReference].map(
        ([tag, users]) =>
          [tag, pyLog1pInt(users) * valueOf(rarity, tag)] as const,
      ),
    )
    const norm = Math.sqrt(pySum([...vector.values()].map((w) => w * w)))
    if (!norm) return null
    return { vector, rarity, norm }
  })

const tags = (
  db: Connection,
  reference: string,
  config: Weights['similar'],
  limit: Among,
  pairOf: (filmId: string) => Pair,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const tf = yield* tagVector(db, reference)
    if (tf === null) return false
    const { vector, rarity, norm } = tf
    // Only the reference's heaviest tags look for films; the product uses
    // them all.
    const search = new Set(
      [...vector.keys()]
        .sort((a, b) =>
          compareTuple([-valueOf(vector, a), a], [-valueOf(vector, b), b]),
        )
        .slice(0, config.movielens_tags),
    )
    // The `+` keeps SQLite from looking up every (film, tag) pair of a
    // vector of hundreds of tags: it reads each film's own tags instead
    // (#1557), the same rows in the same order.
    const products = new Map<string, number>()
    const common = new Map<string, Array<readonly [Row, number]>>()
    for (const row of yield* db.all(
      `SELECT t.filme_id, t.tag, t.usuarios, t.fonte, t.data, n.norma FROM tags_movielens t
       JOIN normas_tags_movielens n ON n.filme_id = t.filme_id
       WHERE +t.tag IN (SELECT value FROM json_each(?1)) AND t.filme_id IN
       (SELECT filme_id FROM tags_movielens WHERE tag IN (SELECT value FROM json_each(?2)))${limit.sql('t.filme_id')}
       ORDER BY t.filme_id, t.tag`,
      jsonList(vector.keys()),
      jsonList(search),
      ...limit.params,
    )) {
      const filmNorm = num(row, 'norma')
      if (!filmNorm) continue
      const filmId = text(row, 'filme_id')
      const tag = text(row, 'tag')
      const w =
        (pyLog1pInt(num(row, 'usuarios')) * valueOf(rarity, tag)) /
        (norm * filmNorm)
      products.set(
        filmId,
        (products.get(filmId) ?? 0) + valueOf(vector, tag) * w,
      )
      if (search.has(tag))
        common.set(filmId, [...(common.get(filmId) ?? []), [row, w]])
    }
    for (const [filmId, product] of products) {
      const pair = pairOf(filmId)
      pair.sources.set('movielens_tags', product)
      for (const [row, w] of common.get(filmId) ?? []) {
        const tag = text(row, 'tag')
        setTheme(pair.themes, tag, valueOf(vector, tag) * w, cited(row))
      }
    }
    return true
  })

/** The TMDB keywords (#1404): between two films with no genome, the
 * cosine of their keyword vectors, each keyword weighted by its rarity
 * (`palavras_tmdb_no_catalogo`), a keyword or a film's norm ready from the
 * rebuild. A film with a genome reads the genome, as before, and stays out
 * of this source on either side. */
const keywords = (
  db: Connection,
  reference: string,
  limit: Among,
  pairOf: (filmId: string) => Pair,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const ofReference = yield* db.all(
      `SELECT k.palavra, r.raridade, n.norma FROM palavras_chave_tmdb k
         JOIN palavras_tmdb_no_catalogo r ON r.palavra = k.palavra
         JOIN normas_palavras_tmdb n ON n.filme_id = k.filme_id
        WHERE k.filme_id = ?1 AND ${noGenomeSql('?1')}
        ORDER BY k.palavra`,
      reference,
    )
    const norm = ofReference.length > 0 ? num(ofReference[0]!, 'norma') : 0
    if (!norm) return false
    const rarity = new Map(
      ofReference
        .filter((row) => num(row, 'raridade') > 0)
        .map((row) => [text(row, 'palavra'), num(row, 'raridade')] as const),
    )
    for (const row of yield* db.all(
      `SELECT k.filme_id, k.palavra, k.fonte, k.data, n.norma FROM palavras_chave_tmdb k
         JOIN normas_palavras_tmdb n ON n.filme_id = k.filme_id
        WHERE k.palavra IN (SELECT value FROM json_each(?))${limit.sql('k.filme_id')}
          AND ${noGenomeSql('k.filme_id')}
        ORDER BY k.filme_id, k.palavra`,
      jsonList(rarity.keys()),
      ...limit.params,
    )) {
      const filmNorm = num(row, 'norma')
      if (!filmNorm) continue
      const keyword = text(row, 'palavra')
      const w = valueOf(rarity, keyword) ** 2 / (norm * filmNorm)
      const pair = pairOf(text(row, 'filme_id'))
      pair.sources.set(
        'tmdb_keywords',
        (pair.sources.get('tmdb_keywords') ?? 0) + w,
      )
      setTheme(pair.keywords, keyword, w, cited(row))
    }
    return true
  })

/** "Of 412 who gave X 4+, 61% gave Y 4+" favours the film everyone loves.
 * With Y's base rate of 4+ (`altas_movielens`, #519), the pair reads the
 * lift: the share over that rate (#534). Without it, the similarity divides
 * both sides: both / sqrt(X's base × Y's base), with Y's base from the row
 * where it is the seed (without one, X's). Each measure is over its own
 * strongest neighbour. */
const neighbors = (
  db: Connection,
  reference: string,
  limit: Among,
  pairOf: (filmId: string) => Pair,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const ofReference = yield* db.all(
      `SELECT v.vizinho_id, v.base, v.ambos, v.fonte, v.data, a.avaliacoes, a.altas
         FROM vizinhos v LEFT JOIN altas_movielens a ON a.filme_id = v.vizinho_id
        WHERE v.filme_id = ? ORDER BY v.vizinho_id`,
      reference,
    )
    if (ofReference.length === 0) return false
    const bases = new Map(
      (yield* db.all(
        'SELECT filme_id, max(base) AS base FROM vizinhos WHERE filme_id IN (SELECT value FROM json_each(?)) GROUP BY filme_id',
        jsonList(ofReference.map((row) => text(row, 'vizinho_id'))),
      )).map((row) => [text(row, 'filme_id'), num(row, 'base')]),
    )
    const lift = new Map<string, number>()
    const cosine = new Map<string, number>()
    for (const row of ofReference) {
      const id = text(row, 'vizinho_id')
      const base = num(row, 'base')
      const both = num(row, 'ambos')
      const rated = numOrNull(row, 'avaliacoes')
      const high = numOrNull(row, 'altas')
      if (rated && high) lift.set(id, both / base / (high / rated))
      else cosine.set(id, both / Math.sqrt(base * (bases.get(id) ?? base)))
    }
    const relative = new Map(
      [lift, cosine].flatMap((measure) => {
        const highest = Math.max(0, ...measure.values())
        return highest
          ? [...measure].map(([id, v]) => [id, v / highest] as const)
          : []
      }),
    )
    if (relative.size === 0) return false
    for (const row of ofReference) {
      const id = text(row, 'vizinho_id')
      if (!limit.has(id) || !relative.has(id)) continue
      const pair = pairOf(id)
      pair.sources.set('neighbors', valueOf(relative, id))
      pair.neighbor = {
        base: num(row, 'base'),
        both: num(row, 'ambos'),
        ...cited(row),
      }
    }
    return true
  })

/** TMDB recommendations are a rank-only fallback for pairs where neither
 * film appears in the MovieLens neighbourhood table. */
const tmdbRecommendations = (
  db: Connection,
  reference: string,
  limit: Among,
  pairOf: (filmId: string) => Pair,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT r.recomendado_id, r.posicao, r.fonte, r.data
         FROM recomendacoes_tmdb r
        WHERE r.filme_id = ?1
          AND ${noNeighbourRowSql('r.filme_id', 'r.recomendado_id')}${limit.sql('r.recomendado_id')}
        ORDER BY r.posicao, r.recomendado_id`,
      reference,
      ...limit.params,
    )
    for (const row of rows) {
      const id = text(row, 'recomendado_id')
      const pair = pairOf(id)
      pair.sources.set('tmdb_recommendations', 1 / num(row, 'posicao'))
      pair.tmdbRecommendation = {
        position: num(row, 'posicao'),
        ...cited(row),
      }
    }
    return rows.length > 0
  })

const people = (
  db: Connection,
  reference: string,
  limit: Among,
  pairOf: (filmId: string) => Pair,
): Effect.Effect<boolean, SqliteError> =>
  Effect.gen(function* () {
    const directors = (yield* db.all(
      "SELECT entidade_id FROM arestas WHERE filme_id = ? AND predicado = 'diretor' ORDER BY entidade_id",
      reference,
    )).map((row) => text(row, 'entidade_id'))
    const actors = (yield* db.all(
      'SELECT ator_imdb FROM elenco_principal_imdb WHERE filme_id = ? ORDER BY ator_imdb',
      reference,
    )).map((row) => text(row, 'ator_imdb'))
    if (directors.length > 0)
      for (const row of yield* db.all(
        `SELECT filme_id, fonte, data FROM arestas WHERE predicado = 'diretor' AND entidade_id IN (SELECT value FROM json_each(?))${limit.sql('filme_id')} ORDER BY filme_id, data DESC`,
        jsonList(new Set(directors)),
        ...limit.params,
      )) {
        const pair = pairOf(text(row, 'filme_id'))
        pair.sources.set('people', 1)
        pair.director ??= cited(row)
      }
    if (actors.length > 0)
      for (const row of yield* db.all(
        `SELECT filme_id, count(*) AS comuns FROM elenco_principal_imdb WHERE ator_imdb IN (SELECT value FROM json_each(?))${limit.sql('filme_id')} GROUP BY filme_id ORDER BY filme_id`,
        jsonList(new Set(actors)),
        ...limit.params,
      )) {
        const pair = pairOf(text(row, 'filme_id'))
        pair.sources.set(
          'people',
          Math.max(
            pair.sources.get('people') ?? 0,
            Math.min(num(row, 'comuns') / 3, 1),
          ),
        )
      }
    return directors.length > 0 || actors.length > 0
  })

const genres = (
  db: Connection,
  reference: string,
  pairs: Pairs,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const ofReference = new Set(
      (yield* db.all(
        'SELECT genero FROM generos_imdb WHERE filme_id = ? ORDER BY genero',
        reference,
      )).map((row) => text(row, 'genero')),
    )
    if (ofReference.size === 0 || pairs.size === 0) return
    const byFilm = new Map<string, Set<string>>()
    for (const row of yield* db.all(
      'SELECT filme_id, genero FROM generos_imdb WHERE filme_id IN (SELECT value FROM json_each(?)) ORDER BY filme_id, genero',
      jsonList(pairs.keys()),
    )) {
      const filmId = text(row, 'filme_id')
      byFilm.set(
        filmId,
        new Set([...(byFilm.get(filmId) ?? []), text(row, 'genero')]),
      )
    }
    for (const [filmId, ofFilm] of byFilm) {
      const both = [...ofReference].filter((g) => ofFilm.has(g)).length
      const either = new Set([...ofReference, ...ofFilm]).size
      pairs.get(filmId)?.sources.set('genre', both / either)
    }
  })

/** The Parecença from `reference` to each film of `among`, from 0 to 1; a
 * film with nothing in common gets 0. */
export const similarityTo = (
  db: Connection,
  reference: string,
  among: ReadonlyArray<string>,
  config: Weights['similar'],
  model: Weights['model_tags'],
): Effect.Effect<ReadonlyMap<string, number>, SqliteError> =>
  Effect.map(
    measure(db, reference, config, model, among),
    (pairs) =>
      new Map(
        among.map((id) => {
          const pair = pairs.get(id)
          return [id, pair ? pairValue(pair, config.weight) : 0] as const
        }),
      ),
  )
