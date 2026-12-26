import { compareTuple, pyRound, pySum } from '../compat/text.ts'
import {
  type Weights,
  Environment,
  type EngineError,
  type EnvironmentShape,
} from '../runtime/EngineError.ts'
import {
  LINK_PREDICATE,
  text,
  num,
  numOrNull,
  textOrNull,
} from '../sqlite/row.ts'
import { Effect, Clock } from 'effect'
import { similarityTo } from '../recommendation/similarity.ts'
import { type Connection, type SqliteError, Sqlite } from '../sqlite/Sqlite.ts'
import {
  STRENGTHS as strengthSTRENGTHS,
  type Strength,
  HIGH_RATING,
  contribution,
} from '../evidence/ruler.ts'
import {
  type MeasuredFilm,
  type RecommendedFilm,
  rank,
  type RankOptions,
  signalOrders,
} from '../recommendation/ranking.ts'
import {
  predictionConfidence,
  type ConfidenceWeights,
  type CandidateSelection,
  prepareSelection,
} from '../recommendation/candidates.ts'
import { IMDB_RATING_TABLE } from '../recommendation/signals/index.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { Run } from '../runtime/Run.ts'
import {
  type MeasuredPerson,
  prepareSample,
  readSample,
  SAMPLE_SIZE,
  SEED,
  type Progress,
  type Sample,
  measuredPeople,
} from './movielens.ts'
import { join } from 'node:path'
import { sessionOrder } from '../sessions/directory.ts'
import { dataVersions, writeReport, type ReportValue } from './report.ts'
import { satisfaction, type Satisfaction } from '../sessions/shortfall.ts'
import { type SignalResult, type SignalSets, signalTally } from './signals.ts'

// The grid of path weights and Força multipliers (`avaliacao/grade.py`).
//
// The multipliers vary together (a product). The path weights vary one at a time: with five predicates the full
// product would give 243 sets of path weights for each set of multipliers, and the grid would stop being small. The
// diminishing return of the Evidence (`[utility] decay`, #997) varies on its own, with the rest as the config has
// it (#57), and so does the half-life of the Decaimento (`[rating_decay] half_life_years`, #173).
//
// The order of the combinations follows Python's, which walks the path weights by their Portuguese names (`diretor,
// elenco, genero, roteiro, serie`): the best three are sorted stably, so the order breaks ties.

/** The decays of the diminishing return tried (#997). */
const DECAY = [0.5, 0.7, 0.8, 0.9] as const

/** The Decaimento half-lives tried, in years (#173). */
const HALF_LIFE_YEARS = [2.5, 5, 10, 20] as const

/** The Forças, weakest first (Python's `FORCAS`). */
const STRENGTHS = ['weak', 'moderate', 'strong'] as const

type Section =
  | 'path.weight'
  | 'strength.multiplier'
  | 'utility'
  | 'rating_decay'

/** The values tried, by section and key (`valores`). Keys are the EN
 * config keys. */
type GridSpace = Readonly<
  Record<Section, ReadonlyMap<string, readonly number[]>>
>

const variations = (value: number): readonly number[] =>
  value === 0
    ? [0, 0.25, 0.5]
    : [pyRound(0.75 * value, 12), value, pyRound(1.25 * value, 12)]

const portugueseName = (link: string): string =>
  (LINK_PREDICATE as Readonly<Record<string, string>>)[link] ?? link

const gridSpace = (weights: Weights): GridSpace => ({
  'path.weight': new Map(
    Object.keys(weights.path.weight)
      .sort((a, b) => compareTuple([portugueseName(a)], [portugueseName(b)]))
      .map((link) => [link, variations(weights.path.weight[link]!)]),
  ),
  'strength.multiplier': new Map(
    STRENGTHS.map((s) => [s, variations(weights.strength.multiplier[s])]),
  ),
  utility: new Map([['decay', DECAY]]),
  rating_decay: new Map([['half_life_years', HALF_LIFE_YEARS]]),
})

const withValue = (
  weights: Weights,
  section: Section,
  key: string,
  value: number,
): Weights => {
  switch (section) {
    case 'path.weight':
      return {
        ...weights,
        path: {
          ...weights.path,
          weight: { ...weights.path.weight, [key]: value },
        },
      }
    case 'strength.multiplier':
      return {
        ...weights,
        strength: {
          ...weights.strength,
          multiplier: { ...weights.strength.multiplier, [key]: value },
        },
      }
    case 'utility':
      return { ...weights, utility: { ...weights.utility, [key]: value } }
    case 'rating_decay':
      return {
        ...weights,
        rating_decay: { ...weights.rating_decay, [key]: value },
      }
  }
}

const sameMultipliers = (a: Weights, b: Weights): boolean =>
  (['strong', 'moderate', 'weak', 'guess'] as const).every(
    (s) => a.strength.multiplier[s] === b.strength.multiplier[s],
  )

/** Deep equality of two weight sets (Python's `config == pesos`). */
const sameWeights = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    a === null ||
    b === null
  )
    return false
  const keysA = Object.keys(a)
  const keysB = Object.keys(b)
  return (
    keysA.length === keysB.length &&
    keysA.every(
      (k) =>
        Object.hasOwn(b, k) &&
        sameWeights(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
        ),
    )
  )
}

