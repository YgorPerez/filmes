import { Effect } from 'effect'
import type { MeasuredFilm, SignalOrders } from '../recommendation/ranking.ts'
import { IMDB_RATING_TABLE } from '../recommendation/signals/index.ts'
import type { MeasuredPerson } from './movielens.ts'

// What each signal adds (#3822, spec #3809): every measure of the whole engine less the same measure with that one
// signal taken out, Pessoa by Pessoa, and the mean of those differences.
//
// The margin is 1.96 standard errors of the mean of the paired differences: how much the mean would move with
// another draw of as many Pessoas. A signal gains when the high Notas held out get a better place by more than the
// margin, and no other measure that decides gets worse by more than its own. The top 5's Parecença is shown and never
// decides: a signal that knows her taste makes the top 5 more alike, and the order seeks no variety (#998). One that
// spoke of the held-out films of fewer than `MIN_PEOPLE` Pessoas is not measured, which is not the same as no gain, and gives no number: with a sample that
// small, a number could say who it is.

/** Pessoas whose held-out Notas a signal must speak of to be measured. */
export const MIN_PEOPLE = 30

/** Standard errors in a margin: 95% of a normal error. */
const MARGIN_ERRORS = 1.96

/** The measures, the one a gain needs first, and which way is better. */
const MEASURES = {
  /** The place of the held-out films rated high, in the order of every film
   * she has not seen, what a Sessão shows by default: the normalized
   * discounted gain, 1 with all of them at the top. */
  place: 1,
  /** Those among the first 50. */
  recall50: 1,
  /** The top 5 with strong or moderate Evidence. */
  coverageTop5: 1,
  /** Pairs of a held-out film rated high and one that was not, where the
   * high one has the stronger Força in favour; a tie is half. */
  strengthOrder: 1,
  /** The top 5's Parecença: lower is more varied. */
  similarityTop5: -1,
} as const

export type SignalMeasure = keyof typeof MEASURES

/** Shown in the report, never a reason for a signal to leave. */
const ONLY_SHOWN = new Set<SignalMeasure>(['similarityTop5'])
const NAMES = Object.keys(MEASURES) as ReadonlyArray<SignalMeasure>

/** One Pessoa's measures; null when she has nothing to measure it on. */
type PersonMeasures = Readonly<Record<SignalMeasure, number | null>>

interface Change {
  /** With the signal less without it. */
  readonly change: number
  readonly margin: number
}

/** Why a signal has no measure. */
type NotMeasured = 'few_people' | 'own_word' | 'request' | 'on_demand'

export type SignalResult =
  | {
      readonly signal: string
      readonly status: 'not_measured'
      readonly reason: NotMeasured
    }
  | {
      readonly signal: string
      readonly status: 'gain' | 'no_gain'
      /** The Pessoas whose held-out Notas it speaks of. */
      readonly people: number
      readonly changes: Readonly<Record<SignalMeasure, Change>>
      /** The measures that decide and that it makes worse by more than the
       * margin. */
      readonly worse: ReadonlyArray<SignalMeasure>
    }

/** Every signal of the report, in its order: null when the sample may
 * measure it. What a Pessoa says herself and what a request asks for is
 * never measured, whatever the sample (spec #3809). */
const REPORTED: Readonly<Record<string, NotMeasured | null>> = {
  director: null,
  writer: null,
  series: null,
  cast: null,
  genre: null,
  cinematography: null,
  producer: null,
  creator: null,
  neighbors: null,
  taste_neighbors: null,
  tmdb_collection: null,
  tmdb_recommendations: null,
  tmdb_keywords: 'request',
  group_pick: null,
  imdb_rating: null,
  awards: null,
  curated_lists: null,
  critics: 'on_demand',
  popularity: 'request',
  era: null,
  group: null,
  stated: 'own_word',
  vetoes: 'own_word',
  watchlist: 'own_word',
  household_list: 'own_word',
  recent_swaps: 'own_word',
  moods: 'request',
  tags: 'request',
  panel: 'request',
}

const TAKEN_OUT = Object.keys(REPORTED).filter(
  (signal) => REPORTED[signal] === null,
)

const isBacked = (film: MeasuredFilm): boolean =>
  [...film.lines, ...film.evidence].some(
    (e) =>
      e.shown &&
      e.kind !== 'guess' &&
      (e.strength === 'strong' || e.strength === 'moderate') &&
      !(e.factId ?? '').startsWith(`${IMDB_RATING_TABLE}:`),
  )

/** The strongest Força in favour among a film's Evidence, as a number that
 * rises with it; -1 with none. */
type StrengthInFavour = (evidence: MeasuredFilm['evidence']) => number

/** The share of (high, not high) pairs the values put in order. */
const pairsInOrder = (
  high: ReadonlyArray<number>,
  others: ReadonlyArray<number>,
): number | null => {
  if (high.length === 0 || others.length === 0) return null
  let agreed = 0
  for (const a of high)
    for (const b of others) agreed += a > b ? 1 : a === b ? 0.5 : 0
  return agreed / (high.length * others.length)
}

const gainAt = (place: number): number => 1 / Math.log2(place + 1)

/** The totals of the whole engine that `Measures` also has. */
interface Counts {
  readonly retrieved: number
  readonly filmsTop5: number
  readonly withEvidence: number
}

