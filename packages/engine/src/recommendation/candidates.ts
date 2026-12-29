import { type TitleNames } from '../catalog/title-names.ts'
import { type SecondTitle, namesFor } from '../catalog/title.ts'
import { Array as Arr, Effect, Schema } from 'effect'
import {
  compareTuple,
  pyRound,
  casefold,
  pyStrip,
  pySum,
} from '../compat/text.ts'
import {
  type SeedRankingWeights,
  type Weights,
  engineError,
  type EngineError,
  Environment,
} from '../runtime/EngineError.ts'
import { num, text } from '../sqlite/row.ts'
import { type Connection, type SqliteError, Sqlite } from '../sqlite/Sqlite.ts'
import { isShownSql } from '../catalog/shown-entry.ts'
import {
  MIN_TASTE_RATERS,
  makeEvidence,
  type Evidence,
  guessStrength,
  ratingPercentile,
} from '../evidence/ruler.ts'
import { AccountAccess, ownerOf, Run, cachedRead } from '../runtime/Run.ts'
import { giveTurn } from '../runtime/RankingTurns.ts'
import { RestartStore } from '../runtime/RestartStore.ts'
import { createHash } from 'node:crypto'
import type { BetRecord } from '../sessions/votes.ts'
import { NEUTRAL_UTILITY, type Round } from './preferences.ts'
import { RECENT_SWAPS_TABLE, TASTE_NEIGHBORS_TABLE } from './signals/index.ts'
import { animeOf, animeSql } from '../catalog/title-kind.ts'
import { resolvePanel } from './programs.ts'
import { resolvePerson } from '../people/people.ts'
import {
  ratingsInForce,
  readRatingScale,
  type FactReader,
} from '../people/facts.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  onHerScale,
  predict,
  roundRaters,
  type Rater,
  type RoundRaters,
  measure,
  pairValue,
} from './similarity.ts'
import type { ClassIndRating } from '../catalog/credits.ts'
import { allowedTitles } from '../households/child-limit.ts'
import { seeAttendeeOptions } from '../sessions/directory.ts'
import { applyVetoes } from './vetoes.ts'
import type { DataStore } from '../data/DataStore.ts'

// Candidatos [candidates]: the Catálogo's titles of one kind (films, or Séries de TV since #512) with enough IMDb
// votes and a high enough IMDb rating (`recomendacao/candidatos.py`). Vetos and Restrições remove films from here,
// before any ordering.

/** A row of `filmes`, the derived database's Portuguese columns. */
const FilmRow = Schema.Struct({
  id: Schema.String,
  titulo: Schema.String,
  titulo_original: Schema.optional(Schema.NullOr(Schema.String)),
  titulo_br: Schema.optional(Schema.NullOr(Schema.String)),
  titulo_en: Schema.optional(Schema.NullOr(Schema.String)),
  titulo_romaji: Schema.optional(Schema.NullOr(Schema.String)),
  ano: Schema.NullOr(Schema.Int),
  duracao_min: Schema.NullOr(Schema.Int),
  votos: Schema.Int,
  nota_imdb: Schema.NullOr(Schema.Finite),
  data_imdb: Schema.NullOr(Schema.String),
  data_votos_imdb: Schema.NullOr(Schema.String),
  kind: Schema.Literals(['film', 'show']),
  /** `animeSql`: 0 or 1. */
  anime: Schema.Int,
})

/** What a Título [title] is: a film or a Série de TV [show]. */
export type TitleKind = typeof FilmRow.Type.kind

export interface Candidate {
  /** The IMDb tconst. */
  readonly id: string
  /** Its names, for `namesFor` (`catalog/title.ts`) to say the ones the reader
   * chose: the Candidates are kept for everyone. */
  readonly brTitle: string | null
  readonly originalTitle: string
  readonly englishTitle: string | null
  readonly romajiTitle: string | null
  readonly year: number | null
  /** A show's is its episodes' (#512): the IMDb runtime of the show, else
   * the median of its episodes'. */
  readonly runtimeMinutes: number | null
  /** IMDb numVotes. */
  readonly votes: number
  readonly imdbRating: number | null
  readonly imdbDate: string | null
  readonly imdbVotesDate: string | null
  readonly kind: TitleKind
  /** Only on an anime (#3188). */
  readonly anime?: true
}

const decodeFilms = Schema.decodeUnknownEffect(Schema.Array(FilmRow))
const decodeFilm = Schema.decodeUnknownEffect(FilmRow)

/** The Candidates of one kind (films when absent; a list never mixes
 * them, #512), by id in id order. A title with no IMDb rating is not cut by
 * the rating; in the real Catálogo every one has one. Read from the
 * Catálogo alone, so once per database file (`Connection.memo`, #1059):
 * every Recomendação and Quem já viu? starts here. */
export const chooseCandidates = (
  db: Connection,
  weights: Pick<Weights, 'catalog'>,
  kind: TitleKind = 'film',
): Effect.Effect<ReadonlyMap<string, Candidate>, SqliteError> =>
  db.memo(
    `candidates:${kind}:${weights.catalog.min_votes}:${weights.catalog.min_imdb_rating}`,
    readCandidates(db, weights, kind),
    // The runtime of a Série de TV comes from its episodes.
    'untilJoin',
  )

const readCandidates = (
  db: Connection,
  weights: Pick<Weights, 'catalog'>,
  kind: TitleKind,
): Effect.Effect<ReadonlyMap<string, Candidate>, SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* Effect.orDie(
      decodeFilms(
        yield* db.all(
          `SELECT *, ${animeSql('filmes')} FROM filmes WHERE kind = ? AND votos >= ?
           AND (nota_imdb IS NULL OR nota_imdb >= ?)
           AND ${isShownSql('id')} ORDER BY id`,
          kind,
          weights.catalog.min_votes,
          weights.catalog.min_imdb_rating,
        ),
      ),
    )
    return new Map(
      (yield* withEpisodeRuntimes(db, rows)).map((row): [string, Candidate] => [
        row.id,
        toCandidate(row),
      ]),
    )
  })

/** How many shows' episodes are read before the event loop gets a turn: with
 * a cold disk, those of every show took a second (#2632). */