/** `combinacoes`: every weight set of the grid, in Python's order. */
const combinations = (weights: Weights, space: GridSpace): Weights[] => {
  const parameters = (Object.keys(space) as Section[]).flatMap((section) =>
    [...space[section]].map(([key, options]) => ({ section, key, options })),
  )
  const out: Weights[] = []
  const walk = (at: number, config: Weights) => {
    if (at === parameters.length) {
      const strengths = config.strength.multiplier
      const pathsChanged = Object.entries(config.path.weight).filter(
        ([link, value]) => value !== weights.path.weight[link],
      ).length
      // The decay and the half-life each vary alone.
      const aloneChanged =
        Number(config.utility.decay !== weights.utility.decay) +
        Number(
          config.rating_decay.half_life_years !==
            weights.rating_decay.half_life_years,
        )
      if (
        aloneChanged > 1 ||
        (aloneChanged === 1 &&
          (pathsChanged || !sameMultipliers(config, weights)))
      )
        return
      if (
        strengths.weak <= strengths.moderate &&
        strengths.moderate <= strengths.strong &&
        pathsChanged <= 1
      )
        out.push(config)
      return
    }
    const { section, key, options } = parameters[at]!
    for (const value of options)
      walk(at + 1, withValue(config, section, key, value))
  }
  walk(0, weights)
  return out
}

/** The offline result of one weight set: by sample. */
interface OfflineResult {
  readonly people: Measures
  readonly movielens: Measures
}

/** One of the best weight sets (`melhores`), EN keys of the output. */
interface GridEntry {
  readonly weights: {
    readonly 'path.weight': Readonly<Record<string, number>>
    readonly 'strength.multiplier': Weights['strength']['multiplier']
    readonly utility: { readonly decay: number }
    readonly rating_decay: { readonly half_life_years: number }
  }
  readonly recall50: number | null
  readonly coverageTop5: number | null
  readonly offline: OfflineResult | Record<string, never>
}

const meanOf = (
  offline: OfflineResult | Record<string, never>,
  metric: 'recall50' | 'coverageTop5',
): number | null => {
  const values = Object.values(offline)
    .map((m) => m[metric])
    .filter((v): v is number => v !== null)
  return values.length ? pySum(values) / values.length : null
}

const entry = (
  config: Weights,
  offline: OfflineResult | Record<string, never>,
): GridEntry => ({
  weights: {
    'path.weight': config.path.weight,
    'strength.multiplier': config.strength.multiplier,
    utility: { decay: config.utility.decay },
    rating_decay: {
      half_life_years: config.rating_decay.half_life_years,
    },
  },
  recall50: meanOf(offline, 'recall50'),
  coverageTop5: meanOf(offline, 'coverageTop5'),
  offline,
})

/** `melhores`: the three best by mean Recall@50 across the samples, then
 * mean coverage in the top 5, then fewest changed weights. */
const best = (
  weights: Weights,
  results: ReadonlyArray<readonly [Weights, OfflineResult]>,
): GridEntry[] => {
  const original = entry(weights, {}).weights as unknown as Record<
    string,
    Record<string, number>
  >
  const key = (e: GridEntry) => {
    let changed = 0
    for (const [section, values] of Object.entries(e.weights) as Array<
      [string, Record<string, number>]
    >)
      for (const [name, value] of Object.entries(values))
        if (value !== original[section]![name]) changed += 1
    return [-(e.recall50 ?? -1), -(e.coverageTop5 ?? -1), changed]
  }
  return results
    .map(([config, offline]) => entry(config, offline))
    .map((e) => ({ e, key: key(e) }))
    .sort((a, b) => compareTuple(a.key, b.key))
    .slice(0, 3)
    .map(({ e }) => e)
}

// The diversity of a list (#171): the mean Parecença [similarity] of each pair of films in it, with the same
// similarity the Parecido filter uses (`similarity.ts`: genome, MovieLens tags, neighbours, genre and people).
// Lower is more diverse.
//
// The similarity is measured from a reference, so a pair counts the mean of both directions; a film the other has
// nothing in common with counts 0. Measuring a reference is the expensive part and the same films come back in many
// lists (each Pessoa, each set of the grid), so the pairs are kept for the whole evaluation. The grid never varies
// `[similar]`, so one config serves every set.

/** The mean similarity of the pairs of a list, or `null` with fewer than
 * two films. */
type ListSimilarity = (
  films: ReadonlyArray<string>,
) => Effect.Effect<number | null, SqliteError>

const listSimilarity = (
  db: Connection,
  config: Weights['similar'],
  model: Weights['model_tags'],
): ListSimilarity => {
  /** `from → to` similarity, for the pairs measured so far. */
  const known = new Map<string, number>()
  const key = (from: string, to: string) => `${from}\0${to}`

  const oneWay = (from: string, others: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      if (others.every((to) => known.has(key(from, to)))) return
      for (const [to, value] of yield* similarityTo(
        db,
        from,
        others,
        config,
        model,
      ))
        known.set(key(from, to), value)
    })

  return (films) =>
    Effect.gen(function* () {
      if (films.length < 2) return null
      for (const film of films)
        yield* oneWay(
          film,
          films.filter((other) => other !== film),
        )
      let total = 0
      let pairs = 0
      for (const [i, a] of films.entries())
        for (const b of films.slice(i + 1)) {
          total += (known.get(key(a, b))! + known.get(key(b, a))!) / 2
          pairs += 1
        }
      return total / pairs
    })
}

/** The mean over the lists that have a similarity. */
const meanSimilarity = (
  values: ReadonlyArray<number | null>,
): number | null => {
  const measured = values.filter((v): v is number => v !== null)
  return measured.length
    ? measured.reduce((a, b) => a + b, 0) / measured.length
    : null
}

// Força calibration (#171): how often a held-out Nota was high (4 or more), by the Força the engine gave the film
// before the cut.
//
// Each held-out film that is still a Candidate goes into one bucket: the strongest Força among the Pessoa's
// Evidence in favour of it (a positive contribution that is not a guess), or `none` when nothing speaks for it. A
// calibrated ruler hits more often as the Força rises; `rises` says whether it does, from weak to strong, over the
// Forças that have held-out Notas (`null` with fewer than two of them). `none` is the baseline and stays out of
// that check.

