import { hasGenomeSql, noGenomeSql } from '../catalog/tag-films.ts'
import { displayTitleSql } from '../catalog/title.ts'
import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { Array as Arr, Effect } from 'effect'
import { ratingDecay } from '../evidence/wording.ts'
import {
  MIN_TASTE_RATERS,
  ratingAtPercentile,
  ratingPercentile,
  type RatingScale,
} from '../evidence/ruler.ts'
import { readRatingScale } from '../people/facts.ts'
import type { Weights } from '../runtime/EngineError.ts'
import { giveTurn } from '../runtime/RankingTurns.ts'
import {
  calibrate,
  fitCalibration,
  type Comparison,
  type PredictionCalibration,
  mean,
} from './prediction-calibration.ts'
import type { Connection, Row, SqliteError } from '../sqlite/Sqlite.ts'
import { num, text, numOrNull, textOrNull } from '../sqlite/row.ts'
import {
  candidatesJson,
  scaleOf,
  type Round,
  noNeighbourRowSql,
} from './preferences.ts'
import { compareTuple, pySum } from '../compat/text.ts'

// Vizinhos de gosto [taste neighbours] and the Nota prevista [predicted rating] (#174), Criticker's Probable Score
// Indicator on public data.
//
// A Pessoa's neighbours are the `[taste_neighbors] k` users of the MovieLens sample (`notas_gosto_movielens`) closest to
// her: the distance is the mean, over the films both rated, of the difference between the percentile of her Nota on her
// scale and the percentile of the user's on his (`percentis_gosto_movielens`), each film weighted by the Decaimento of her
// Nota (`decay.ts`), so her taste of today chooses them. Only users who rated at least `min_shared` of her films count. Ties
// go to whoever shares more films, then to the lower user id. Each neighbour's freshness is the mean Decaimento (`decay.ts`)
// of her Notas he shares: the Evidence of the neighbours fades with it, as a Nota seed fades on the other paths.
//
// On a Candidate, the neighbours who rated it give its prediction: the mean of their percentiles, read back as a Nota on her
// scale (`ratingAtPercentile`) and doubled to the 1 to 10 of the Cartaz. One rater is enough (#1793): the confidence of a
// prediction from fewer than `MIN_TASTE_RATERS` is low (`prediction-confidence.ts`), and only from `MIN_TASTE_RATERS` on do
// they give Evidence or a bet. Her scale is the ruler's, so the same percentile is a higher Nota for someone who rates high.
//
// The prediction is then calibrated to her (#210, `prediction-calibration.ts`): on each film she rated, the neighbours
// chosen without that film predict it (from `MIN_TASTE_RATERS` of them on, so one or two raters do not bend her line), and a
// line from their percentile to hers corrects every prediction. The Evidence keeps the neighbours' own percentile; the Nota
// prevista and its deviation are the calibrated ones, and `raw` keeps the one before.
//
// It reads `notas_vigentes`, so in `evaluate` it sees only the Notas before the cut, in the neighbours and in the
// calibration, and `notas_gosto_movielens`, which `evaluate` shadows without its own sampled users.

interface TasteNeighbor {
  readonly user: number
  /** Mean difference of percentiles over the films shared, weighted by the Decaimento of her Notas, 0 to 1. */
  readonly distance: number
  /** Films both rated. */
  readonly shared: number
  /** The mean Decaimento of her Notas on those films, from the floor to 1. */
  readonly freshness: number
}

/** What the neighbours who rated a Candidate say about it. */
interface TastePrediction {
  /** Their mean percentile, each on his own scale, 0 to 1. */
  readonly percentile: number
  /** How many neighbours rated it. */
  readonly raters: number
  /** Their mean MovieLens rating, 0,5 to 5, for the Evidence's line. */
  readonly meanRating: number
  /** The standard deviation of their percentiles. */
  readonly spread: number
  /** The mean number of films each shares with the Pessoa. */
  readonly overlap: number
  /** The mean freshness of the raters: how much the Evidence keeps of its weight as her Notas age. */
  readonly freshness: number
  /** The Nota prevista: `percentile` calibrated to her and read on her scale, 1 to 10. */
  readonly value: number
  /** `percentile` read on her scale without the calibration, 1 to 10. */
  readonly raw: number
  /** The standard deviation of each neighbour's calibrated percentile
   * read on her scale, 1 to 10: how uncertain `value` is. */
  readonly deviation: number
  /** How far the Calibração misses her own Notas, 1 to 10 (#1723): the same for every film of hers. */
  readonly residual: number
}

/** Every Nota that counts of hers, with its film's title (null with none in
 * the Catálogo): the taste neighbours and the neighbourhood's seeds are of the
 * same Notas, which one Recomendação then reads once (#4543). */
export const ownRatings = (db: Connection, person: string) =>
  db.all(
    `SELECT n.filme_id, n.nota, n.data AS nota_data, n.sessao, n.par_a_par, n.tipo AS nota_tipo,
            ${displayTitleSql('f')} AS titulo, f.ano
       FROM notas_vigentes n LEFT JOIN filmes f ON f.id = n.filme_id
      WHERE n.pessoa = ? ORDER BY n.filme_id`,
    person,
  )

/** The percentiles of every sample user who rated one of these films. */
const SHARED = `
SELECT g.usuario, g.filme_id, p.percentil
FROM notas_gosto_movielens g
JOIN percentis_gosto_movielens p ON p.usuario = g.usuario AND p.nota = g.nota
WHERE g.filme_id IN (SELECT value FROM json_each(?1))
`

/** What the neighbours gave the Candidates. The `+` keeps SQLite on each
 * neighbour's own ratings, with the Candidates as a membership test. */
const RATED = `
SELECT g.usuario, g.filme_id, g.nota, p.percentil
FROM notas_gosto_movielens g
JOIN percentis_gosto_movielens p ON p.usuario = g.usuario AND p.nota = g.nota
WHERE g.usuario IN (SELECT value FROM json_each(?1))
  AND +g.filme_id IN (SELECT value FROM json_each(?2))
ORDER BY g.filme_id, g.usuario
`