const SHOWS_PER_TURN = 100

/** `rows`, each Série de TV the IMDb gives no runtime for with the median
 * of its episodes' runtimes (#512), when they have one. */
const withEpisodeRuntimes = (
  db: Connection,
  rows: ReadonlyArray<typeof FilmRow.Type>,
): Effect.Effect<ReadonlyArray<typeof FilmRow.Type>, SqliteError> =>
  Effect.gen(function* () {
    const without = rows.filter(
      (row) => row.kind === 'show' && row.duracao_min === null,
    )
    if (without.length === 0) return rows
    const byShow = new Map<string, number>()
    for (const shows of Arr.chunksOf(without, SHOWS_PER_TURN)) {
      yield* giveTurn
      const episodes = yield* db.allAlone(
        `SELECT serie_id, duracao_min FROM episodios
         WHERE duracao_min IS NOT NULL
           AND serie_id IN (SELECT value FROM json_each(?))
         ORDER BY serie_id, duracao_min`,
        JSON.stringify(shows.map((row) => row.id)),
      )
      for (const [show, rows] of Map.groupBy(episodes, (row) =>
        text(row, 'serie_id'),
      ))
        byShow.set(show, median(rows.map((row) => num(row, 'duracao_min'))))
    }
    return rows.map((row) => {
      const minutes = byShow.get(row.id)
      return minutes === undefined || row.duracao_min !== null
        ? row
        : { ...row, duracao_min: minutes }
    })
  })

/** The middle of sorted `values`, the mean of the two middle ones rounded
 * when their count is even. */
const median = (values: ReadonlyArray<number>): number => {
  const middle = Math.floor(values.length / 2)
  return values.length % 2 === 1
    ? (values[middle] ?? 0)
    : Math.round(((values[middle - 1] ?? 0) + (values[middle] ?? 0)) / 2)
}

const toCandidate = (row: typeof FilmRow.Type): Candidate => {
  return {
    id: row.id,
    brTitle: row.titulo_br ?? null,
    originalTitle: row.titulo_original ?? row.titulo,
    englishTitle: row.titulo_en ?? null,
    romajiTitle: row.titulo_romaji ?? null,
    year: row.ano,
    runtimeMinutes: row.duracao_min,
    votes: row.votos,
    imdbRating: row.nota_imdb,
    imdbDate: row.data_imdb,
    imdbVotesDate: row.data_votos_imdb,
    kind: row.kind,
    ...animeOf(row),
  }
}