type CalibrationBucket = Strength | 'none'

/** The held-out Notas of one bucket and how many were 4 or more. */
interface HitRate {
  readonly heldOut: number
  readonly hits: number
  readonly hitRate: number | null
}

export interface StrengthCalibration extends Readonly<
  Record<CalibrationBucket, HitRate>
> {
  readonly rises: boolean | null
}

interface Calibration {
  readonly overall: StrengthCalibration
  /** By Pessoa, only for the Pessoas' sample: a thousand MovieLens users
   * would drown the report. */
  readonly people: Readonly<Record<string, StrengthCalibration>>
}

/** One held-out film as the ranking scored it. */
interface Scored {
  readonly person: string
  readonly bucket: CalibrationBucket
  readonly hit: boolean
}

/** The strongest Força in favour of `film` among `person`'s Evidence. */
const bucketOf = (film: RecommendedFilm, person: string): CalibrationBucket => {
  const inFavour = new Set(
    (film.evidence[person] ?? [])
      .filter((e) => e.kind !== 'guess' && e.contribution > 0)
      .map((e) => e.strength),
  )
  return strengthSTRENGTHS.findLast((s) => inFavour.has(s)) ?? 'none'
}

const BUCKETS: ReadonlyArray<CalibrationBucket> = [...strengthSTRENGTHS, 'none']

const calibrate = (scored: ReadonlyArray<Scored>): StrengthCalibration => {
  const rates = Object.fromEntries(
    BUCKETS.map((bucket) => {
      const inBucket = scored.filter((s) => s.bucket === bucket)
      const hits = inBucket.filter((s) => s.hit).length
      return [
        bucket,
        {
          heldOut: inBucket.length,
          hits,
          hitRate: inBucket.length ? hits / inBucket.length : null,
        },
      ]
    }),
  ) as Record<CalibrationBucket, HitRate>
  const measured = strengthSTRENGTHS
    .map((s) => rates[s].hitRate)
    .filter((rate): rate is number => rate !== null)
  return {
    ...rates,
    rises:
      measured.length < 2
        ? null
        : measured.every((rate, i) => i === 0 || rate >= measured[i - 1]!),
  }
}

/** The calibration of a sample, with the Pessoas in slug order when
 * `perPerson`. */
const calibration = (
  scored: ReadonlyArray<Scored>,
  perPerson: boolean,
): Calibration => ({
  overall: calibrate(scored),
  people: perPerson
    ? Object.fromEntries(
        [...new Set(scored.map((s) => s.person))]
          .sort()
          .map((person) => [
            person,
            calibrate(scored.filter((s) => s.person === person)),
          ]),
      )
    : {},
})

// The predicted rating's error (#171): the mean absolute error between the Nota prevista [predicted rating] and the
// held-out Nota, both from 1 to 10.
//
// The taste neighbours (#174) give the prediction; the ranking carries it in each film's `predictedRating`. A
// held-out film no neighbour predicts stays out of the error; with none, the report says it is absent. The error is
// measured on the calibrated prediction (#210), the one the Cartaz shows, and on the raw one, to see whether the
// calibration helps.
//
// The confidence (#1702) is measured against what it promises: the mean confidence beside the share of films whose
// Nota landed within its margin of the prediction. The safe score against the prediction itself: the share of each
// Pessoa's pairs of held-out films with different Notas that each puts in the Notas' order, to see whether `z`
// helps.

export interface PredictedRatingError {
  /** Held-out films with both a predicted rating and a Nota. */
  readonly films: number
  /** On the calibrated prediction. */
  readonly meanAbsoluteError: number | null
  /** On the prediction before the calibration. */
  readonly rawMeanAbsoluteError: number | null
  /** How the confidence and the safe score did (#1702); absent with no
   * held-out film predicted. */
  readonly confidence?: ConfidenceMeasure
}

interface ConfidenceMeasure {
  /** The mean confidence, 0 to 1. */
  readonly mean: number
  /** The share of films whose Nota landed within the confidence's margin
   * of the prediction: what the mean confidence promises. */
  readonly withinMargin: number
  /** The share of each Pessoa's pairs with different Notas in their order
   * (a tie, half): by the prediction, and by the safe score; null with no
   * such pair. */
  readonly pairsInOrder: {
    readonly predicted: number | null
    readonly safe: number | null
  }
}

/** A held-out film's predictions, calibrated and raw, its confidence and
 * safe score, and its Nota, all from 1 to 10. */
interface PredictedPair {
  readonly person: string
  readonly predicted: number
  readonly raw: number
  readonly confidence: number
  readonly safe: number
  readonly rating: number
}

/** `film`'s predicted rating for `person`, calibrated and raw, from 1 to
 * 10, with its confidence and safe score, or `null` when her taste
 * neighbours predict none. */
const predictedRating = (
  film: RecommendedFilm,
  person: string,
  weights: ConfidenceWeights,
): Omit<PredictedPair, 'person' | 'rating'> | null => {
  const prediction = film.predictedRating?.[person]
  return prediction === undefined
    ? null
    : {
        predicted: prediction.value,
        raw: prediction.raw,
        ...predictionConfidence(prediction, weights),
      }
}

/** A Nota (0,5 to 5) on the predicted rating's scale, the 1 to 10 of the
 * Cartaz's Já vi. */
const onTenScale = (rating: number): number => 2 * rating

const meanError = (
  pairs: ReadonlyArray<PredictedPair>,
  of: (pair: PredictedPair) => number,
): number | null =>
  pairs.length
    ? pairs.reduce((sum, pair) => sum + Math.abs(of(pair) - pair.rating), 0) /
      pairs.length
    : null

