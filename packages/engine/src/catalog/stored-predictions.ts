// A Pessoa's Notas previstas on every title of the Catálogo, computed all
// at once and stored (#1703, `PredictionStore`): the Galeria's Nota prevista
// order ranks the whole set, and the Lançamentos and the Aposta shelf read
// it when it is fresh. A set is fresh while the Catálogo's file, the
// config's weights and her Notas are the ones it was computed on. Each
// prediction is the Recomendação's (taste neighbours and the Calibração),
// with its confidence and safe score (#1702), as `predicted.ts` gives it.

import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { Effect } from 'effect'
import { pyRound } from '../compat/index.ts'
import { resolvePerson } from '../people/people.ts'
import { readRatingScale } from '../people/rating-scale.ts'
import { sampleRatedTitles } from '../recommendation/candidates.ts'
import { resolvePanel } from '../recommendation/panel.ts'
import { predictionConfidence } from '../recommendation/prediction-confidence.ts'
import type { Round } from '../recommendation/signals/Signal.ts'
import { predictRatings } from '../recommendation/taste-neighbors.ts'
import { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import {
  PredictionJobs,
  PredictionStore,
  type PredictionKey,
  type StoredPrediction,
  type StoredSet,
} from './PredictionStore.ts'

const sha = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 32)

/** What tells this Catálogo's file from the one `db:publish` swaps in. */
const fileIdentity = (path: string): string => {
  const stat = statSync(path, { throwIfNoEntry: false, bigint: true })
  return stat === undefined
    ? path
    : `${stat.dev}:${stat.ino}:${stat.birthtimeNs}`
}

/** What her set is computed on now: the Catálogo's file with the weights,
 * and every Nota of hers (a film she rated is no prediction). */
const keyNow = (db: Connection, person: string) =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const database = yield* environment.path('database')
    const ratings = yield* db.all(
      `SELECT fato_id, filme_id, nota, data, tipo, par_a_par FROM notas
       WHERE pessoa = ? ORDER BY fato_id`,
      person,
    )
    const key: PredictionKey = {
      catalog: sha(
        JSON.stringify([fileIdentity(database), environment.weights]),
      ),
      ratings: sha(JSON.stringify(ratings)),
    }
    return key
  })

const isFresh = (set: StoredSet | undefined, key: PredictionKey) =>
  set !== undefined &&
  set.catalog === key.catalog &&
  set.ratings === key.ratings

/** Her Nota prevista on every title a taste neighbour rated. */
const predictAll = (db: Connection, person: string) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const round: Round = {
      db,
      weights,
      today: run.today,
      candidates: yield* sampleRatedTitles(db),
      attendees: [person],
      moods: [],
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales: new Map([[person, yield* readRatingScale(db, person, weights)]]),
    }
    const films = new Map<string, StoredPrediction>()
    for (const [id, p] of yield* predictRatings(round, person)) {
      const value = pyRound(p.value, 2)
      films.set(id, {
        value,
        raters: p.raters,
        deviation: p.deviation,
        ...predictionConfidence(
          {
            value,
            raters: p.raters,
            deviation: p.deviation,
            residual: p.residual,
          },
          weights.prediction_confidence,
        ),
      })
    }
    return films
  })

/** Computes her set and stores it, under the key read before it started:
 * a Nota given meanwhile leaves the set stale. */
const computeAndStore = (person: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const { key, films } = yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const key = yield* keyNow(db, person)
        return { key, films: yield* predictAll(db, person) }
      }),
    )
    const store = yield* PredictionStore
    yield* store.write(person, key, (yield* Run).today, films)
    return (yield* store.read(person))!
  })

export interface ComputePredictionsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
}

export interface ComputedPredictions {
  readonly person: string
  /** How many titles have a Nota prevista for her. */
  readonly films: number
}

/** Computes the Pessoa's Notas previstas on every title and stores them
 * (#1703): what the admin worker runs. Fails `unknown_person` on a name of
 * no one. */
export const computePredictions = (request: ComputePredictionsRequest) =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(request.person)
    const set = yield* computeAndStore(slug)
    const computed: ComputedPredictions = {
      person: slug,
      films: set.films.size,
    }
    return computed
  })

/** Hands her a new run: to the admin worker, or in the call with none. */
const runFor = (person: string) =>
  Effect.gen(function* () {
    const jobs = yield* PredictionJobs
    if (jobs === null) return yield* computeAndStore(person)
    jobs(person)
    return undefined
  })

/** Her stored set for the Galeria's order: the fresh one; else the stale
 * one, while a new run is asked for; undefined before the first run ends.
 * With no one to hand the run to, it is computed now. */
export const storedPredictions = (person: string) =>
  Effect.gen(function* () {
    const key = yield* (yield* Sqlite).read((db) => keyNow(db, person))
    const set = yield* (yield* PredictionStore).read(person)
    if (isFresh(set, key)) return set
    return (yield* runFor(person)) ?? set
  })

/** Her stored set only when it is fresh, for the Lançamentos and the
 * Aposta shelf, which compute as before without it. A stale set asks for
 * a new run (a Nota came after it); a missing one does not: the run
 * begins the first time she sorts the Galeria by her Nota prevista. */
export const freshPredictions = (person: string) =>
  Effect.gen(function* () {
    const key = yield* (yield* Sqlite).read((db) => keyNow(db, person))
    const set = yield* (yield* PredictionStore).read(person)
    if (set === undefined) return undefined
    if (isFresh(set, key)) return set
    const jobs = yield* PredictionJobs
    if (jobs !== null) jobs(person)
    return undefined
  })