/** One of her Notas: its percentile on her scale and its Decaimento. */
interface OwnRating {
  readonly rating: number
  readonly percentile: number
  readonly decay: number
}

/** The sample users who rated one of her films, and the percentile each gave
 * it, by position. In numeric arrays: a Pessoa with a thousand Notas has
 * nearly a million of these, all kept until the calibration (#2632). */
interface FilmRaters {
  readonly users: Float64Array
  readonly percentiles: Float64Array
}

/** One user's sums over her films he rated. */
interface UserSums {
  /** Σ |her percentile − his| × her Nota's Decaimento. */
  total: number
  shared: number
  /** Σ her Notas' Decaimento. */
  decay: number
  /** Marks users who move in this leave-one-out round, including those
   * who no longer qualify. Avoids a new set of all raters per film. */
  movedFor?: FilmRaters
}

/** Who is closer: by distance, then by more films shared, then by the lower user id. */
const closer = (
  a: Pick<TasteNeighbor, 'user' | 'distance' | 'shared'>,
  b: Pick<TasteNeighbor, 'user' | 'distance' | 'shared'>,
): number => a.distance - b.distance || b.shared - a.shared || a.user - b.user

interface RatedComparison extends Comparison {
  readonly rating: number
}

/** Her taste neighbours, and the comparisons the calibration is fitted on. */
interface Neighbourhood {
  readonly neighbors: ReadonlyArray<TasteNeighbor>
  readonly comparisons: ReadonlyArray<RatedComparison>
}

/** Every user who shares `minShared` of her films or more, the closest first, from his sums. */
const ranked = (
  sums: ReadonlyMap<number, UserSums>,
  minShared: number,
): ReadonlyArray<TasteNeighbor> =>
  [...sums]
    .filter(([, { shared }]) => shared >= minShared)
    .map(([user, { total, shared, decay }]) => ({
      user,
      distance: total / decay,
      shared,
      freshness: decay / shared,
    }))
    .sort(closer)

/** Where each of a film's `raters` stands without that film, the closest
 * first; one left with fewer than `minShared` films is out. */
const ratersWithout = (
  mine: OwnRating,
  raters: FilmRaters,
  sums: ReadonlyMap<number, UserSums>,
  minShared: number,
  k: number,
) => {
  const without: Array<
    Pick<TasteNeighbor, 'user' | 'distance' | 'shared'> & {
      readonly percentile: number
    }
  > = []
  const next = { user: 0, shared: 0, distance: 0 }
  for (let at = 0; at < raters.users.length; at++) {
    const user = raters.users[at]!
    const sum = sums.get(user)!
    sum.movedFor = raters
    const shared = sum.shared - 1
    if (shared < Math.max(1, minShared)) continue
    const percentile = raters.percentiles[at]!
    const difference = Math.abs(mine.percentile - percentile)
    next.user = user
    next.shared = shared
    next.distance =
      (sum.total - difference * mine.decay) / (sum.decay - mine.decay)
    // Only the first k can survive the merge with the users who stayed.
    // Keep that prefix sorted instead of allocating every rater and sorting
    // thousands of them for each popular film.
    if (without.length === k && closer(next, without[k - 1]!) >= 0) continue
    let atRank = without.length
    while (atRank > 0 && closer(next, without[atRank - 1]!) < 0) atRank--
    without.splice(atRank, 0, { ...next, percentile })
    if (without.length > k) without.pop()
  }
  return without
}

/** What the neighbours chosen without one of her films would have predicted for it: the mean percentile of its `raters`
 * among the closest `k`, or `null` with fewer than `MIN_TASTE_RATERS`. Only its raters move when it leaves: the others keep
 * their place in `everyone`. */
const leftOut = (
  mine: OwnRating,
  raters: FilmRaters,
  everyone: ReadonlyArray<TasteNeighbor>,
  sums: ReadonlyMap<number, UserSums>,
  k: number,
  minShared: number,
): number | null => {
  const without = ratersWithout(mine, raters, sums, minShared, k)
  const chosen: number[] = []
  let i = 0
  let j = 0
  for (let taken = 0; taken < k; taken += 1) {
    while (
      i < everyone.length &&
      sums.get(everyone[i]!.user)!.movedFor === raters
    )
      i += 1
    const stayed = everyone[i]
    const rater = without[j]
    if (
      rater !== undefined &&
      (stayed === undefined || closer(rater, stayed) < 0)
    ) {
      chosen.push(rater.percentile)
      j += 1
    } else if (stayed !== undefined) i += 1
    else break
  }
  return chosen.length < MIN_TASTE_RATERS ? null : mean(chosen)
}

/** How many of her films are read, or left out of the calibration, before the
 * event loop gets a turn (#2632). A film most of the sample rated has
 * thousands of ratings. */
const FILMS_PER_TURN = 20

/** The sample's ratings of the films she rated (`own`): by user, the decayed
 * distance to her on the films both rated; by film, who rated it.
 *
 * Read in slices, in the order of `own`, which is the order one read of all
 * of them would sum in. SQL's `sum()` cannot stand in for it: it rounds
 * another way, and the calibration needs each rating anyway.
 *
 * The slices are not one snapshot, and need not be: only a rebuild writes the
 * sample, always to a new file, and a connection goes on reading the file it
 * opened. */
const sharedRatings = Effect.fnUntraced(function* (
  db: Connection,
  own: ReadonlyMap<string, OwnRating>,
) {
  const sums = new Map<number, UserSums>()
  const byFilm = new Map<string, FilmRaters>()
  for (const films of Arr.chunksOf(own.keys(), FILMS_PER_TURN)) {
    yield* giveTurn
    const rows = yield* db.allAlone(SHARED, JSON.stringify(films))
    for (const [film, ratings] of Map.groupBy(rows, (row) =>
      text(row, 'filme_id'),
    )) {
      const mine = own.get(film)!
      const raters = {
        users: Float64Array.from(ratings, (row) => num(row, 'usuario')),
        percentiles: Float64Array.from(ratings, (row) => num(row, 'percentil')),
      }
      byFilm.set(film, raters)
      for (const [at, user] of raters.users.entries()) {
        const difference = Math.abs(mine.percentile - raters.percentiles[at]!)
        const sum = sums.get(user) ?? { total: 0, shared: 0, decay: 0 }
        sum.total += difference * mine.decay
        sum.shared += 1
        sum.decay += mine.decay
        sums.set(user, sum)
      }
    }
  }
  return { sums, byFilm }
})