/** The share of pairs of one Pessoa's films with different Notas that
 * `key` puts in the Notas' order, a tie counting half; null with none. */
const inOrder = (
  pairs: ReadonlyArray<PredictedPair>,
  key: (pair: PredictedPair) => number,
): number | null => {
  let compared = 0
  let agreed = 0
  for (const [i, a] of pairs.entries())
    for (const b of pairs.slice(i + 1)) {
      if (a.person !== b.person || a.rating === b.rating) continue
      compared += 1
      const order = (key(a) - key(b)) * (a.rating - b.rating)
      agreed += order > 0 ? 1 : order === 0 ? 0.5 : 0
    }
  return compared ? agreed / compared : null
}

const share = (
  pairs: ReadonlyArray<PredictedPair>,
  of: (pair: PredictedPair) => number,
): number => pairs.reduce((sum, pair) => sum + of(pair), 0) / pairs.length

/** The error over the held-out films, calibrated and raw, and how the
 * confidence and the safe score did. */
const predictedRatingError = (
  pairs: ReadonlyArray<PredictedPair>,
  weights: ConfidenceWeights,
): PredictedRatingError => ({
  films: pairs.length,
  meanAbsoluteError: meanError(pairs, (pair) => pair.predicted),
  rawMeanAbsoluteError: meanError(pairs, (pair) => pair.raw),
  ...(pairs.length > 0 && {
    confidence: {
      mean: share(pairs, (pair) => pair.confidence),
      withinMargin: share(pairs, (pair) =>
        Math.abs(pair.predicted - pair.rating) <= weights.margin ? 1 : 0,
      ),
      pairsInOrder: {
        predicted: inOrder(pairs, (pair) => pair.predicted),
        safe: inOrder(pairs, (pair) => pair.safe),
      },
    },
  }),
})

// The Recommendation run with only the Facts known before the cut (`avaliacao/offline.py`).
//
// TEMP views shadow the main tables on the evaluation's own read-only connection: an unqualified `notas` in the
// ranking's SQL reads the TEMP view, which keeps each measured Pessoa's Facts before her cut, minus the films held
// out, plus the training ratings of the MovieLens sample. The database file is never written.

/** The tables cut per Pessoa, with the column that names the film. */
const CUT_TABLES = [
  ['notas', 'filme_id'],
  ['ja_visto', 'filme_id'],
  ['declarados', 'alvo'],
  ['relatos', 'alvo'],
  ['vetos', 'alvo'],
] as const

/** `preparar`: the TEMP tables and views. */
const prepareOffline = (
  db: Connection,
  people: ReadonlyArray<MeasuredPerson>,
  sample: ReadonlyArray<MeasuredPerson>,
): Effect.Effect<void, SqliteError> =>
  Effect.gen(function* () {
    yield* db.exec(`
      CREATE TEMP TABLE cortes (pessoa TEXT PRIMARY KEY, data TEXT);
      CREATE TEMP TABLE retidos (pessoa TEXT, filme_id TEXT, PRIMARY KEY (pessoa, filme_id));
    `)
    for (const p of people)
      yield* db.run('INSERT INTO cortes VALUES (?, ?)', p.person, p.cut)
    for (const p of people)
      for (const film of p.heldOut)
        yield* db.run('INSERT INTO retidos VALUES (?, ?)', p.person, film)
    yield* db.exec(`
      CREATE TEMP TABLE treino_movielens AS SELECT * FROM main.notas WHERE 0;
      CREATE INDEX temp.treino_por_pessoa ON treino_movielens(pessoa, filme_id);
    `)
    for (const measured of sample)
      for (const rating of measured.training)
        yield* db.run(
          `INSERT INTO treino_movielens (fato_id, pessoa, filme_id, nota, data, fonte, tipo, par_a_par)
           VALUES (?, ?, ?, ?, ?, ?, 'nota', 0)`,
          ...rating,
        )
    for (const [table, target] of CUT_TABLES) {
      const movielens =
        table === 'notas' ? 'UNION ALL SELECT * FROM treino_movielens' : ''
      yield* db.exec(`
        CREATE TEMP VIEW ${table} AS
        SELECT f.* FROM main.${table} f
        JOIN cortes c ON c.pessoa = f.pessoa
        WHERE f.data < c.data AND NOT EXISTS (
            SELECT 1 FROM retidos r WHERE r.pessoa = f.pessoa AND r.filme_id = f.${target}
        )
        ${movielens}
      `)
    }
    // A view of the main schema reads the main tables, past the TEMP views
    // above: each one that reads a cut table is shadowed by a TEMP copy.
    const view = yield* db.get(
      "SELECT sql FROM main.sqlite_schema WHERE name = 'notas_vigentes'",
    )
    yield* db.exec(
      text(view!, 'sql').replace('CREATE VIEW', 'CREATE TEMP TABLE'),
    )
    const seen = yield* db.get(
      "SELECT sql FROM main.sqlite_schema WHERE name = 'ja_vistos'",
    )
    yield* db.exec(
      text(seen!, 'sql').replace('CREATE VIEW', 'CREATE TEMP VIEW'),
    )
    yield* db.exec(
      'CREATE INDEX temp.vigentes_por_pessoa ON notas_vigentes(pessoa, filme_id)',
    )
  })

/** What one sample measured (`Medidas`, EN keys of the output). */
export interface Measures {
  readonly people: number
  readonly retrieved: number
  readonly heldOut4Plus: number
  readonly withEvidence: number
  readonly filmsTop5: number
  readonly recall50: number | null
  readonly coverageTop5: number | null
  /** Força calibration on the held-out films (#171). */
  readonly calibration: Calibration
  /** Predicted rating against the held-out Nota (#171; absent until
   * #174). */
  readonly predictedRatingError: PredictedRatingError
  /** Mean similarity of the pairs in each top 5, over the lists (#171);
   * lower is more diverse. */
  readonly similarityTop5: number | null
}