/** One Pessoa's measures of an order of every Candidate. */
const measuresOf = <E, R>(
  person: MeasuredPerson,
  order: ReadonlyArray<MeasuredFilm>,
  strengthInFavour: StrengthInFavour,
  similarity: (
    films: ReadonlyArray<string>,
  ) => Effect.Effect<number | null, E, R>,
): Effect.Effect<{ measures: PersonMeasures; counts: Counts }, E, R> =>
  Effect.gen(function* () {
    let place = 0
    let ideal = 0
    let unseen = 0
    let retrieved = 0
    const high: number[] = []
    const others: number[] = []
    for (const [i, film] of order.entries()) {
      if (!film.evidence.some((e) => e.seen)) unseen += 1
      const rating = person.heldOutRatings.get(film.id)
      if (rating === undefined) continue
      const strength = strengthInFavour(film.evidence)
      if (!person.targets.has(film.id)) {
        others.push(strength)
        continue
      }
      high.push(strength)
      place += gainAt(unseen)
      ideal += gainAt(high.length)
      if (i < 50) retrieved += 1
    }
    const top = order.slice(0, 5)
    const withEvidence = top.filter(isBacked).length
    return {
      measures: {
        place: high.length ? place / ideal : null,
        recall50: person.targets.size ? retrieved / person.targets.size : null,
        coverageTop5: top.length ? withEvidence / top.length : null,
        strengthOrder: pairsInOrder(high, others),
        similarityTop5: yield* similarity(top.map((film) => film.id)),
      },
      counts: { retrieved, filmsTop5: top.length, withEvidence },
    }
  })

/** The mean difference and its margin over the Pessoas that have one. */
const changeOf = (differences: ReadonlyArray<number>): Change => {
  const n = differences.length
  if (n < 2) return { change: differences[0] ?? 0, margin: 0 }
  const mean = differences.reduce((a, b) => a + b, 0) / n
  const variance =
    differences.reduce((sum, d) => sum + (d - mean) ** 2, 0) / (n - 1)
  return { change: mean, margin: MARGIN_ERRORS * Math.sqrt(variance / n) }
}

const emptyDifferences = () =>
  Object.fromEntries(NAMES.map((m) => [m, [] as number[]])) as Record<
    SignalMeasure,
    number[]
  >

/** Signals taken out together, a set by row of the report. */
export type SignalSets = ReadonlyArray<ReadonlyArray<string>>

interface SignalTally {
  readonly signals: ReadonlySet<string>
  people: number
  readonly differences: Record<SignalMeasure, number[]>
}

/** One signal's result from its tally; none when it is never taken out. */
const resultOf = (signal: string, tally?: SignalTally): SignalResult => {
  const reason = tally === undefined ? REPORTED[signal] : null
  if (tally === undefined || tally.people < MIN_PEOPLE)
    return {
      signal,
      status: 'not_measured',
      reason: reason ?? 'few_people',
    }
  const changes = Object.fromEntries(
    NAMES.map((name) => [name, changeOf(tally.differences[name])]),
  ) as Record<SignalMeasure, Change>
  const worse = NAMES.filter(
    (name) =>
      !ONLY_SHOWN.has(name) &&
      MEASURES[name] * changes[name].change < -changes[name].margin,
  )
  const better = changes.place.change > changes.place.margin
  return {
    signal,
    status: better && worse.length === 0 ? 'gain' : 'no_gain',
    people: tally.people,
    changes,
    worse,
  }
}

/** Adds up the Pessoas of one sample; `result` gives every signal, or each of `sets`, whose signals leave together. */
export const signalTally = (
  strengthInFavour: StrengthInFavour,
  sets?: SignalSets,
) => {
  const tallies = new Map(
    (sets ?? TAKEN_OUT.map((signal) => [signal])).map((signals) => [
      signals.join(' + '),
      {
        signals: new Set(signals),
        people: 0,
        differences: emptyDifferences(),
      } satisfies SignalTally as SignalTally,
    ]),
  )
  const whole = { retrieved: 0, filmsTop5: 0, withEvidence: 0 }

  const add = <E, R>(
    person: MeasuredPerson,
    orders: SignalOrders,
    similarity: (
      films: ReadonlyArray<string>,
    ) => Effect.Effect<number | null, E, R>,
  ): Effect.Effect<void, E, R> =>
    Effect.gen(function* () {
      const full = yield* measuresOf(
        person,
        orders.whole,
        strengthInFavour,
        similarity,
      )
      whole.retrieved += full.counts.retrieved
      whole.filmsTop5 += full.counts.filmsTop5
      whole.withEvidence += full.counts.withEvidence
      for (const tally of tallies.values()) {
        const spoken = [...tally.signals].flatMap(
          (signal) => orders.spokenOf.get(signal) ?? [],
        )
        if (
          [...person.heldOutRatings.keys()].some((film) =>
            spoken.some((films) => films.has(film)),
          )
        )
          tally.people += 1
        // Without a word of the signals the order is the same: no change.
        const { measures } =
          spoken.length === 0
            ? full
            : yield* measuresOf(
                person,
                orders.without(tally.signals),
                strengthInFavour,
                similarity,
              )
        for (const name of NAMES) {
          const [a, b] = [full.measures[name], measures[name]]
          if (a !== null && b !== null) tally.differences[name].push(a - b)
        }
      }
    })

  return {
    add,
    result: () => ({
      whole,
      signals: (sets ? [...tallies.keys()] : Object.keys(REPORTED)).map((s) =>
        resultOf(s, tallies.get(s)),
      ),
    }),
  }
}