/** Per connection, by Pessoa and what she rated: `evaluate` ranks the same Pessoa many times with the same Notas, on a
 * connection of its own that keeps no memo. */
const found = new WeakMap<Connection, Map<string, Neighbourhood>>()

/** The memo's name for a neighbourhood: the MovieLens sample is the
 * file's, and the rest of what it depends on is in `key` (#1084). */
const memoName = (key: string): string =>
  `taste-neighbourhood:${createHash('sha256').update(key).digest('hex')}`

/** The taste neighbours of `person`, read on her `scale`, and, for each
 * film she rated, what the neighbours chosen without it predict. */
const tasteNeighbourhood = (
  db: Connection,
  person: string,
  scale: RatingScale,
  weights: Pick<Weights, 'taste_neighbors' | 'rating_decay'>,
  today: string,
): Effect.Effect<Neighbourhood, SqliteError> =>
  Effect.gen(function* () {
    const own = new Map<string, OwnRating>(
      (yield* ownRatings(db, person))
        // A pairwise answer's says only which of two films she liked more, not
        // where it sits on her scale.
        .filter(
          (row) =>
            text(row, 'nota_tipo') === 'nota' && num(row, 'par_a_par') === 0,
        )
        .map((row) => {
          const rating = num(row, 'nota')
          const date = text(row, 'nota_data')
          return [
            text(row, 'filme_id'),
            {
              rating,
              percentile: ratingPercentile(scale, rating),
              decay: ratingDecay(date, today, weights.rating_decay),
            },
          ]
        }),
    )
    const { k, min_shared } = weights.taste_neighbors
    const key = JSON.stringify([person, k, min_shared, [...own]])
    const cache = found.get(db) ?? new Map<string, Neighbourhood>()
    found.set(db, cache)
    const cached = cache.get(key)
    if (cached !== undefined) return cached
    // The pooled connections share it by the file (`Connection.memo`), so each of them does not read the sample again for
    // the same Notas: on the real one, a second and a half (#1084).
    const result = yield* db.memo(
      memoName(key),
      neighbourhoodOf(db, own, k, min_shared),
    )
    cache.set(key, result)
    return result
  })

/** Reads `person`'s taste neighbours into the memo, for her next page. */
export const warmTaste = (
  db: Connection,
  person: string,
  weights: Weights,
  today: string,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const scale = yield* readRatingScale(db, person, weights)
    yield* tasteNeighbourhood(db, person, scale, weights, today)
  })

/** Her taste neighbours and the calibration's comparisons, from the sample's ratings of the films she rated (`own`). */
const neighbourhoodOf = (
  db: Connection,
  own: ReadonlyMap<string, OwnRating>,
  k: number,
  min_shared: number,
): Effect.Effect<Neighbourhood, SqliteError> =>
  Effect.gen(function* () {
    if (own.size < min_shared || k <= 0)
      return { neighbors: [], comparisons: [] }
    const { sums, byFilm } = yield* sharedRatings(db, own)
    yield* giveTurn
    const everyone = ranked(sums, min_shared)
    const comparisons: RatedComparison[] = []
    for (const films of Arr.chunksOf(own, FILMS_PER_TURN)) {
      yield* giveTurn
      for (const [film, mine] of films) {
        const raters = byFilm.get(film)
        if (raters === undefined) continue
        const predicted = leftOut(mine, raters, everyone, sums, k, min_shared)
        if (predicted !== null)
          comparisons.push({
            predicted,
            own: mine.percentile,
            rating: mine.rating,
          })
      }
    }
    return { neighbors: everyone.slice(0, k), comparisons }
  })

const deviation = (values: ReadonlyArray<number>): number => {
  const m = mean(values)
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)))
}

/** On her 1 to 10: twice the Nota of her scale at that percentile. */
export const onHerScale = (scale: RatingScale, p: number): number | null => {
  const rating = ratingAtPercentile(scale, p)
  return rating === null ? null : 2 * rating
}

export interface PersonPredictionError {
  readonly films: number
  readonly meanAbsoluteError: number
}

/** Her prediction error by database file and all it depends on. The Pessoa page reads it on each visit, on a connection of
 * its own, and on the real sample building her neighbourhood takes seconds. A rebuild puts a new file in place, so the
 * MovieLens sample is the file's; her Notas, her scale, the weights and today are in the key. */
const errors = new Map<string, PersonPredictionError | null>()
/** Enough for every Pessoa of the house a few times over. */
const MAX_ERRORS = 64

/** The file's identity and its last change, so a file rebuilt or replaced at the same path is another. */
const fileVersion = (file: string): string => {
  const { dev, ino, size, mtimeNs } = statSync(file, { bigint: true })
  return [file, dev, ino, size, mtimeNs].join(':')
}

/** How far her calibrated Nota prevista is from her Nota, in points out of 10, on average over the films she rated: each
 * film scored with the calibration fitted on the others, as `evaluate` scores a film the calibration never saw. `file` is
 * the database `db` reads. */