interface MeasureOptions {
  /** Keeps each Pessoa's calibration. */
  readonly perPerson: boolean
  readonly similarity: ListSimilarity
}

/** `_sustentado`: a film with strong or moderate Evidence; the IMDb rating
 * line (#56) backs nothing. */
const backed = (film: RecommendedFilm): boolean =>
  [film.filmLines, ...Object.values(film.evidence)].some((lines) =>
    lines.some(
      (e) =>
        e.kind !== 'guess' &&
        (e.strength === 'strong' || e.strength === 'moderate') &&
        !(e.factId ?? '').startsWith(`${IMDB_RATING_TABLE}:`),
    ),
  )

/** The selection narrowed to the held-out films with a Nota that are still
 * Candidates, most votes first as in `prepareSelection`. It walks only
 * those films: the Catálogo is large, and this runs for every Pessoa of
 * every set of the grid. */
const heldOutSelection = (
  selection: CandidateSelection,
  rated: ReadonlyMap<string, number>,
): CandidateSelection => {
  const films = new Map(
    [...rated.keys()].flatMap((id) => {
      const film = selection.films.get(id)
      return film ? [[id, film] as const] : []
    }),
  )
  return {
    films,
    popular: [...films.values()]
      .sort((a, b) => compareTuple([-a.votes, a.id], [-b.votes, b.id]))
      .map((film) => film.id),
  }
}

/** What `measure` adds up over the Pessoas. */
interface Tally {
  measured: number
  retrieved: number
  heldOut4Plus: number
  withEvidence: number
  filmsTop5: number
  readonly scored: Scored[]
  readonly predicted: PredictedPair[]
  readonly similarities: Array<number | null>
}

/** The held-out films as the ranking scored them: each one's Força bucket
 * and whether it was a hit, and its predicted rating. */
const scoreHeldOut = (
  tally: Tally,
  person: MeasuredPerson,
  films: ReadonlyArray<RecommendedFilm>,
  confidence: ConfidenceWeights,
): void => {
  for (const film of films) {
    const rating = person.heldOutRatings.get(film.id)!
    tally.scored.push({
      person: person.person,
      bucket: bucketOf(film, person.person),
      hit: rating >= HIGH_RATING,
    })
    const prediction = predictedRating(film, person.person, confidence)
    if (prediction !== null)
      tally.predicted.push({
        ...prediction,
        person: person.person,
        rating: onTenScale(rating),
      })
  }
}

const emptyTally = (): Tally => ({
  measured: 0,
  retrieved: 0,
  heldOut4Plus: 0,
  withEvidence: 0,
  filmsTop5: 0,
  scored: [],
  predicted: [],
  similarities: [],
})

/** Adds one Pessoa's top 50 (and its top 5) to the tally. */
const countTop = (
  tally: Tally,
  person: MeasuredPerson,
  films: ReadonlyArray<RecommendedFilm>,
): void => {
  const top = films.slice(0, 5)
  tally.measured += 1
  tally.retrieved += films.filter((film) => person.targets.has(film.id)).length
  tally.heldOut4Plus += person.targets.size
  tally.withEvidence += top.filter(backed).length
  tally.filmsTop5 += top.length
}

const measuresOf = (
  tally: Tally,
  perPerson: boolean,
  confidence: ConfidenceWeights,
): Measures => {
  const { retrieved, heldOut4Plus, withEvidence, filmsTop5 } = tally
  return {
    people: tally.measured,
    retrieved,
    heldOut4Plus,
    withEvidence,
    filmsTop5,
    recall50: heldOut4Plus ? retrieved / heldOut4Plus : null,
    coverageTop5: filmsTop5 ? withEvidence / filmsTop5 : null,
    calibration: calibration(tally.scored, perPerson),
    predictedRatingError: predictedRatingError(tally.predicted, confidence),
    similarityTop5: meanSimilarity(tally.similarities),
  }
}

/** `ranking` of one Pessoa on the day of her cut, with these weights; its
 * warnings are not the evaluation's (Python's were a list of its own). */
const onTheCut = <A, E, R>(
  person: MeasuredPerson,
  weights: Weights,
  ranking: (attendees: RankOptions['attendees']) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const run = yield* Run
    return yield* ranking([person.person]).pipe(
      Effect.provideService(Environment, { ...env, weights }),
      Effect.provideService(Run, {
        ...run,
        today: person.cut,
        warn: () => Effect.void,
      }),
    )
  })

/** What each signal adds, by sample, and the MovieLens sample's totals with
 * every signal. */
export interface SignalEvaluation {
  readonly movielens: ReadonlyArray<SignalResult>
  readonly people: ReadonlyArray<SignalResult>
  readonly whole: {
    readonly retrieved: number
    readonly filmsTop5: number
    readonly withEvidence: number
  }
}

/** The strongest Força in favour among a film's Evidence, by its place in
 * the Forças; -1 with none. */
const strengthInFavour =
  (weights: Weights) =>
  (evidence: MeasuredFilm['evidence']): number =>
    Math.max(
      -1,
      ...evidence
        .filter((e) => e.kind !== 'guess' && contribution(e, weights) > 0)
        .map((e) => strengthSTRENGTHS.indexOf(e.strength)),
    )

