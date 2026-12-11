// Parecido [similar]: only the films most similar to one or more references
// pass (`restricoes/parecido.py`, #67).
//
// The similarity of each pair comes from `similarity.ts`; with several
// references it is the mean over them (a reference the film has nothing in
// common with counts 0). Among the films that pass the other Restrições,
// the IMDb minimum and the Vetos, only the `[similar] candidates` most
// similar pass. A reference never comes in. The Regra orders the matches, with the
// Parecença's bonus.
//
// Each film that passes carries, per reference it has something in common
// with, the line "parecido com X: tags em comum; vizinho do MovieLens; mesmo
// diretor", cited from what comes first (the Wikidata edge when it is only
// the director). The line is no Fato: it adds to nobody's utility, and a
// film with only it is still "só palpites". The line of the closest
// reference adds `[similar] order_weight` × that Parecença to the Regra's
// score, as the Clima's does (#534), so the similarity orders too.
//
// A film passes only if it shares an IMDb genre with some reference it has
// something in common with (#534); a film or reference with no IMDb genre
// is not held back by that. If fewer pass than asked, the
// list comes out shorter, with a warning; the Session's Recomendação relaxes
// it instead (#358): the films that are not similar fill the places after
// the similar ones. Nothing is written to any Pessoa.
//
// In a Session (#68), the references are stored in the version's
// `context.constraints`, and a refazer without `similar` keeps them
// (`inherit`); other references replace them, and `noSimilar` drops the
// filter. New references on an open Session replace the whole list
// (`replacesList`): `--manter` is ignored, and whoever leaves leaves
// through it.

import { Effect } from 'effect'
import { factId } from '../../compat/fact-id.ts'
import { compareTuple } from '../../compat/compare.ts'
import { pyStrip } from '../../compat/text.ts'
import { makeEvidence, type Evidence } from '../../evidence/Evidence.ts'
import { similarStrength } from '../../evidence/ruler.ts'
import { listText, neighborhoodText } from '../../evidence/wording.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { text, textOrNull } from '../../sqlite/row.ts'
import type { Weights } from '../../runtime/Weights.ts'
import type { Connection, Row } from '../../sqlite/Sqlite.ts'
import type { Candidate } from '../candidates.ts'
import {
  pass,
  type Constraint,
  type ConstraintModule,
  type Pass,
  type StoredConstraint,
} from '../constraints.ts'
import { mainThemes, measure, pairValue, type Pair } from '../similarity.ts'
import { keywordLabels } from '../../catalog/tag-labels.ts'
import { displayTitleSql } from '../../catalog/title.ts'

export interface SimilarRequest {
  /** `--parecido`: IMDb ids; an item may hold several separated by
   * commas. */
  readonly similar?: ReadonlyArray<string>
  /** `--sem-parecido`: on a refazer, drops the filter the Session had. */
  readonly noSimilar?: boolean
  /** The Session being redone (`--sessao`); `noSimilar` holds only with
   * it. */
  readonly session?: string | null
}

const storedFilms = (stored: StoredConstraint | undefined): string[] => {
  const films = stored?.['films']
  return Array.isArray(films) ? films.map(String) : []
}

/** The text and citation of the line for one reference (`_linhas`). */
const line = (
  reference: Row,
  referenceId: string,
  filmId: string,
  pair: Pair,
  base: number,
  keywordLabel: (keyword: string) => string | undefined,
): Evidence => {
  const themes = mainThemes(pair, keywordLabel)
  const parts: string[] = []
  if (themes.length > 0) parts.push(themes.map(([tag]) => tag).join(', '))
  if (pair.neighbor) {
    const { base, both } = pair.neighbor
    parts.push(neighborhoodText(base, both))
  }
  if (pair.tmdbRecommendation) parts.push('recomendado pelo TMDB')
  if (pair.director) parts.push('mesmo diretor')
  const cited = themes[0]?.[1] ??
    pair.neighbor ??
    pair.tmdbRecommendation ??
    pair.director ?? {
      source: 'IMDb',
      date: textOrNull(reference, 'data_imdb'),
    }
  const title = text(reference, 'exibido')
  return makeEvidence({
    person: null,
    filmId,
    text: `parecido com ${title}${parts.length > 0 ? `: ${parts.join('; ')}` : ''}`,
    source: cited.source,
    date: cited.date,
    strength: similarStrength(),
    kind: 'review',
    factId: factId('parecido', referenceId, filmId),
    base,
    countsAsFact: false,
  })
}

/** Each reference's row, in the order asked; fails on one outside the
 * Catálogo. */
const readReferences = (db: Connection, films: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const references = new Map<string, Row>()
    for (const id of films) {
      const row = yield* db.get(
        `SELECT *, ${displayTitleSql('filmes')} AS exibido FROM filmes WHERE id = ?`,
        id,
      )
      if (row === undefined)
        return yield* engineError(
          'invalid_usage',
          `--parecido ${id}: filme fora do Catálogo`,
        )
      references.set(id, row)
    }
    return references
  })

/** Whether the pair shares an IMDb genre (#534); a pair where one side
 * has no IMDb genre has no `genre` source and is not held back. */
const sharesGenre = (pair: Pair): boolean =>
  (pair.sources.get('genre') ?? 1) > 0