export const personPredictionError = (
  db: Connection,
  file: string,
  person: string,
  weights: Weights,
  today: string,
): Effect.Effect<PersonPredictionError | null, SqliteError> =>
  Effect.gen(function* () {
    const scale = yield* readRatingScale(db, person, weights)
    if (scale.source === 'population') return null
    const key = JSON.stringify([
      yield* Effect.sync(() => fileVersion(file)),
      person,
      today,
      [...scale.counts],
      weights.taste_neighbors,
      weights.rating_decay,
      weights.rating_percentile,
      weights.prediction_calibration,
      yield* ownRatings(db, person),
    ])
    if (errors.has(key)) return errors.get(key)!
    const { comparisons } = yield* tasteNeighbourhood(
      db,
      person,
      scale,
      weights,
      today,
    )
    const films = comparisons.length
    const error =
      films < Math.max(1, weights.rating_percentile.min_ratings)
        ? null
        : {
            films,
            meanAbsoluteError: mean(
              comparisons.map(({ predicted, rating }, i) => {
                const calibration = fitCalibration(
                  comparisons.filter((_, j) => j !== i),
                  weights.prediction_calibration.pseudo_count,
                )
                const value = onHerScale(
                  scale,
                  calibrate(calibration, predicted),
                )!
                return Math.abs(value - 2 * rating)
              }),
            ),
          }
    if (errors.size >= MAX_ERRORS) errors.delete(errors.keys().next().value!)
    errors.set(key, error)
    return error
  })

/** A neighbour's rating of a Candidate. */
export interface Rater {
  readonly rating: number
  readonly percentile: number
  readonly shared: number
  readonly freshness: number
}

/** A Candidate's prediction from what its raters gave it, calibrated to her, or `null` with no rater or an empty scale. */
export const predict = (
  scale: RatingScale,
  calibration: PredictionCalibration,
  raters: ReadonlyArray<Rater>,
  residual = 0,
): TastePrediction | null => {
  if (raters.length === 0) return null
  const percentiles = raters.map((r) => r.percentile)
  const percentile = mean(percentiles)
  const value = onHerScale(scale, calibrate(calibration, percentile))
  const raw = onHerScale(scale, percentile)
  if (value === null || raw === null) return null
  return {
    percentile,
    raters: raters.length,
    meanRating: mean(raters.map((r) => r.rating)),
    spread: deviation(percentiles),
    overlap: mean(raters.map((r) => r.shared)),
    freshness: mean(raters.map((r) => r.freshness)),
    value,
    raw,
    deviation: deviation(
      percentiles.map((p) => onHerScale(scale, calibrate(calibration, p))!),
    ),
    residual,
  }
}

/** How far the Calibração misses her own Notas (#1723): the root mean square, on her 1 to 10, of the calibrated prediction
 * of each film she rated against twice her Nota, pulled toward `prior_deviation` as the neighbours' deviation is
 * (`prediction-confidence.ts`); 0 with no film to measure it on. */
const calibrationResidual = (
  scale: RatingScale,
  calibration: PredictionCalibration,
  comparisons: ReadonlyArray<{ predicted: number; rating: number }>,
  weights: Weights,
): number => {
  const n = comparisons.length
  if (n === 0) return 0
  const { prior_raters, prior_deviation } = weights.prediction_confidence
  const squares = comparisons.map(({ predicted, rating }) => {
    const value = onHerScale(scale, calibrate(calibration, predicted))
    return value === null ? 0 : (value - 2 * rating) ** 2
  })
  return Math.sqrt(
    (n * mean(squares) + prior_raters * prior_deviation ** 2) /
      (n + prior_raters),
  )
}

/** Her taste neighbours on the round's Candidates: her scale, her Calibração, how many neighbours she has and, by film,
 * those who rated it. What `predictRatings` and the breakdown (#651) both read. */
export interface RoundRaters {
  readonly scale: RatingScale
  readonly calibration: PredictionCalibration
  /** How far the calibration misses her own Notas, 1 to 10 (#1723). */
  readonly residual: number
  readonly neighbors: number
  readonly byFilm: ReadonlyMap<string, ReadonlyArray<Rater>>
}

/** What each of `neighbors` gave the round's Candidates, by film. */
const ratedBy = (
  round: Round,
  neighbors: ReadonlyArray<TasteNeighbor>,
): Effect.Effect<Map<string, Rater[]>, SqliteError> =>
  Effect.gen(function* () {
    const byFilm = new Map<string, Rater[]>()
    if (neighbors.length === 0) return byFilm
    const byUser = new Map(neighbors.map((n) => [n.user, n]))
    for (const row of yield* round.db.all(
      RATED,
      JSON.stringify([...byUser.keys()]),
      candidatesJson(round),
    )) {
      const film = text(row, 'filme_id')
      const raters = byFilm.get(film) ?? []
      const { shared, freshness } = byUser.get(num(row, 'usuario'))!
      raters.push({
        rating: num(row, 'nota'),
        percentile: num(row, 'percentil'),
        shared,
        freshness,
      })
      byFilm.set(film, raters)
    }
    return byFilm
  })

/** `person`'s taste neighbours on the round's Candidates. */
export const roundRaters = (
  round: Round,
  person: string,
): Effect.Effect<RoundRaters, SqliteError> =>
  Effect.gen(function* () {
    const scale = scaleOf(round, person)
    const { neighbors, comparisons } = yield* tasteNeighbourhood(
      round.db,
      person,
      scale,
      round.weights,
      round.today,
    )
    const calibration = fitCalibration(
      comparisons,
      round.weights.prediction_calibration.pseudo_count,
    )
    return {
      scale,
      calibration,
      residual: calibrationResidual(
        scale,
        calibration,
        comparisons,
        round.weights,
      ),
      neighbors: neighbors.length,
      byFilm: yield* ratedBy(round, neighbors),
    }
  })

const predictions = new WeakMap<
  Round,
  Map<string, ReadonlyMap<string, TastePrediction>>
>()

/** What `person`'s taste neighbours say about each of the round's Candidates they rated, by film id. Computed once per round
 * and Pessoa: the signal makes Evidence of it, the recommendation shows the predicted rating. */
export const predictRatings = (
  round: Round,
  person: string,
): Effect.Effect<ReadonlyMap<string, TastePrediction>, SqliteError> =>
  Effect.gen(function* () {
    const ofRound = predictions.get(round) ?? new Map()
    predictions.set(round, ofRound)
    const cached = ofRound.get(person)
    if (cached !== undefined) return cached
    const { scale, calibration, residual, byFilm } = yield* roundRaters(
      round,
      person,
    )
    const out = new Map<string, TastePrediction>()
    for (const [film, raters] of byFilm) {
      const prediction = predict(scale, calibration, raters, residual)
      if (prediction !== null) out.set(film, prediction)
    }
    ofRound.set(person, out)
    return out
  })