/** Each signal taken out alone, over each sample (#3822). */
const measureSignals = <R>(
  db: Connection,
  weights: Weights,
  measured: Readonly<
    Record<'people' | 'sample', ReadonlyArray<MeasuredPerson>>
  >,
  selection: CandidateSelection,
  options: {
    readonly advance: Effect.Effect<void, never, R>
    readonly similarity: ListSimilarity
    readonly sets: SignalSets | undefined
  },
) => {
  const over = (people: ReadonlyArray<MeasuredPerson>) =>
    Effect.gen(function* () {
      const tally = signalTally(strengthInFavour(weights), options.sets)
      for (const person of people) {
        const orders = yield* onTheCut(person, weights, (attendees) =>
          signalOrders(db, { attendees, count: 50, selection }),
        )
        yield* tally.add(person, orders, options.similarity)
        yield* options.advance
      }
      return tally.result()
    })
  return Effect.gen(function* () {
    const { signals: movielens, whole } = yield* over(measured.sample)
    const { signals: people } = yield* over(measured.people)
    return { movielens, people, whole } satisfies SignalEvaluation
  })
}

/** `medir`: each Pessoa's top 50 on the day of her cut, with `weights`,
 * and the films she held out, scored on that same day; `advance` runs after
 * each Pessoa. */
const measure = <R>(
  db: Connection,
  weights: Weights,
  people: ReadonlyArray<MeasuredPerson>,
  selection: CandidateSelection,
  advance: Effect.Effect<void, never, R>,
  options: MeasureOptions,
): Effect.Effect<
  Measures,
  EngineError | SqliteError,
  EngineServices | Run | R
> =>
  Effect.gen(function* () {
    const tally = emptyTally()
    for (const person of people) {
      const ranked = (count: number, among: CandidateSelection) =>
        onTheCut(person, weights, (attendees) =>
          rank(db, { attendees, count, selection: among }),
        ).pipe(Effect.map((recommendation) => recommendation.films))
      const films = yield* ranked(50, selection)
      const heldOut = heldOutSelection(selection, person.heldOutRatings)
      if (heldOut.films.size > 0)
        scoreHeldOut(
          tally,
          person,
          yield* ranked(heldOut.films.size, heldOut),
          weights.prediction_confidence,
        )
      const top = films.slice(0, 5)
      tally.similarities.push(
        yield* options.similarity(top.map((film) => film.id)),
      )
      countTop(tally, person, films)
      yield* advance
    }
    return measuresOf(tally, options.perPerson, weights.prediction_confidence)
  })

// `avaliar` (`avaliacao/__init__.py`): measures the Recommendation offline and reads the Feedback of the latest
// Sessions, then writes a dated report.
//
// Everything is read on one read-only connection inside one transaction, so the Feedback, the diaries and the cut
// see the same database. The TEMP tables and views of the cut live and die with that connection: nothing is written
// to the database, and no Session is opened.

/** A progress event, as `avaliar --progresso` wrote it on stderr (in English
 * keys, ADR 0002). */
export interface EvaluationProgress {
  readonly progress: number
  readonly total: 100
  readonly message: string
}

export interface EvaluateRequest {
  /** Also tries the weight grid (`--grade`). */
  readonly grid?: boolean
  /** Also takes each signal out alone and says what it adds (#3822), or the signals of each set together (#3823). */
  readonly signals?: boolean | SignalSets
  /** Draws other MovieLens users, to check a signal close to its margin
   * (#3822): a positive integer, `SEED` when left out. */
  readonly seed?: number
  /** Called with each progress event (`--progresso`; the MCP's progress
   * notifications). */
  readonly onProgress?: (event: EvaluationProgress) => Effect.Effect<void>
}

/** `onProgress` from a plain callback, for an edge that writes no Effect
 * code (the web app's live progress, `pnpm catalog:update`). */
export const progressTo =
  <Event = EvaluationProgress>(listen: (event: Event) => void) =>
  (event: Event): Effect.Effect<void> =>
    Effect.sync(() => listen(event))

/** Where `evaluate` writes its reports (`FILMES_AVALIACOES`), or
 * `missing_config`: an edge asks before a run, since `evaluate` asks only
 * after measuring. */
export const evaluationsFolder: Effect.Effect<
  string,
  EngineError,
  Environment
> = Effect.gen(function* () {
  return yield* (yield* Environment).path('evaluations')
})

/** The Feedback of the latest Sessions (`online`). */
export interface OnlineMeasures {
  readonly sessions: number
  readonly withFilm: number
  readonly chosenTop5: number
  readonly rateTop5: number | null
  readonly reactions: number
  readonly meanReaction: number | null
  /** Satisfaction and disagreement over the same Sessions (#171). */
  readonly satisfaction: Satisfaction
}

/** `avaliar`'s result, in English keys (ADR 0002). */
export interface Evaluation {
  readonly date: string
  readonly offline: OfflineResult
  readonly online: OnlineMeasures
  readonly priority: 'online' | 'offline'
  /** The weights as configured (camelCase keys, as the output echoes
   * them). */
  readonly weights: ReportValue
  readonly versions: Readonly<Record<string, unknown>>
  readonly warnings: ReadonlyArray<string>
  readonly movielensSample: { readonly seed: number; readonly users: number }
  readonly grid?: {
    readonly values: ReportValue
    readonly combinations: number
    readonly best: ReportValue
  }
  readonly signals?: SignalEvaluation
  readonly file: string
}

/** Sessions in the online window. */
const WINDOW = 10

const camelCase = (name: string) =>
  name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

/** A value with every key camelCased, as the output gives config keys. */
const camelKeys = (value: unknown): ReportValue => {
  if (Array.isArray(value)) return value.map(camelKeys)
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [camelCase(k), camelKeys(v)]),
    )
  return value as ReportValue
}

/** The grid's sections keep their flat names (`path.weight`); the keys
 * inside are camelCased. */