export const catalogFilms = (db: Connection, ids: readonly string[]) =>
  Effect.gen(function* () {
    const rows = yield* Effect.orDie(
      decodeFilms(
        yield* db.all(
          `SELECT *, ${animeSql('filmes')} FROM filmes WHERE id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(ids),
        ),
      ),
    )
    return new Map(
      (yield* withEpisodeRuntimes(db, rows)).map((row) => [
        row.id,
        toCandidate(row),
      ]),
    )
  })

/** A film of the Catálogo by id, Candidate or not; undefined when it is
 * not there. */
export const catalogFilm = (
  db: Connection,
  id: string,
): Effect.Effect<Candidate | undefined, SqliteError> =>
  Effect.gen(function* () {
    const row = yield* db.get(
      `SELECT *, ${animeSql('filmes')} FROM filmes WHERE id = ?`,
      id,
    )
    if (row === undefined) return undefined
    const [film] = yield* withEpisodeRuntimes(db, [
      yield* Effect.orDie(decodeFilm(row)),
    ])
    return film === undefined ? undefined : toCandidate(film)
  })

/** Every title of the Catálogo, of both kinds, that some user of the
 * MovieLens taste sample rated: the only ones a Nota prevista can be
 * given to (#1703). Kept while the file is the same. */
export const sampleRatedTitles = (
  db: Connection,
): Effect.Effect<ReadonlyMap<string, Candidate>, SqliteError> =>
  db.memo(
    'sample-rated-titles',
    Effect.gen(function* () {
      const rows = yield* Effect.orDie(
        decodeFilms(
          yield* db.all(
            `SELECT *, ${animeSql('filmes')} FROM filmes
             WHERE id IN (SELECT DISTINCT filme_id FROM notas_gosto_movielens)
               AND ${isShownSql('id')}
             ORDER BY id`,
          ),
        ),
      )
      return new Map(
        (yield* withEpisodeRuntimes(db, rows)).map(
          (row): [string, Candidate] => [row.id, toCandidate(row)],
        ),
      )
    }),
    'untilJoin',
  )

/** The Candidates and their ids from the most voted, reused across the
 * rounds of `avaliar` (Python's `Selecao`). */
export interface CandidateSelection {
  readonly films: ReadonlyMap<string, Candidate>
  /** Most votes first; on a tie, by id. */
  readonly popular: ReadonlyArray<string>
}

export const prepareSelection = (
  db: Connection,
  weights: Pick<Weights, 'catalog'>,
): Effect.Effect<CandidateSelection, SqliteError> =>
  Effect.map(chooseCandidates(db, weights), (films) => ({
    films,
    popular: [...films.values()]
      .sort((a, b) => compareTuple([-a.votes, a.id], [-b.votes, b.id]))
      .map((film) => film.id),
  }))

// The confidence of the Nota prevista and its safe score (#1702).
//
// The taste neighbours who rated a film give its Nota prevista, the mean of their readings on her scale; how many
// they are (`raters`) and how much they agree (`deviation`, the standard deviation of those readings) say how sure
// it is. A few neighbours who happen to agree say less than many, so the deviation is pulled toward
// `prior_deviation`, as if `prior_raters` more neighbours had spread that much:
//
//   s² = (raters × deviation² + prior_raters × prior_deviation²)
//        / (raters + prior_raters)
//   standard error = s / √raters
//
// The confidence is the chance, under a normal error of that size, that her Nota lands within `margin` points of
// the prediction: erf(margin / (standard error × √2)). The safe score is the prediction minus `z` standard errors:
// "10 com 60% de confiança é pior que 8 com 100%" (the Dono, 2026-12-13). Explorar's Nota prevista order, the
// Lançamentos' and the Aposta shelf go by it; the Recomendação does not, since the neighbours' Evidence already
// reads raters and agreement.
//
// The standard error says how well the neighbours' mean is known, not where her own Nota falls: the Calibração's
// line misses her own Notas by `residual` (the root mean square, on her 1 to 10, of what it predicted for the films
// she rated), and that error stays with any number of neighbours. The error the confidence and the safe score read
// is both, √(standard error² + residual²) (#1723). Before, a calibration whose slope fell to 0 gave every film the
// same Nota prevista with no spread, and Explorar said "previsto 8,5 · 100%" on every card.
//
// One or two neighbours (#1793) say how far apart they are, which is no spread at all for one: below `MIN_TASTE_RATERS`, the
// deviation is read as at least `prior_deviation`, so their prediction is never as sure as the same agreement among many.
//
// Both read the deviation and the residual rounded to 2 places, as the Session keeps them, so a Cartaz read from a
// version says what the Recomendação said.

export type ConfidenceWeights = Weights['prediction_confidence']

/** What the confidence reads of a Nota prevista. */
interface ConfidenceInput {
  /** 1 to 10. */
  readonly value: number
  /** How many taste neighbours rated the film. */
  readonly raters: number
  /** The standard deviation of their readings on her scale, 1 to 10. */
  readonly deviation: number
  /** How far the Calibração misses her own Notas, 1 to 10; 0 (or absent,
   * a version kept before #1723) with no film to measure it on. */
  readonly residual?: number
}

export interface PredictionConfidence {
  /** The chance her Nota lands within `margin` of the prediction, 0 to 1,
   * rounded to 2 places. */
  readonly confidence: number
  /** The prediction minus `z` standard errors, rounded to 2 places. */
  readonly safe: number
}

/** The error function, Abramowitz and Stegun 7.1.26 (error below 1,5 ×
 * 10⁻⁷). */
const erf = (x: number): number => {
  const sign = x < 0 ? -1 : 1
  const a = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * a)
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  return sign * (1 - poly * Math.exp(-a * a))
}

const standardError = (
  { raters, deviation, residual = 0 }: ConfidenceInput,
  weights: ConfidenceWeights,
): number => {
  const { prior_raters, prior_deviation } = weights
  const read = pyRound(deviation, 2)
  const d = raters < MIN_TASTE_RATERS ? Math.max(read, prior_deviation) : read
  const r = pyRound(residual, 2)
  const variance =
    (raters * d * d + prior_raters * prior_deviation * prior_deviation) /
    (raters + prior_raters)
  return Math.sqrt(variance / raters + r * r)
}

/** How sure a Nota prevista is, and its safe score. */
export const predictionConfidence = (
  prediction: ConfidenceInput,
  weights: ConfidenceWeights,
): PredictionConfidence => {
  const error = standardError(prediction, weights)
  return {
    confidence: pyRound(
      error === 0 ? 1 : erf(weights.margin / (error * Math.SQRT2)),
      2,
    ),
    safe: pyRound(prediction.value - weights.z * error, 2),
  }
}

// Who is who in a request: a Pessoa's slug, name or nickname, or "dono" (`recomendacao/presentes.py`). The match
// ignores ASCII case, as SQLite's `COLLATE NOCASE`. "dono" is the request's Dono (`Owner`).

const slugOf = (row: { readonly [column: string]: unknown } | undefined) =>
  String(row?.['slug'])

const resolveOne = (
  db: Connection,
  name: string,
): Effect.Effect<string, EngineError | SqliteError> =>
  Effect.gen(function* () {
    if (casefold(name) === 'dono') {
      const owner = yield* ownerOf(db)
      if (owner === null) {
        return yield* engineError(
          'unknown_person',
          'nenhuma Pessoa tem dono: true no repo de dados',
        )
      }
      return owner
    }
    const access = yield* AccountAccess
    const found = yield* db.all(
      `SELECT slug FROM pessoas WHERE slug = ? COLLATE NOCASE OR nome = ? COLLATE NOCASE
       UNION SELECT pessoa FROM apelidos WHERE apelido = ? COLLATE NOCASE ORDER BY 1`,
      name,
      name,
      name,
    )
    // A Pessoa the Conta cannot see is not there for it (#516).
    const rows = found.filter(
      (row) => access === null || access.people.has(slugOf(row)),
    )
    const [first] = rows
    if (!first) {
      return yield* engineError(
        'unknown_person',
        `nenhuma Pessoa se chama '${name}'`,
      )
    }
    if (rows.length > 1) {
      const options = rows
        .map(slugOf)
        .sort((a, b) => compareTuple([a], [b]))
        .join(', ')
      return yield* engineError(
        'ambiguous_person',
        `'${name}' pode ser mais de uma Pessoa: ${options}`,
      )
    }
    return slugOf(first)
  })

/** The slugs of the named Pessoas, in the order named and each once. */
export const resolveAttendees = (
  db: Connection,
  names: ReadonlyArray<string>,
): Effect.Effect<ReadonlyArray<string>, EngineError | SqliteError> =>
  Effect.gen(function* () {
    const slugs: string[] = []
    for (const name of names) {
      const slug = yield* resolveOne(db, pyStrip(name))
      if (!slugs.includes(slug)) slugs.push(slug)
    }
    return slugs
  })

// The Aposta [bet] (#178): one place of the Recomendação, `[bet] position`, goes to a Candidate the Regra left out,
// with a good Nota prevista and little Evidence: what the taste neighbours like and nobody knows yet.
//
// Thompson sampling over the prediction's uncertainty: each Presente with a Nota prevista draws a Nota from
// Normal(value, deviation / √raters), and the film with the largest mean draw wins. A sure prediction draws its own
// value; an uncertain one sometimes beats a better sure one. The draws come from a hash of the seed (the Session
// id), the film and the Presente, so redoing a Session draws the same, and a film leaving does not change the
// others' draws.

export const CAUTIOUS_BET_REASON =
  'As últimas Apostas não agradaram, então esta precisou de uma nota prevista mais alta.'

export const cautiousBetLine = (filmId: string): Evidence =>
  makeEvidence({
    person: null,
    filmId,
    text: CAUTIOUS_BET_REASON,
    source: null,
    date: null,
    strength: guessStrength(),
    kind: 'guess',
    factId: null,
    base: 0,
    countsAsFact: false,
  })

/** What a Presente's Nota prevista says about a film, for the draw. */
export interface BetOdds {
  /** 1 to 10. */
  readonly value: number
  /** The standard deviation among the neighbours, 1 to 10. */
  readonly deviation: number
  /** How many neighbours rated it. */
  readonly raters: number
}

/** A film that may be the bet: the odds of each Presente with a Nota
 * prevista. */
export interface BetCandidate {
  readonly id: string
  readonly odds: ReadonlyMap<string, BetOdds>
}

const mean = (values: ReadonlyArray<number>): number =>
  pySum(values) / values.length

/** Two uniforms in (0, 1) from 48 bits each of the key's SHA-256. */
const uniforms = (key: string): readonly [number, number] => {
  const hash = createHash('sha256').update(key).digest()
  const unit = (offset: number) => (hash.readUIntBE(offset, 6) + 0.5) / 2 ** 48
  return [unit(0), unit(6)]
}

/** A standard normal draw for one film and Presente (Box–Muller). */
const normal = (seed: string, filmId: string, person: string): number => {
  const [u, v] = uniforms(`${seed}\u0000${filmId}\u0000${person}`)
  return standardNormal(u, v)
}

const standardNormal = (u: number, v: number): number =>
  Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)

/** The Presentes with history decide the group's bet (#525): each needs
 * a posterior mean of at least `min_success_rate`, and `stop_failures`
 * failures with no hit stop it. Presentes without history do not vote;
 * with nobody having history, the bet is offered. The floors move for
 * each Presente: up when her posterior mean has fallen below the prior
 * mean, down when it has risen. */
export const betPolicy = (
  attendees: ReadonlyArray<string>,
  records: ReadonlyMap<string, BetRecord>,
  weights: Weights['bet'],
) => {
  const floors = new Map<string, number>()
  const { prior_successes, prior_failures } = weights
  const priorMean = prior_successes / (prior_successes + prior_failures)
  let offer = true
  for (const person of attendees) {
    const record = records.get(person)
    if (record === undefined) continue
    const a = prior_successes + record.successes
    const posteriorMean = a / (a + prior_failures + record.failures)
    const floor = betFloor(posteriorMean, priorMean, weights)
    if (floor !== undefined) floors.set(person, floor)
    if (
      posteriorMean < weights.min_success_rate ||
      (record.hits === 0 && record.misses >= weights.stop_failures)
    )
      offer = false
  }
  return { offer, floors }
}

/** The Presente's own minimum Nota prevista, when her record moved it. */
const betFloor = (
  posteriorMean: number,
  priorMean: number,
  weights: Weights['bet'],
): number | undefined => {
  const { min_predicted, min_predicted_floor, max_predicted_increase } = weights
  if (posteriorMean < priorMean)
    return (
      min_predicted + max_predicted_increase * (1 - posteriorMean / priorMean)
    )
  if (posteriorMean > priorMean && min_predicted > min_predicted_floor)
    return Math.max(
      min_predicted_floor,
      min_predicted -
        (max_predicted_increase * (posteriorMean - priorMean)) /
          (1 - priorMean),
    )
  return undefined
}

/** Whether the candidate's mean Nota prevista reaches `minPredicted`,
 * with each Presente's floor from the Histórico de apostas. */
const reachesMinimum =
  (minPredicted: number, floors: ReadonlyMap<string, number>) =>
  (candidate: BetCandidate): boolean => {
    const odds = [...candidate.odds]
    if (odds.length === 0) return false
    const minimum = (person: string) => floors.get(person) ?? minPredicted
    // Relax the original group average by the minimums that went down.
    // A minimum that went up is still a requirement for that Presente.
    return (
      mean(odds.map(([, o]) => o.value)) >=
        minPredicted +
          mean(
            odds.map(([person]) => Math.min(0, minimum(person) - minPredicted)),
          ) &&
      odds.every(
        ([person, o]) =>
          minimum(person) <= minPredicted || o.value >= minimum(person),
      )
    )
  }

/** The films whose mean Nota prevista reaches `minPredicted`, by their
 * draw, the largest first; on a tie, by id. */
export const drawBets = (
  seed: string,
  candidates: ReadonlyArray<BetCandidate>,
  minPredicted: number,
  floors: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<string> =>
  candidates
    .filter(reachesMinimum(minPredicted, floors))
    .map((c) => ({
      id: c.id,
      draw: mean(
        [...c.odds].map(
          ([person, o]) =>
            o.value +
            (o.deviation / Math.sqrt(o.raters)) * normal(seed, c.id, person),
        ),
      ),
    }))
    .toSorted((a, b) => b.draw - a.draw || (a.id < b.id ? -1 : 1))
    .map((c) => c.id)

/** The best Apostas, for the Aposta shelf (#653): the films whose mean
 * Nota prevista reaches `minPredicted`, by the mean of its safe scores
 * (#1702: each prediction less its doubt), the highest first; on a tie,
 * by id. No draw. */
export const bestBets = (
  candidates: ReadonlyArray<BetCandidate>,
  minPredicted: number,
  confidence: ConfidenceWeights,
  floors: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<string> =>
  candidates
    .filter(reachesMinimum(minPredicted, floors))
    .map((c) => ({
      id: c.id,
      value: mean(
        [...c.odds].map(([, o]) => predictionConfidence(o, confidence).safe),
      ),
    }))
    .toSorted((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))
    .map((c) => c.id)

/** Little Evidence: no Presente saw the film, none has a utility below
 * the neutral one, and the Presentes have at most `max_facts` Facts on it
 * apart from the taste neighbours' own line. */
export const hasLittleEvidence = (
  evidence: ReadonlyArray<Evidence>,
  utilities: ReadonlyMap<string, number | null>,
  weights: Pick<Weights, 'bet'>,
): boolean => {
  if (evidence.some((e) => e.seen)) return false
  if ([...utilities.values()].some((u) => u !== null && u < NEUTRAL_UTILITY))
    return false
  const facts = evidence.filter(
    (e) =>
      e.kind !== 'guess' &&
      e.countsAsFact &&
      !e.factId?.startsWith(`${TASTE_NEIGHBORS_TABLE}:`),
  )
  return facts.length <= weights.bet.max_facts
}

/** The Aposta skips a film Trocado in a recent Session (#522): its film
 * lines carry the Trocado recente. */
export const swappedRecently = (filmLines: ReadonlyArray<Evidence>): boolean =>
  filmLines.some((e) => e.factId?.startsWith(`${RECENT_SWAPS_TABLE}:`))

// How a Nota prevista came about (#651, map #461): how many of her taste neighbours rated the film, where each
// one's rating sits on her scale (lowest, median, highest), the films each shares with her (median), and the number
// before and after the Calibração, and how sure it is (#1702). It reads the round of the Recomendação
// (`roundRaters`, `predict`), so its `value` is the `predictedRating` the Cartaz shows. The neighbours are
// MovieLens users, anonymous: no id leaves. Computed on request, nothing stored.

export interface PredictionBreakdownRequest {
  /** Slug, name or alias of the Pessoa. */
  readonly person: string
  /** The film's Catálogo id (tt...). */
  readonly film: string
}

/** Lowest, median and highest, 1 to 10, rounded to 2 places. */
export interface PredictionSpread {
  readonly min: number
  readonly median: number
  readonly max: number
}

export interface ExplainedPrediction {
  /** Each rater's rating read on her scale, before the Calibração. */
  readonly spread: PredictionSpread
  /** The median number of films each rater shares with her. */
  readonly sharedFilms: number
  /** Before the Calibração, 1 to 10, rounded to 2 places. */
  readonly raw: number
  /** The Nota prevista, as `predictedRating` gives it. */
  readonly value: number
  readonly calibration: {
    /** How many of her films it was fitted on; 0, none. */
    readonly films: number
    /** `value − raw`: below 0 her neighbours rate higher than her. */
    readonly shift: number
  }
  /** How sure `value` is (#1702), from how many rated the film and how
   * much they agree. */
  readonly confidence: {
    /** The chance her Nota lands within `margin` of `value`, 0 to 1. */
    readonly value: number
    /** The standard deviation of the raters' readings on her scale after
     * the Calibração, 1 to 10, rounded to 2 places: how much they agree. */
    readonly deviation: number
    /** How far her Calibração misses her own Notas, 1 to 10, rounded to 2
     * places (#1723): the error that stays with any number of raters. */
    readonly residual: number
    /** In points of 10, `[prediction_confidence] margin`. */
    readonly margin: number
    /** `value` less its doubt, the order of Explorar's Nota prevista. */
    readonly safe: number
  }
}

export interface PredictionBreakdown {
  /** Her slug. */
  readonly person: string
  readonly film: string
  /** Her taste neighbours, up to `[taste_neighbors] k`. */
  readonly neighbors: number
  /** How many of them rated the film. */
  readonly raters: number
  /** Null when too few rated it, or she has no neighbour. */
  readonly prediction: ExplainedPrediction | null
}

const predictionBreakdownMedian = (values: ReadonlyArray<number>): number => {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2
}

const spreadOf = (
  { scale }: RoundRaters,
  raters: ReadonlyArray<Rater>,
): PredictionSpread => {
  const readings = raters.map((r) => onHerScale(scale, r.percentile)!)
  return {
    min: pyRound(Math.min(...readings), 2),
    median: pyRound(predictionBreakdownMedian(readings), 2),
    max: pyRound(Math.max(...readings), 2),
  }
}

const explain = (
  round: RoundRaters,
  raters: ReadonlyArray<Rater>,
  weights: ConfidenceWeights,
): ExplainedPrediction | null => {
  const prediction = predict(
    round.scale,
    round.calibration,
    raters,
    round.residual,
  )
  if (prediction === null) return null
  const value = pyRound(prediction.value, 2)
  const raw = pyRound(prediction.raw, 2)
  const deviation = pyRound(prediction.deviation, 2)
  const { confidence, safe } = predictionConfidence(
    {
      value,
      raters: prediction.raters,
      deviation,
      residual: prediction.residual,
    },
    weights,
  )
  return {
    spread: spreadOf(round, raters),
    sharedFilms: predictionBreakdownMedian(raters.map((r) => r.shared)),
    raw,
    value,
    calibration: {
      films: round.calibration.films,
      shift: pyRound(value - raw, 2),
    },
    confidence: {
      value: confidence,
      deviation,
      residual: pyRound(prediction.residual, 2),
      margin: weights.margin,
      safe,
    },
  }
}

/** The round the Recomendação would have with her alone and this film. */
const roundOf = (db: Connection, person: string, film: Candidate) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const round: Round = {
      db,
      weights,
      today: (yield* Run).today,
      candidates: new Map([[film.id, film]]),
      attendees: [person],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[person, yield* readRatingScale(db, person, weights)]]),
    }
    return yield* roundRaters(round, person)
  })

/** How `person`'s Nota prevista of `film` came about. Fails
 * `unknown_target` on a film out of the Catálogo. */
export const predictionBreakdown = (
  request: PredictionBreakdownRequest,
): Effect.Effect<
  PredictionBreakdown,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const person = (yield* resolvePerson(request.person)).slug
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const film = yield* catalogFilm(db, request.film)
        if (film === undefined)
          return yield* engineError(
            'unknown_target',
            `${request.film} não está no Catálogo`,
          )
        const round = yield* roundOf(db, person, film)
        const raters = round.byFilm.get(film.id) ?? []
        const { weights } = yield* Environment
        return {
          person,
          film: film.id,
          neighbors: round.neighbors,
          raters: raters.length,
          prediction: explain(round, raters, weights.prediction_confidence),
        }
      }),
    )
  })

// Grade de sementes [seedGrid] (#498, map #455): the tiles of "filmes como o de hoje", which the Dono picks as the
// Parecido's references.
//
// The grid starts from the Presentes' films they like most: their Notas by percentile on each one's scale and their
// watchlist (a film on it counts as a Nota at the `moderate` cut), taking turns between the Presentes. Each seed is
// followed by its most similar Candidato (the Parecença) that no Presente has seen. The rest, up to 24, are the
// most-voted Candidatos: all of the grid when no Presente has a Nota (the cold start). Only Candidatos, after the
// Presentes' Vetos, ever show. Picking a tile opens the 3 most similar Candidatos the grid does not show yet
// (`expandSeed`). The grid is of one kind, films unless it asks for Séries de TV (#531), as the Recomendação it
// seeds. Nothing reads the clock: the same data gives the same grid. Its filters (#1582) narrow the Candidatos the
// grid draws from: seen by a Presente or by none of them, IMDb genres, decades.

/** How many tiles the grid opens with. */
export const SEED_GRID_SIZE = 24
/** How many picks become the Parecido's references. */
export const SEED_PICKS_MAX = 5
/** How many tiles a picked tile opens. */
export const SEED_EXPANSION = 3

/** Why a tile is in the grid. */
export type SeedTileOrigin =
  | 'picked'
  | 'rating'
  | 'watchlist'
  | 'similar'
  | 'popular'

export interface SeedTile extends SecondTitle {
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly origin: SeedTileOrigin
  /** No Presente has seen it ("novo pra vocês"). */
  readonly newToThem: boolean
  /** The tile it is similar to, for `similar`. */
  readonly seedOf?: string
}

export interface SeedGrid {
  readonly tiles: ReadonlyArray<SeedTile>
  readonly maxPicks: number
}

export interface SeedGridRequest {
  /** By name, nickname or slug, as in `recommend`. */
  readonly attendees: ReadonlyArray<string>
  /** The tiles already picked, which lead the grid (at most 5). */
  readonly picked?: ReadonlyArray<string>
  /** Films (the default) or Séries de TV (#531): the tiles are of the
   * kind the Recomendação will be. */
  readonly kind?: TitleKind
  /** Only the Anime of that kind (#3190). */
  readonly anime?: boolean
  /** What narrows the tiles (#1582); the picked tiles lead regardless. */
  readonly filters?: SeedGridFilters
  /** Who reads the tiles: the Presentes themselves (the default), or the
   * Casa's device, for which a "só eu" watch is a title not seen. */
  readonly reader?: FactReader
}

/** The Grade de sementes' filters (#1582), each optional, all together. */
export interface SeedGridFilters {
  /** `seen`: a film some Presente has seen (a Nota or a Já visto);
   * `unseen`: one none of them has. */
  readonly seen?: 'seen' | 'unseen'
  /** IMDb genres as `generos_imdb` names them ("Drama"): any of them. */
  readonly genres?: ReadonlyArray<string>
  /** Decades by their first year (1990): any of them. */
  readonly decades?: ReadonlyArray<number>
  /** Only what this badge allows: a child among the Presentes (#3192). */
  readonly maxAgeRating?: ClassIndRating
}

export interface ExpandSeedRequest {
  readonly attendees: ReadonlyArray<string>
  /** The picked tile. */
  readonly filmId: string
  /** Every film the grid shows now. */
  readonly shown: ReadonlyArray<string>
  /** The grid's kind, as in `SeedGridRequest`. */
  readonly kind?: TitleKind
  readonly anime?: boolean
  readonly filters?: SeedGridFilters
  /** As in `SeedGridRequest`. */
  readonly reader?: FactReader
}

type GridEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
>

/** What both operations read: the Candidatos left by the Vetos and what
 * the Presentes have seen. */
interface Pool {
  readonly db: Connection
  readonly weights: Weights
  readonly attendees: ReadonlyArray<string>
  readonly candidates: ReadonlyMap<string, Candidate>
  /** The Candidatos after the Vetos, before the filters: a picked tile
   * leads the grid even when a filter leaves it out. */
  readonly vetted: ReadonlyMap<string, Candidate>
  readonly kind: TitleKind
  readonly seen: ReadonlySet<string>
  readonly reader: FactReader
  /** The names of a title that who asks reads. */
  readonly names: TitleNames
}

/** Already seen, as `reader` may know. */
const seenRows = (reader: FactReader) =>
  reader === 'self'
    ? 'ja_vistos'
    : `(SELECT pessoa, filme_id FROM ja_vistos
        WHERE fato_id NOT IN (SELECT fato_id FROM private_facts))`

const seenSql = (reader: FactReader) =>
  `SELECT DISTINCT filme_id FROM ${seenRows(reader)}
   WHERE pessoa IN (SELECT value FROM json_each(?))`

const IN_GENRES =
  'SELECT DISTINCT filme_id FROM generos_imdb WHERE genero IN (SELECT value FROM json_each(?))'

/** The Candidatos that pass the filters, in their order. */
const filtered = (
  db: Connection,
  candidates: ReadonlyMap<string, Candidate>,
  seen: ReadonlySet<string>,
  filters: SeedGridFilters,
): GridEffect<ReadonlyMap<string, Candidate>> =>
  Effect.gen(function* () {
    const { genres = [], decades = [] } = filters
    const ofGenre =
      genres.length === 0
        ? null
        : new Set(
            (yield* db.all(IN_GENRES, JSON.stringify(genres))).map((row) =>
              text(row, 'filme_id'),
            ),
          )
    const allowed =
      filters.maxAgeRating === undefined
        ? null
        : yield* allowedTitles([...candidates.keys()], filters.maxAgeRating)
    const ofDecade = (year: number | null) =>
      decades.length === 0 ||
      (year !== null && decades.some((d) => year >= d && year < d + 10))
    const passes = (film: Candidate) =>
      (filters.seen === undefined ||
        (filters.seen === 'seen') === seen.has(film.id)) &&
      (ofGenre === null || ofGenre.has(film.id)) &&
      (allowed === null || allowed.has(film.id)) &&
      ofDecade(film.year)
    return new Map([...candidates].filter(([, film]) => passes(film)))
  })

const openPool = (
  db: Connection,
  names: ReadonlyArray<string>,
  kind: TitleKind,
  anime: boolean,
  filters: SeedGridFilters,
  reader: FactReader,
): GridEffect<Pool> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const attendees = yield* resolveAttendees(db, names)
    const eligible = yield* chooseCandidates(db, weights, kind)
    const { remaining } = yield* applyVetoes(db, attendees, eligible, weights)
    const vetted = anime
      ? new Map([...remaining].filter(([, film]) => film.anime))
      : remaining
    const rows = yield* db.all(seenSql(reader), JSON.stringify(attendees))
    const seen = new Set(rows.map((row) => text(row, 'filme_id')))
    return {
      db,
      weights,
      attendees,
      candidates: yield* filtered(db, vetted, seen, filters),
      vetted,
      kind,
      seen,
      reader,
      names: yield* db.titleNames,
    }
  })

const withPool = <A>(
  request: {
    readonly attendees: ReadonlyArray<string>
    readonly kind?: TitleKind
    readonly anime?: boolean
    readonly filters?: SeedGridFilters
    readonly reader?: FactReader
  },
  use: (pool: Pool) => GridEffect<A>,
): GridEffect<A> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.flatMap(
        openPool(
          db,
          request.attendees,
          request.kind ?? 'film',
          request.anime ?? false,
          request.filters ?? {},
          request.reader ?? 'self',
        ),
        use,
      ),
    )
  })

const tileOf = (
  pool: Pool,
  film: Candidate,
  origin: SeedTileOrigin,
  seedOf?: string,
): SeedTile => ({
  id: film.id,
  ...namesFor(film, pool.names),
  year: film.year,
  origin,
  newToThem: !pool.seen.has(film.id),
  ...(seedOf !== undefined && { seedOf }),
})

/** A seed of one Presente: a film and how much she likes it. */
interface Seed {
  readonly id: string
  readonly origin: 'rating' | 'watchlist'
  readonly percentile: number
  readonly date: string
}

const ratingsSql = (
  reader: FactReader,
) => `SELECT filme_id, nota, data FROM ${ratingsInForce(reader)}
  WHERE pessoa = ? AND tipo = 'nota' AND NOT par_a_par`

const watchlistSql = (
  reader: FactReader,
) => `SELECT filme_id, max(data) AS data FROM watchlist w WHERE pessoa = ?
  AND NOT EXISTS (SELECT 1 FROM ${seenRows(reader)} j WHERE j.pessoa = w.pessoa AND j.filme_id = w.filme_id)
  GROUP BY filme_id`

/** Her seeds, the most liked first; on a tie, the latest, then by id. */
const seedsOf = (pool: Pool, person: string): GridEffect<ReadonlyArray<Seed>> =>
  Effect.gen(function* () {
    const { db, weights, reader } = pool
    const scale = yield* readRatingScale(db, person, weights, reader)
    const rated = (yield* db.all(ratingsSql(reader), person)).map(
      (row): Seed => ({
        id: text(row, 'filme_id'),
        origin: 'rating',
        percentile: ratingPercentile(scale, num(row, 'nota')),
        date: text(row, 'data'),
      }),
    )
    const listed = (yield* db.all(watchlistSql(reader), person)).map(
      (row): Seed => ({
        id: text(row, 'filme_id'),
        origin: 'watchlist',
        percentile: weights.rating_percentile.moderate,
        date: text(row, 'data'),
      }),
    )
    return [...rated, ...listed]
      .filter((seed) => pool.candidates.has(seed.id))
      .sort(
        (a, b) =>
          b.percentile - a.percentile ||
          compareTuple([b.date], [a.date]) ||
          compareTuple([a.id], [b.id]),
      )
  })

/** The Presentes' seeds, taking turns, each film once. */
const allSeeds = (pool: Pool): GridEffect<ReadonlyArray<Seed>> =>
  Effect.gen(function* () {
    const lists: Array<ReadonlyArray<Seed>> = []
    for (const person of pool.attendees)
      lists.push(yield* seedsOf(pool, person))
    const longest = Math.max(0, ...lists.map((list) => list.length))
    const seeds = new Map<string, Seed>()
    for (let i = 0; i < longest; i++)
      for (const list of lists) {
        const seed = list[i]
        if (seed !== undefined && !seeds.has(seed.id)) seeds.set(seed.id, seed)
      }
    return [...seeds.values()]
  })

/** The Candidatos of `among` most similar to `reference`, the most similar
 * first; on a tie, by id. Only films with something in common. */
const mostSimilar = (
  pool: Pool,
  reference: string,
  among: ReadonlyArray<string>,
  count: number,
): GridEffect<ReadonlyArray<Candidate>> =>
  Effect.gen(function* () {
    // Nothing to find (the grid of films they have seen): no measuring.
    if (among.length === 0 || count <= 0) return []
    const amongSet = new Set(among)
    const ranked = yield* similarRanking(pool, reference)
    const films: Candidate[] = []
    for (const id of ranked) {
      if (films.length >= count) break
      const film = amongSet.has(id) ? pool.candidates.get(id) : undefined
      if (film !== undefined) films.push(film)
    }
    return films
  })

/** `similarRanking`, measured. Everything it depends on beside the database
 * comes in here or is code it calls: the deploy names that code
 * (`ranking-code.ts`), and the rankings stay while it does not change. */
export const measureSeedRanking = (
  db: Connection,
  weights: SeedRankingWeights,
  kind: TitleKind,
  reference: string,
): Effect.Effect<ReadonlyArray<string>, SqliteError> =>
  Effect.gen(function* () {
    const { similar, model_tags } = weights
    const eligible = yield* chooseCandidates(db, weights, kind)
    const pairs = yield* measure(db, reference, similar, model_tags, [
      ...eligible.keys(),
    ])
    return [...pairs]
      .map(([id, pair]) => [id, pairValue(pair, similar.weight)] as const)
      .sort((a, b) => compareTuple([-a[1], a[0]], [-b[1], b[0]]))
      .map(([id]) => id)
  })

/** Every Candidato with something in common with `reference`, the most
 * similar first; on a tie, by id. A pair's Parecença does not depend on
 * the other films measured, so the ranking over every Candidato, read
 * once per database file (`Connection.memo`, #888), gives any subset's
 * order: the grid, its redraws and each `expandSeed` measure a seed once.
 * A ranking the same code measured on the same file before a restart is
 * read back from the cache file instead (`RestartStore`, #1800). */
const similarRanking = (
  pool: Pool,
  reference: string,
): GridEffect<ReadonlyArray<string>> =>
  pool.db.memo(
    `seed-grid-similar:${reference}`,
    Effect.gen(function* () {
      const kept = yield* RestartStore
      const before = yield* kept.ranking(reference)
      if (before !== undefined) return before
      const ranking = yield* measureSeedRanking(
        pool.db,
        pool.weights,
        pool.kind,
        reference,
      )
      yield* kept.keepRanking(reference, ranking)
      return ranking
    }),
  )

/** The tiles under construction, each film once. */
class Tiles {
  readonly list: SeedTile[] = []
  readonly ids = new Set<string>()
  readonly pool: Pool
  constructor(pool: Pool) {
    this.pool = pool
  }
  get full(): boolean {
    return this.list.length >= SEED_GRID_SIZE
  }
  add(id: string, origin: SeedTileOrigin, seedOf?: string): boolean {
    const film = (
      origin === 'picked' ? this.pool.vetted : this.pool.candidates
    ).get(id)
    if (film === undefined || this.ids.has(id) || this.full) return false
    this.list.push(tileOf(this.pool, film, origin, seedOf))
    this.ids.add(id)
    return true
  }
  /** The Candidatos no Presente has seen and the grid does not show. */
  unseen(): ReadonlyArray<string> {
    return [...this.pool.candidates.keys()].filter(
      (id) => !this.ids.has(id) && !this.pool.seen.has(id),
    )
  }
}

const addSeed = (tiles: Tiles, seed: Seed): GridEffect<void> =>
  Effect.gen(function* () {
    if (!tiles.add(seed.id, seed.origin)) return
    const [next] = yield* mostSimilar(tiles.pool, seed.id, tiles.unseen(), 1)
    if (next !== undefined) tiles.add(next.id, 'similar', seed.id)
  })

const addPopular = (tiles: Tiles): void => {
  const popular = [...tiles.pool.candidates.values()].sort((a, b) =>
    compareTuple([-a.votes, a.id], [-b.votes, b.id]),
  )
  for (const film of popular) {
    if (tiles.full) return
    tiles.add(film.id, 'popular')
  }
}

const checkPicked = (
  picked: ReadonlyArray<string>,
): Effect.Effect<void, EngineError> =>
  picked.length > SEED_PICKS_MAX
    ? engineError(
        'invalid_usage',
        `a Grade de sementes aceita até ${SEED_PICKS_MAX} filmes escolhidos`,
      )
    : Effect.void

/** The grid for the Presentes, with the picked tiles first. */
const computeSeedGrid = (request: SeedGridRequest): GridEffect<SeedGrid> =>
  Effect.gen(function* () {
    const picked = request.picked ?? []
    yield* checkPicked(picked)
    return yield* withPool(request, (pool) =>
      Effect.gen(function* () {
        const tiles = new Tiles(pool)
        for (const id of picked) tiles.add(id, 'picked')
        for (const seed of yield* allSeeds(pool)) {
          if (tiles.full) break
          yield* addSeed(tiles, seed)
        }
        addPopular(tiles)
        return { tiles: tiles.list, maxPicks: SEED_PICKS_MAX }
      }),
    )
  })

/** The 3 Candidatos most similar to a picked tile that the grid does not
 * show, to go right after it. */
const computeExpandSeed = (
  request: ExpandSeedRequest,
): GridEffect<ReadonlyArray<SeedTile>> =>
  withPool(request, (pool) =>
    Effect.gen(function* () {
      const shown = new Set([...request.shown, request.filmId])
      const among = [...pool.candidates.keys()].filter((id) => !shown.has(id))
      const films = yield* mostSimilar(
        pool,
        request.filmId,
        among,
        SEED_EXPANSION,
      )
      return films.map((film) => tileOf(pool, film, 'similar', request.filmId))
    }),
  )

/** The Pessoas with a seed, the one who rated or listed a film last at the
 * end: the memo lets the least recently used value go first. */
const WITH_SEEDS = `SELECT pessoa FROM (
    SELECT pessoa, data FROM notas_vigentes WHERE tipo = 'nota' AND NOT par_a_par
    UNION ALL SELECT pessoa, data FROM watchlist
  ) GROUP BY pessoa ORDER BY max(data), pessoa`

/** Measures, once after the app starts (#1557), the seeds of each Pessoa
 * with a Nota or a watchlist: her own grid of films. A group's grid takes
 * turns over its members' seeds, the best first, so it mostly reads seeds
 * her own grid already measured (`similarRanking` keeps them by the file),
 * and the first O que assistir? after a restart does not measure them. After a
 * restart of the same code, the rankings come back from the cache file. A
 * Pessoa whose grid fails is skipped. Gives how many grids it made. */
export const warmSeedGrids: GridEffect<number> = Effect.gen(function* () {
  // Rankings of another Catálogo, weights or code are never read again.
  yield* (yield* RestartStore).dropOtherRankings
  const sqlite = yield* Sqlite
  const people = yield* sqlite.read((db) => db.all(WITH_SEEDS))
  let warmed = 0
  for (const row of people) {
    // Leave a CPU window for incoming requests between grids.
    yield* Effect.sleep(50)
    const grid = computeSeedGrid({ attendees: [text(row, 'pessoa')] })
    if (yield* Effect.isSuccess(grid)) warmed++
  }
  return warmed
})

/** The grid for the Presentes, from the cache of results when the data did
 * not change (#890). */
export const seedGrid = (request: SeedGridRequest) =>
  cachedRead(
    'seedGrid',
    request,
    { perViewer: true },
    Effect.andThen(seeAttendeeOptions, computeSeedGrid(request)),
  )

/** `expandSeed`, from the cache of results when the data did not change
 * (#890). */
export const expandSeed = (request: ExpandSeedRequest) =>
  cachedRead(
    'expandSeed',
    request,
    { perViewer: true },
    Effect.andThen(seeAttendeeOptions, computeExpandSeed(request)),
  )