interface Vector {
  /** Shared by all vectors of this model. */
  readonly squaredScales: Float64Array
  readonly values: Int8Array
  readonly norm: number
  readonly hasGenome: boolean
}

/** Each model's scales, squared, by model name. */
const readModels = (db: Connection) =>
  Effect.gen(function* () {
    const models = new Map<string, Float64Array>()
    for (const row of yield* db.all(
      'SELECT modelo, dimensoes, escalas FROM modelos_de_vetor',
    )) {
      const scales = row['escalas']
      const dims = num(row, 'dimensoes')
      if (!(scales instanceof Uint8Array) || scales.byteLength !== dims * 4)
        continue
      const bytes = new DataView(
        scales.buffer,
        scales.byteOffset,
        scales.byteLength,
      )
      models.set(
        text(row, 'modelo'),
        Float64Array.from(
          { length: dims },
          (_, i) => bytes.getFloat32(i * 4, true) ** 2,
        ),
      )
    }
    return models
  })

/** One stored vector with its norm, or undefined when it does not fit its model or has no length. */
const toVector = (
  bytes: unknown,
  squaredScales: Float64Array | undefined,
  hasGenome: boolean,
): Vector | undefined => {
  if (
    !(bytes instanceof Uint8Array) ||
    squaredScales?.length !== bytes.byteLength
  )
    return undefined
  const values = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let squaredNorm = 0
  for (let i = 0; i < values.length; i++)
    squaredNorm += values[i]! ** 2 * squaredScales[i]!
  if (!(squaredNorm > 0 && Number.isFinite(squaredNorm))) return undefined
  return { squaredScales, values, norm: Math.sqrt(squaredNorm), hasGenome }
}

const readVectors = (db: Connection, ids?: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const vectors = new Map<string, Vector>()
    const models = yield* readModels(db)
    if (models.size === 0) return vectors

    const limit = ids
      ? 'WHERE e.filme_id IN (SELECT value FROM json_each(?))'
      : ''
    for (const row of yield* db.all(
      `SELECT e.filme_id, e.modelo, e.vetor,
              ${hasGenomeSql('e.filme_id')} AS has_genome
         FROM vetores_do_enredo e ${limit}
        ORDER BY e.filme_id`,
      ...(ids ? [JSON.stringify(ids)] : []),
    )) {
      const vector = toVector(
        row['vetor'],
        models.get(text(row, 'modelo')),
        num(row, 'has_genome') === 1,
      )
      if (vector) vectors.set(text(row, 'filme_id'), vector)
    }
    return vectors
  })

const EMPTY = [] as const

function* cosines(
  referenceId: string,
  reference: Vector,
  vectors: ReadonlyMap<string, Vector>,
  among: ReadonlySet<string>,
) {
  // In the cosine, the two dequantization factors give scale² per dimension. The common 1/127 factor cancels against the
  // norms. Fold the reference, scales and its norm together once, keeping the other vectors as int8.
  const query = Float64Array.from(
    reference.values,
    (value, i) => (value * reference.squaredScales[i]!) / reference.norm,
  )
  for (const [id, film] of vectors) {
    if (
      id === referenceId ||
      film.squaredScales !== reference.squaredScales ||
      !among.has(id)
    )
      continue
    const { values } = film
    let dot = 0
    for (let i = 0; i < query.length; i++) dot += query[i]! * values[i]!
    yield {
      id,
      cosine: Math.max(0, Math.min(1, dot / film.norm)),
      bothHaveGenome: reference.hasGenome && film.hasGenome,
    }
  }
}

/** Broad reads share the catalog file's vectors and norms. The small lists
 * in `evaluate` use a TEMP connection without that memo, so read by id. */
const plotEmbeddingCosines = (
  db: Connection,
  referenceId: string,
  among: ReadonlySet<string>,
) =>
  Effect.gen(function* () {
    const vectors =
      among.size <= FEW
        ? yield* readVectors(db, [referenceId, ...among])
        : yield* db.memo('plot-embedding-vectors', readVectors(db))
    const reference = vectors.get(referenceId)
    return reference ? cosines(referenceId, reference, vectors, among) : EMPTY
  })

// Parecença [similarity] between a reference film and the others in the Catálogo (`recomendacao/parecenca.py`, #67).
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
// A source with no data on one side stays out of the pair, and the similarity is the mean of the present ones with
// the `[similar.weight]` weights (the missing one's weight spreads over the others). Only a film with genome, tags,
// keywords, neighbours or a TMDB recommendation above 0, the same director, or a plot cosine above the configured
// minimum comes in: genre and actors in common, alone, do not make a film similar.
//
// The tag means, the tag rarities and each film's vector norm are ready from the rebuild (`banco/etapas/70_parecenca.py`).
//
// The order of everything summed is Python's: a pair's sources keep their insertion order (it feeds `pySum`), and
// every query has a total `ORDER BY`.

/** The similarity sources, by their `[similar.weight]` key. */
type SimilaritySource =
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
interface Cited {
  readonly source: string
  readonly date: string | null
}

interface Theme extends Cited {
  readonly weight: number
}

interface Neighbor extends Cited {
  readonly base: number
  readonly both: number
}