const gridSections = (
  sections: Readonly<Record<string, unknown>>,
): ReportValue =>
  Object.fromEntries(
    Object.entries(sections).map(([name, keys]) => [name, camelKeys(keys)]),
  )

const spaceToJson = (space: GridSpace): ReportValue =>
  gridSections(
    Object.fromEntries(
      Object.entries(space).map(([section, values]) => [
        section,
        Object.fromEntries(values),
      ]),
    ),
  )

const entryToJson = (entry: GridEntry): ReportValue => ({
  weights: gridSections(entry.weights),
  recall50: entry.recall50,
  coverageTop5: entry.coverageTop5,
  offline: entry.offline as unknown as ReportValue,
})

/** `_online`: the 10 latest Sessions with Feedback. "Não vimos nada" stays
 * in the window of 10 but out of the rate's denominator. */
const online = (db: Connection): Effect.Effect<OnlineMeasures, SqliteError> =>
  Effect.gen(function* () {
    const rows = (yield* db.all(`
      SELECT id, data, escolhido, escolhido_na_recomendacao FROM sessoes WHERE feedback_em IS NOT NULL
      ORDER BY id
    `)).map((row) => ({
      id: text(row, 'id'),
      date: text(row, 'data'),
      chosen: textOrNull(row, 'escolhido'),
      chosenPosition: numOrNull(row, 'escolhido_na_recomendacao'),
    }))
    // `sorted(..., key=ordem, reverse=True)`: stable, so equal keys keep
    // their order.
    const sessions = rows
      .map((row) => ({ row, key: sessionOrder(row) }))
      .sort((a, b) => compareTuple([...b.key], [...a.key]))
      .slice(0, WINDOW)
      .map(({ row }) => row)
    const withFilm = sessions.filter((s) => s.chosen !== null).length
    const chosenTop5 = sessions.filter(
      (s) => 1 <= (s.chosenPosition ?? 0) && (s.chosenPosition ?? 0) <= 5,
    ).length
    const reactions = yield* db.get(
      `SELECT avg(valor) AS media, count(*) AS reacoes FROM reacoes WHERE sessao IN (${sessions.map(() => '?').join(',')})`,
      ...sessions.map((s) => s.id),
    )
    return {
      sessions: sessions.length,
      withFilm,
      chosenTop5,
      rateTop5: withFilm ? chosenTop5 / withFilm : null,
      reactions: num(reactions!, 'reacoes'),
      meanReaction: numOrNull(reactions!, 'media'),
      satisfaction: yield* satisfaction(
        db,
        sessions.map((s) => s.id),
      ),
    }
  })

const MEASURE_FROM = 35
const MEASURE_SPAN = 60
const NOTIFY_EVERY_MS = 5_000

/** The measures' progress: a notice at each new whole percent, or after
 * `NOTIFY_EVERY_MS` without one. */
const makeTicker = (total: number, progress: Progress) =>
  Effect.gen(function* () {
    let done = 0
    let percent = MEASURE_FROM
    let lastNotice = yield* Clock.currentTimeMillis
    const ticker: { message: string; readonly advance: Effect.Effect<void> } = {
      message: 'Medindo o quanto a lista acerta',
      advance: Effect.gen(function* () {
        done += 1
        const now = MEASURE_FROM + (MEASURE_SPAN * done) / total
        const clock = yield* Clock.currentTimeMillis
        if (
          Math.trunc(now) > Math.trunc(percent) ||
          clock - lastNotice >= NOTIFY_EVERY_MS
        ) {
          percent = now
          lastNotice = clock
          yield* progress(now, ticker.message)
        }
      }),
    }
    yield* progress(percent, ticker.message)
    return ticker
  })

/** `env`, with each config file read once for the whole run, as the weights
 * already are: a ranking reads several of them, and the grid ranks every
 * measured Pessoa for each of its hundreds of weight sets. A failed read is
 * not kept. */
const readingConfigOnce = (env: EnvironmentShape): EnvironmentShape => {
  const read = new Map<string, Map<unknown, unknown>>()
  return {
    ...env,
    readConfig: (name, schema) =>
      Effect.suspend(() => {
        const bySchema = read.get(name) ?? new Map<unknown, unknown>()
        read.set(name, bySchema)
        return bySchema.has(schema)
          ? Effect.succeed(bySchema.get(schema) as (typeof schema)['Type'])
          : env
              .readConfig(name, schema)
              .pipe(
                Effect.tap((value) =>
                  Effect.sync(() => void bySchema.set(schema, value)),
                ),
              )
      }),
  }
}

/** `_medir`: the current weights, then (with the grid) every combination. */
const measureAll = (
  db: Connection,
  weights: Weights,
  people: ReadonlyArray<MeasuredPerson>,
  sample: ReadonlyArray<MeasuredPerson>,
  tries: {
    readonly grid: boolean
    readonly signals: boolean | SignalSets
  },
  progress: Progress,
): Effect.Effect<
  {
    readonly current: OfflineResult
    readonly grid: Evaluation['grid'] | null
    readonly signals: SignalEvaluation | null
  },
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const count = people.length + sample.length
    const selection = yield* prepareSelection(db, weights)
    const similarity = listSimilarity(db, weights.similar, weights.model_tags)
    const space = tries.grid ? gridSpace(weights) : null
    const configs = space && count ? combinations(weights, space) : []
    const total =
      count *
      (1 +
        Number(tries.signals !== false) +
        configs.filter((c) => !sameWeights(c, weights)).length)
    const ticker = yield* makeTicker(total, progress)
    const advance = ticker.advance

    const env = readingConfigOnce(yield* Environment)
    const measureWith = (config: Weights) =>
      Effect.gen(function* () {
        return {
          people: yield* measure(db, config, people, selection, advance, {
            perPerson: true,
            similarity,
          }),
          movielens: yield* measure(db, config, sample, selection, advance, {
            perPerson: false,
            similarity,
          }),
        }
      }).pipe(Effect.provideService(Environment, env))

    const current = yield* measureWith(weights)
    if (tries.signals) ticker.message = 'Medindo sem cada sinal'
    const signals = tries.signals
      ? yield* measureSignals(db, weights, { people, sample }, selection, {
          advance,
          similarity,
          sets: tries.signals === true ? undefined : tries.signals,
        }).pipe(Effect.provideService(Environment, env))
      : null
    if (space === null) return { current, grid: null, signals }
    ticker.message = 'Comparando as combinações de pesos'
    const results: Array<readonly [Weights, OfflineResult]> = []
    for (const config of configs)
      results.push([
        config,
        sameWeights(config, weights) ? current : yield* measureWith(config),
      ])
    return {
      current,
      signals,
      grid: {
        values: spaceToJson(space),
        combinations: configs.length,
        best: best(weights, results).map(entryToJson),
      },
    }
  })