/** The pairs and the order by mean similarity among the remaining Candidates. */
const orderBySimilarity = (
  db: Connection,
  references: ReadonlyMap<string, Row>,
  config: Weights['similar'],
  model: Weights['model_tags'],
  alive: ReadonlyMap<string, Candidate>,
) =>
  Effect.gen(function* () {
    const pairs = new Map<string, Map<string, Pair>>()
    for (const id of references.keys())
      pairs.set(id, yield* measure(db, id, config, model, alive.keys()))
    const sharing = new Set(
      [...pairs.values()].flatMap((ofReference) =>
        [...ofReference]
          .filter(([, pair]) => sharesGenre(pair))
          .map(([id]) => id),
      ),
    )
    const values = new Map<string, number>()
    for (const ofReference of pairs.values())
      for (const [filmId, pair] of ofReference)
        if (!references.has(filmId) && sharing.has(filmId))
          values.set(
            filmId,
            (values.get(filmId) ?? 0) +
              pairValue(pair, config.weight) / references.size,
          )
    const key = (id: string) => [
      -(values.get(id) ?? 0),
      -(alive.get(id)?.votes ?? 0),
      id,
    ]
    const ordered = [...values.keys()].sort((a, b) =>
      compareTuple(key(a), key(b)),
    )
    return { pairs, ordered }
  })

/** A film's lines, one per reference it is close to; the closest
 * reference's line carries the order bonus (#534): its contribution is
 * `order_weight` × that Parecença. */
const verdictOf = (
  filmId: string,
  references: ReadonlyMap<string, Row>,
  pairs: ReadonlyMap<string, ReadonlyMap<string, Pair>>,
  weights: Weights,
  keywordLabel: (keyword: string) => string | undefined,
): Pass => {
  const ofFilm = [...references].flatMap(([referenceId, reference]) => {
    const pair = pairs.get(referenceId)?.get(filmId)
    return pair ? [{ referenceId, reference, pair }] : []
  })
  const value = ({ pair }: { pair: Pair }) =>
    pairValue(pair, weights.similar.weight)
  const closest = ofFilm.reduce((a, b) => (value(b) > value(a) ? b : a))
  const bonus = (similar: Pair) =>
    similar === closest.pair
      ? (weights.similar.order_weight * value(closest)) /
        weights.strength.multiplier[similarStrength()]
      : 0
  return pass(
    ofFilm.map(({ referenceId, reference, pair }) =>
      line(reference, referenceId, filmId, pair, bonus(pair), keywordLabel),
    ),
  )
}

const similar = (films: ReadonlyArray<string>): Constraint => {
  // The titles are known once `evaluate` has read the references, as in
  // Python, where `avaliar` fills `self.titulos`.
  let titles: string[] = []
  return {
    name: 'similar',
    toJson: () => ({ films: [...films], titles: [...titles] }),
    stored: () => ({ name: 'similar', films: [...films], titles: [...titles] }),
    result: () => ({}),
    candidateLimit: (weights) => weights.similar.candidates,
    relaxes: (film) => !films.includes(film.id),
    relaxedText: () => 'que não são parecidos',
    replacesList: (stored) => {
      const before = new Set(storedFilms(stored))
      return films.length !== before.size || films.some((id) => !before.has(id))
    },
    evaluate: (context, alive) =>
      Effect.gen(function* () {
        const { db } = context
        const references = yield* readReferences(db, films)
        titles = [...references.values()].map((row) => text(row, 'exibido'))
        const { pairs, ordered } = yield* orderBySimilarity(
          db,
          references,
          context.weights.similar,
          context.weights.model_tags,
          alive,
        )
        const { weights } = context
        const keywordLabel = yield* keywordLabels
        const verdicts = new Map<string, Pass>()
        for (const filmId of ordered)
          verdicts.set(
            filmId,
            verdictOf(filmId, references, pairs, weights, keywordLabel),
          )
        return verdicts
      }),
    listWarning: (found, count) => {
      if (found >= count) return null
      if (found === 1)
        return `só 1 parecido com ${listText(titles)} passou nas Restrições`
      return `só ${found} parecidos com ${listText(titles)} passaram nas Restrições`
    },
  }
}

/** The Parecido's warning of a short list: the Session's Falta says it. */
export const isShortSimilarWarning = (warning: string): boolean =>
  /^só \d+ parecidos? com .+ passa(?:ram|ou) nas Restrições$/.test(warning)

export const similarModule: ConstraintModule<SimilarRequest> = {
  name: 'similar',
  read: (request) =>
    Effect.gen(function* () {
      if (request.noSimilar) {
        if (!request.session)
          return yield* engineError(
            'invalid_usage',
            '--sem-parecido só vale com --sessao: tira o parecido que a Sessão trazia',
          )
        if (request.similar?.length)
          return yield* engineError(
            'invalid_usage',
            '--parecido e --sem-parecido juntos: escolha um',
          )
        return undefined
      }
      const ids = (request.similar ?? [])
        .flatMap((item) => item.split(','))
        .map(pyStrip)
        .filter((id) => id !== '')
      return ids.length > 0 ? similar([...new Set(ids)]) : undefined
    }),
  label: (stored) => {
    const titles = stored['titles']
    const names =
      Array.isArray(titles) && titles.length > 0
        ? titles.map(String)
        : storedFilms(stored)
    return `parecidos com ${listText(names)}`
  },
  inherit: (request, stored) => {
    if (!stored || request.similar?.length || request.noSimilar) return request
    const films = storedFilms(stored)
    return films.length > 0
      ? { ...request, similar: films }
      : { ...request, similar: undefined }
  },
}