/** One pair (reference, film) (Python's `Par`). */
export interface Pair {
  /** Source → similarity from 0 to 1, in the order Python inserted them. */
  readonly sources: Map<SimilaritySource, number>
  /** Tag in common → its weight and citation, for the explanation. */
  readonly themes: Map<string, Theme>
  /** TMDB keyword in common → its weight and citation (#1404): shown only by its label (`mainThemes`). */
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

/** The heaviest tags in common: (tag, citation), at most `count` (`Par.temas_principais`). A TMDB keyword counts by its
 * label, and one `keywordLabel` gives none for never shows (#1404). */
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

/** Ids as a JSON list, for `IN (SELECT value FROM json_each(?))` (`lista_json`; membership only, so the order is free). */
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

/** Shared themes or neighbours, or the same director (`_tem_algo_em_comum`). */
const hasSomethingInCommon = (pair: Pair): boolean =>
  RECOMMENDATION_DATA.some((source) => (pair.sources.get(source) ?? 0) > 0) ||
  pair.director !== null

/** Whether a film has data in a source, as SQL on the film's id (`_COM_DADO`). The TMDB recommendations are not here: a
 * film has them only from this reference, and `tmdbRecommendations` gives every such film its place. */
const HAS_DATA = {
  /** Its own Tag Genome; `genome` counts the Tags do modelo too. */
  tag_genome: hasGenomeSql('f.value'),
  genome: `(${hasGenomeSql('f.value')} OR EXISTS (
    SELECT 1 FROM tags_do_modelo m WHERE m.filme_id = f.value AND m.confianca >= ?2))`,
  movielens_tags:
    'EXISTS (SELECT 1 FROM tags_movielens t WHERE t.filme_id = f.value)',
  neighbors: 'EXISTS (SELECT 1 FROM vizinhos v WHERE v.filme_id = f.value)',
  tmdb_keywords: `(EXISTS (SELECT 1 FROM palavras_chave_tmdb k WHERE k.filme_id = f.value)
    AND ${noGenomeSql('f.value')})`,
  people: `(EXISTS (SELECT 1 FROM arestas a WHERE a.filme_id = f.value AND a.predicado = 'diretor')
    OR EXISTS (SELECT 1 FROM elenco_principal_imdb e WHERE e.filme_id = f.value))`,
} as const

type DataSource = keyof typeof HAS_DATA

/** What a film brings to a pair whatever the reference is: whether each source has data on it, and its IMDb genres. Asked
 * for the first pair that needs it and kept while the database file is the same (`Connection.memo`): the page of each
 * title asks about the same Candidatos (#2978). */
interface FilmFacts {
  readonly data: ReadonlyMap<DataSource, Map<string, boolean>>
  readonly genres: Map<string, ReadonlyArray<string>>
  /** The films whose cast is in `filmsOfActor`. */
  readonly castRead: Set<string>
  readonly filmsOfActor: Map<string, string[]>
}

const filmFacts = (db: Connection, model: Weights['model_tags']) =>
  db.memo(
    `similarity-facts:${model.min_confidence}`,
    Effect.sync((): FilmFacts => ({
      data: new Map(
        (Object.keys(HAS_DATA) as DataSource[]).map((source) => [
          source,
          new Map(),
        ]),
      ),
      genres: new Map(),
      castRead: new Set(),
      filmsOfActor: new Map(),
    })),
  )

/** Those of `films` with data in `source`. */
const withData = (
  db: Connection,
  facts: FilmFacts,
  source: DataSource,
  films: Iterable<string>,
  model: Weights['model_tags'],
) =>
  Effect.gen(function* () {
    const known = facts.data.get(source)!
    const asked = [...films]
    const unknown = asked.filter((id) => !known.has(id))
    if (unknown.length > 0) {
      const having = new Set(
        (yield* db.all(
          `SELECT f.value AS filme_id FROM json_each(?1) f WHERE ${HAS_DATA[source]}`,
          jsonList(unknown),
          ...(source === 'genome' ? [model.min_confidence] : []),
        )).map((row) => text(row, 'filme_id')),
      )
      for (const id of unknown) known.set(id, having.has(id))
    }
    return asked.filter((id) => known.get(id))
  })

/** At most this many films are looked up one by one; more are read by tag or by person. */
const FEW = 50

/** The films that count. A few limit each query: `AND <column> IN (...)` and its parameter. With many, that list costs
 * more than the rows it saves in most of them, so the query reads every film and `has` drops the others. */
interface Among {
  readonly ids: ReadonlySet<string>
  readonly few: boolean
  /** The ids as `jsonList`. */
  readonly list: string
  readonly sql: (column: string) => string
  readonly params: ReadonlyArray<string>
  readonly has: (filmId: string) => boolean
}

const amongOf = (films: Iterable<string>): Among => {
  const ids = new Set(films)
  const list = jsonList(ids)
  const few = ids.size <= FEW
  return {
    ids,
    few,
    list,
    sql: (column) =>
      few ? ` AND ${column} IN (SELECT value FROM json_each(?))` : '',
    params: few ? [list] : [],
    has: (filmId) => ids.has(filmId),
  }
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

/** The sources that give 0 to a film with data and nothing in common, in Python's order. */
const ZERO_SOURCES = [
  'genome',
  'movielens_tags',
  'neighbors',
  'tmdb_keywords',
  'people',
] as const

/** A source the reference has: the film with data in it and nothing in common gets 0. */
const zeroWithoutCommon = (
  db: Connection,
  facts: FilmFacts,
  model: Weights['model_tags'],
  present: ReadonlyMap<SimilaritySource, boolean>,
  pairs: Pairs,
) =>
  Effect.gen(function* () {
    for (const source of ZERO_SOURCES) {
      if (!present.get(source)) continue
      const missing = [...pairs]
        .filter(([, pair]) => !pair.sources.has(source))
        .map(([filmId]) => filmId)
      for (const id of yield* withData(db, facts, source, missing, model))
        pairs.get(id)?.sources.set(source, 0)
      yield* giveTurn
    }
  })

/** The similarity of the films `among` that have something in common with the reference (`medir`). A film's pair does not
 * depend on the others. */
export const measure = (
  db: Connection,
  reference: string,
  config: Weights['similar'],
  model: Weights['model_tags'],
  among: Iterable<string>,
): Effect.Effect<Pairs, SqliteError> =>
  Effect.gen(function* () {
    const limit = amongOf(among)
    const facts = yield* filmFacts(db, model)
    const measured: Pairs = new Map()
    const pairOf = (filmId: string): Pair => {
      const found = measured.get(filmId)
      if (found) return found
      const created = newPair()
      measured.set(filmId, created)
      return created
    }
    // A source the reference has: the film with data in it and nothing in common gets 0. Each one's reads hold the
    // thread, so the event loop gets a turn between them (#2632).
    const present = new Map<SimilaritySource, boolean>()
    for (const [source, read] of [
      ['genome', genome(db, facts, reference, config, model, limit, pairOf)],
      ['movielens_tags', tags(db, reference, config, limit, pairOf)],
      ['neighbors', neighbors(db, reference, limit, pairOf)],
      ['tmdb_keywords', keywords(db, facts, reference, model, limit, pairOf)],
      [
        'tmdb_recommendations',
        tmdbRecommendations(db, reference, limit, pairOf),
      ],
      ['people', people(db, facts, reference, limit, pairOf)],
    ] as const) {
      present.set(source, yield* read)
      yield* giveTurn
    }
    measured.delete(reference)
    // A film with nothing in common leaves; one whose plot is close enough
    // comes back with what it had (the cast it shares, #1414).
    const pairs = yield* withPlots(db, reference, config, limit.ids, measured)
    yield* giveTurn
    yield* zeroWithoutCommon(db, facts, model, present, pairs)
    yield* giveTurn
    yield* genres(db, facts, reference, pairs)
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

/** The value ready for each tag in a source (`_por_tag`, `tags_no_catalogo`). */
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

/** A film's genome rows, or its Tags do modelo as genome rows (#390): the model's from `min_confidence`, at `as_relevance`,
 * with `modelo` 1. A film has one or the other, never both. */
const GENOME_ROWS = `
    SELECT filme_id, tag, relevancia, fonte, data, 0 AS modelo FROM genoma
    UNION ALL
    SELECT filme_id, tag, ?1 AS relevancia, NULL AS fonte, NULL AS data, 1 AS modelo
      FROM tags_do_modelo WHERE confianca >= ?2`

/** The genome rows of some tags above each tag's mean (the one `byTag` reads), in tag order. The rows at or under it add
 * exactly 0, and `genoma_relevancias_por_tag` has the others together: with 14 thousand Candidatos, a lookup per film and
 * tag took over a second (#2978). */
const GENOME_ABOVE_MEAN = `
    SELECT g.filme_id, g.tag, g.relevancia, g.fonte, g.data, 0 AS modelo
      FROM tags_no_catalogo c CROSS JOIN genoma g ON g.tag = c.tag AND g.relevancia > c.valor
     WHERE c.fonte = 'genoma' AND c.tag IN (SELECT value FROM json_each(?))
       AND +g.filme_id IN (SELECT value FROM json_each(?))
     ORDER BY c.tag`

/** The Tags do modelo of `GENOME_ROWS` alone. */
const MODEL_ROWS = `
    SELECT filme_id, tag, ?1 AS relevancia, NULL AS fonte, NULL AS data, 1 AS modelo
      FROM tags_do_modelo WHERE confianca >= ?2 AND tag IN (SELECT value FROM json_each(?3))
     ORDER BY filme_id, tag`

/** What each film has of the tags `tagList`. Of many films, only the rows above the mean: the pair of a film with a genome
 * starts at 0, as its other rows would leave it. */
const genomeRows = (
  db: Connection,
  facts: FilmFacts,
  model: Weights['model_tags'],
  limit: Among,
  tagList: string,
  pairOf: (filmId: string) => Pair,
) =>
  Effect.gen(function* () {
    if (limit.few)
      return yield* db.all(
        `SELECT filme_id, tag, relevancia, fonte, data, modelo FROM (${GENOME_ROWS}) WHERE tag IN (SELECT value FROM json_each(?3))${limit.sql('filme_id')} ORDER BY filme_id, tag`,
        model.as_relevance,
        model.min_confidence,
        tagList,
        ...limit.params,
      )
    const films = yield* withData(db, facts, 'tag_genome', limit.ids, model)
    for (const id of films) pairOf(id).sources.set('genome', 0)
    const above = yield* db.all(GENOME_ABOVE_MEAN, tagList, jsonList(films))
    const ofModel = yield* db.all(
      MODEL_ROWS,
      model.as_relevance,
      model.min_confidence,
      tagList,
    )
    return [
      ...above,
      ...ofModel.filter((row) => limit.has(text(row, 'filme_id'))),
    ]
  })

const genome = (
  db: Connection,
  facts: FilmFacts,
  reference: string,
  config: Weights['similar'],
  model: Weights['model_tags'],
  limit: Among,
  pairOf: (filmId: string) => Pair,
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
    for (const row of yield* genomeRows(
      db,
      facts,
      model,
      limit,
      jsonList(distinct.keys()),
      pairOf,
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
          [tag, Math.log1p(users) * valueOf(rarity, tag)] as const,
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
    // Only the reference's heaviest tags look for films; the product uses them all.
    const search = new Set(
      [...vector.keys()]
        .sort((a, b) =>
          compareTuple([-valueOf(vector, a), a], [-valueOf(vector, b), b]),
        )
        .slice(0, config.movielens_tags),
    )
    // The `+` keeps SQLite from looking up every (film, tag) pair of a vector of hundreds of tags: it reads each film's own
    // tags instead (#1557), the same rows in the same order.
    const products = new Map<string, number>()
    const common = new Map<string, Array<readonly [Row, number]>>()
    for (const row of yield* db.all(
      `SELECT t.filme_id, t.tag, t.usuarios, t.fonte, t.data, n.norma FROM tags_movielens t
       JOIN normas_tags_movielens n ON n.filme_id = t.filme_id
       WHERE +t.tag IN (SELECT value FROM json_each(?1)) AND t.filme_id IN
       (SELECT filme_id FROM tags_movielens WHERE tag IN (SELECT value FROM json_each(?2))${limit.few ? '' : ' AND +filme_id IN (SELECT value FROM json_each(?3))'})
       ${limit.few ? 'AND t.filme_id IN (SELECT value FROM json_each(?3))' : ''}
       ORDER BY t.filme_id, t.tag`,
      jsonList(vector.keys()),
      jsonList(search),
      limit.list,
    )) {
      const filmNorm = num(row, 'norma')
      if (!filmNorm) continue
      const filmId = text(row, 'filme_id')
      const tag = text(row, 'tag')
      const w =
        (Math.log1p(num(row, 'usuarios')) * valueOf(rarity, tag)) /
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

/** The TMDB keywords (#1404): between two films with no genome, the cosine of their keyword vectors, each keyword weighted
 * by its rarity (`palavras_tmdb_no_catalogo`), a keyword or a film's norm ready from the rebuild. A film with a genome reads
 * the genome, as before, and stays out of this source on either side. */
const keywords = (
  db: Connection,
  facts: FilmFacts,
  reference: string,
  model: Weights['model_tags'],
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
    const films = yield* withData(db, facts, 'tmdb_keywords', limit.ids, model)
    for (const row of yield* db.all(
      `SELECT k.filme_id, k.palavra, k.fonte, k.data, n.norma FROM palavras_chave_tmdb k
         JOIN normas_palavras_tmdb n ON n.filme_id = k.filme_id
        WHERE k.palavra IN (SELECT value FROM json_each(?))
          AND +k.filme_id IN (SELECT value FROM json_each(?))
        ORDER BY k.filme_id, k.palavra`,
      jsonList(rarity.keys()),
      jsonList(films),
    )) {
      const filmNorm = num(row, 'norma')
      if (!filmNorm) continue
      const filmId = text(row, 'filme_id')
      const keyword = text(row, 'palavra')
      const w = valueOf(rarity, keyword) ** 2 / (norm * filmNorm)
      const pair = pairOf(filmId)
      pair.sources.set(
        'tmdb_keywords',
        (pair.sources.get('tmdb_keywords') ?? 0) + w,
      )
      setTheme(pair.keywords, keyword, w, cited(row))
    }
    return true
  })

/** "Of 412 who gave X 4+, 61% gave Y 4+" favours the film everyone loves. With Y's base rate of 4+ (`altas_movielens`,
 * #519), the pair reads the lift: the share over that rate (#534). Without it, the similarity divides both sides: both /
 * sqrt(X's base × Y's base), with Y's base from the row where it is the seed (without one, X's). Each measure is over its
 * own strongest neighbour. */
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
    const rows = (yield* db.all(
      `SELECT r.recomendado_id, r.posicao, r.fonte, r.data
         FROM recomendacoes_tmdb r
        WHERE r.filme_id = ?1
          AND ${noNeighbourRowSql('r.filme_id', 'r.recomendado_id')}${limit.sql('r.recomendado_id')}
        ORDER BY r.posicao, r.recomendado_id`,
      reference,
      ...limit.params,
    )).filter((row) => limit.has(text(row, 'recomendado_id')))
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

/** Reads the cast of those of `films` not read yet. The table has no index on the actor, so `facts` keeps it by actor. */
const readCast = (db: Connection, facts: FilmFacts, films: Iterable<string>) =>
  Effect.gen(function* () {
    const unknown = [...films].filter((id) => !facts.castRead.has(id))
    if (unknown.length === 0) return
    const rows = yield* db.all(
      'SELECT filme_id, ator_imdb FROM elenco_principal_imdb WHERE filme_id IN (SELECT value FROM json_each(?))',
      jsonList(unknown),
    )
    for (const id of unknown) facts.castRead.add(id)
    for (const row of rows) {
      const actor = text(row, 'ator_imdb')
      const ofActor = facts.filmsOfActor.get(actor) ?? []
      ofActor.push(text(row, 'filme_id'))
      facts.filmsOfActor.set(actor, ofActor)
    }
  })

/** How many of `actors` each film has among its first 3. */
const sharedCast = (
  facts: FilmFacts,
  actors: ReadonlySet<string>,
  limit: Among,
): ReadonlyMap<string, number> => {
  const shared = new Map<string, number>()
  for (const actor of actors)
    for (const id of facts.filmsOfActor.get(actor) ?? [])
      if (limit.has(id)) shared.set(id, (shared.get(id) ?? 0) + 1)
  return shared
}

const people = (
  db: Connection,
  facts: FilmFacts,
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
        const filmId = text(row, 'filme_id')
        if (!limit.has(filmId)) continue
        const pair = pairOf(filmId)
        pair.sources.set('people', 1)
        pair.director ??= cited(row)
      }
    if (actors.length > 0) {
      yield* readCast(db, facts, limit.ids)
      for (const [filmId, shared] of sharedCast(
        facts,
        new Set(actors),
        limit,
      )) {
        const pair = pairOf(filmId)
        pair.sources.set(
          'people',
          Math.max(pair.sources.get('people') ?? 0, Math.min(shared / 3, 1)),
        )
      }
    }
    return directors.length > 0 || actors.length > 0
  })

/** Each film's IMDb genres, once each. */
const genresOf = (
  db: Connection,
  facts: FilmFacts,
  films: Iterable<string>,
): Effect.Effect<FilmFacts['genres'], SqliteError> =>
  Effect.gen(function* () {
    const unknown = [...films].filter((id) => !facts.genres.has(id))
    if (unknown.length === 0) return facts.genres
    const byFilm = Map.groupBy(
      yield* db.all(
        'SELECT DISTINCT filme_id, genero FROM generos_imdb WHERE filme_id IN (SELECT value FROM json_each(?))',
        jsonList(unknown),
      ),
      (row) => text(row, 'filme_id'),
    )
    for (const id of unknown)
      facts.genres.set(
        id,
        (byFilm.get(id) ?? []).map((row) => text(row, 'genero')),
      )
    return facts.genres
  })

const genres = (
  db: Connection,
  facts: FilmFacts,
  reference: string,
  pairs: Pairs,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    const known = yield* genresOf(db, facts, [reference, ...pairs.keys()])
    const ofReference = new Set(known.get(reference))
    if (ofReference.size === 0) return
    for (const [filmId, pair] of pairs) {
      const ofFilm = known.get(filmId) ?? []
      if (ofFilm.length === 0) continue
      const both = ofFilm.filter((g) => ofReference.has(g)).length
      pair.sources.set(
        'genre',
        both / (ofReference.size + ofFilm.length - both),
      )
    }
  })

/** The Parecença from `reference` to each film of `among`, from 0 to 1; a film with nothing in common gets 0. */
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