/** Every measure, inside the run's one read transaction. */
const measureInRead = (
  db: Connection,
  options: {
    readonly weights: Weights
    readonly today: string
    readonly movielensFolder: string
    readonly manifest: string
    readonly grid: boolean
    readonly signals: boolean | SignalSets
    readonly seed: number
    readonly progress: Progress
  },
) =>
  Effect.gen(function* () {
    const { movielensFolder, progress } = options
    yield* db.exec('BEGIN')
    const onlineMeasures = yield* online(db)
    const people = yield* measuredPeople(db, options.today)
    yield* progress(10, 'Sorteando a amostra do MovieLens')
    const sample = yield* readSample(
      movielensFolder,
      options.manifest,
      options.seed,
      progress,
    )
    const sampled = sample?.measured ?? []
    yield* prepareOffline(db, people, sampled)
    if (sample) {
      yield* progress(20, 'Calculando vizinhos sem os usuários sorteados')
      yield* prepareSample(db, movielensFolder, sample, progress)
    }
    const result = yield* measureAll(
      db,
      options.weights,
      people,
      sampled,
      options,
      progress,
    )
    return { onlineMeasures, sample, ...result }
  })

/** What the report warns of: the MovieLens sample missing or short, and a
 * Força that does not rise. */
const warningsOf = (sample: Sample | null, current: OfflineResult) => {
  const warnings: string[] = []
  if (sample === null)
    warnings.push(
      'A amostra offline do MovieLens exige ml-32m/ratings.csv e ml-32m/links.csv no Catálogo.',
    )
  else if (sample.users.size < SAMPLE_SIZE)
    warnings.push(
      `O MovieLens tinha só ${sample.users.size} usuários para sortear.`,
    )
  for (const [name, measures] of [
    ['Pessoas', current.people],
    ['MovieLens', current.movielens],
  ] as const)
    if (measures.calibration.overall.rises === false)
      warnings.push(
        `Na amostra ${name}, a Força não sobe de fraca para forte: uma Força acerta menos que outra mais fraca.`,
      )
  return warnings
}

const progressOf =
  ({ onProgress }: EvaluateRequest): Progress =>
  (progress, message) =>
    onProgress ? onProgress({ progress, total: 100, message }) : Effect.void

/** Writes the report in the evaluations folder and gives its path. */
const writtenReport = (result: Omit<Evaluation, 'file'>) =>
  Effect.gen(function* () {
    const env = yield* Environment
    const folder = yield* env.path('evaluations')
    const { grid } = result
    return yield* Effect.sync(() =>
      writeReport(folder, {
        ...result,
        versions: result.versions as ReportValue,
        ...(grid
          ? { grid: { combinations: grid.combinations, best: grid.best } }
          : {}),
      }),
    )
  })

/** `avaliar`. */
export const evaluate = (
  request: EvaluateRequest = {},
): Effect.Effect<Evaluation, EngineError | SqliteError, EngineServices | Run> =>
  Effect.gen(function* () {
    const env = yield* Environment
    const sqlite = yield* Sqlite
    const run = yield* Run
    const progress = progressOf(request)
    const seed = request.seed ?? SEED
    yield* progress(0, 'Lendo o Feedback e os diários')
    const catalog = yield* env.path('catalog')
    const manifest = yield* env.path('versions')
    const movielensFolder = join(catalog, 'ml-32m')
    // One read transaction for the whole run (never committed: `close` rolls
    // it back), from the first SELECT on, so every measure sees one state of
    // the database. In WAL mode it blocks no writer; it only keeps the `-wal`
    // from being checkpointed past it, so the `-wal` grows until it ends.
    const { onlineMeasures, sample, current, grid, signals } =
      yield* sqlite.read(
        (db) =>
          measureInRead(db, {
            weights: env.weights,
            today: run.today,
            movielensFolder,
            manifest,
            grid: request.grid ?? false,
            signals: request.signals ?? false,
            seed,
            progress,
          }),
        // The cut's TEMP tables die with a connection of its own.
        { temporary: true },
      )

    yield* progress(96, 'Gravando o relatório')
    const result = {
      date: run.today,
      offline: current,
      online: onlineMeasures,
      priority:
        onlineMeasures.sessions >= WINDOW
          ? ('online' as const)
          : ('offline' as const),
      weights: camelKeys(env.weights),
      versions: dataVersions(catalog, manifest),
      warnings: warningsOf(sample, current),
      movielensSample: { seed, users: sample ? sample.users.size : 0 },
      ...(grid ? { grid } : {}),
      ...(signals ? { signals } : {}),
    }
    const file = yield* writtenReport(result)
    yield* progress(100, 'Relatório gravado')
    return { ...result, file }
  })
