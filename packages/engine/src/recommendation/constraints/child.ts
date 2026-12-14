// Tem criança [child]: passes the film whose rating is at most the age of
// the youngest child. "Tem criança" with no age holds as L
// (`restricoes/crianca.py`).
//
// The chain (#15): IMDb's isAdult removes the film; else ClassInd holds
// (Wikidata's, else TMDB's BR certification, #568);
// else the highest rating among the other systems, converted
// (`faixas_etarias`); else OMDb's `Rated`, asked only for the films that
// would reach the top `on_demand_reach` and converted by the MPA row. A
// Série de TV [show] asks TMDB's content rating instead of OMDb (#510), BR
// then US (`convertTmdbRating`). With no rating at all, the title is out.
//
// The age comes from the request, or from a Presente who is a child
// (`birth_year:` on her file, #1116), which the Session fills in by itself
// when the request says nothing (`sessions/present-child.ts`). `child:
// false` turns that off for the night: the version stores `{name: child,
// off: true}`, every film passes, and a refazer keeps it off.

import { Effect } from 'effect'
import {
  AGE_SCALE,
  CLASSIND_PROPERTIES,
  type ClassIndRating,
  convertRating,
  convertTmdbRating,
  MPA,
  ratingAge,
  SYSTEM_ORDER,
} from '../../catalog/age-rating.ts'
import { requestLine } from '../../evidence/Evidence.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Omdb, OMDB_NAME } from '../../sources/Omdb.ts'
import { Tmdb, TMDB_NAME } from '../../sources/Tmdb.ts'
import { num, text } from '../../sqlite/row.ts'
import type { Connection, SqliteError } from '../../sqlite/Sqlite.ts'
import {
  drop,
  pass,
  type Constraint,
  type ConstraintModule,
  type Drop,
  type Pass,
  type StoredConstraint,
  type Verdict,
} from '../constraints.ts'

const MAX_CHILD_AGE = 17

export interface ChildRequest {
  /** `--crianca [IDADE]`: the youngest child's age; 0 when given with no
   * age. `false`: off for the night, even with a child among the
   * Presentes (#1116). */
  readonly child?: number | false
}

/** Whether a stored `child` is the one turned off (#1116). */
export const childOff = (stored: StoredConstraint | undefined): boolean =>
  (stored as (StoredConstraint & { off?: unknown }) | undefined)?.off === true

/** Turned off for the night: every film passes, and the version stores
 * that it is off. */
const off: Constraint = {
  name: 'child',
  toJson: () => ({ off: true }),
  stored: () => ({ name: 'child', off: true }),
  result: () => ({}),
  evaluate: (_context, films) =>
    Effect.succeed(new Map([...films.keys()].map((id) => [id, pass()]))),
}

interface RatingRow {
  readonly factId: string
  readonly rating: string
  readonly age: number
  readonly system: string
  readonly property: string
  readonly label: string
  readonly converted: boolean
  readonly source: string
  readonly date: string
}

/** ClassInd beats any other system; among the others, the highest rating
 * holds; on a tie, the first system in Python's order. */
const beats = (next: RatingRow, current: RatingRow): boolean => {
  const nextClassInd = CLASSIND_PROPERTIES.has(next.property)
  const currentClassInd = CLASSIND_PROPERTIES.has(current.property)
  if (nextClassInd !== currentClassInd) return nextClassInd
  if (next.age !== current.age) return next.age > current.age
  return (
    SYSTEM_ORDER.indexOf(next.system) < SYSTEM_ORDER.indexOf(current.system)
  )
}

/** A rating to judge, with the Fact it comes from. */
interface Judged {
  readonly rating: string
  readonly system: string
  readonly label: string
  readonly converted: boolean
  readonly source: string
  readonly date: string
  readonly factId: string
}

/** The film's line: "classificação L (MPA G convertida)". */
const childLine = (rating: string, from: string) =>
  `classificação ${rating} (${from})`

const CHILD_LINE = /^classificação (L|6|10|12|14|16|18) \((.+)\)$/u

/** The rating that let a film into a Session with a child, as the card
 * shows it (#1094): the badge, a "6" rounded up to 10 as every badge is,
 * and where it came from, "ClassInd" or "convertida do MPA G". */
export interface ChildRating {
  readonly rating: ClassIndRating
  readonly from: string
}

/** Where each converted system rates, in Portuguese, so the badge's "de
 * onde" reads to a parent who never heard of the FSK (#1222). */
const SYSTEM_COUNTRY: ReadonlyArray<readonly [string, string]> = [
  ['TV Parental Guidelines', 'EUA'],
  ['MPA', 'EUA'],
  ['BBFC', 'Reino Unido'],
  ['FSK', 'Alemanha'],
  ['Kijkwijzer', 'Países Baixos'],
  ['Medierådet', 'Dinamarca'],
  ['EIRIN', 'Japão'],
  ['CNC', 'França'],
]

/** "convertida do FSK 6 (Alemanha)": the label and, when known, its
 * country. */
const convertedFrom = (label: string) => {
  const country = SYSTEM_COUNTRY.find(([system]) =>
    label.startsWith(`${system} `),
  )?.[1]
  return `convertida do ${label}${country === undefined ? '' : ` (${country})`}`
}

/** A film line read back as the child's rating, or `undefined` when it is
 * another line. */
export const childRatingOf = (line: string): ChildRating | undefined => {
  const match = CHILD_LINE.exec(line)
  if (!match) return undefined
  const rating = match[1] as (typeof AGE_SCALE)[number]
  const from = match[2]!
  const converted = /^(.+) convertida$/u.exec(from)
  return {
    rating: rating === '6' ? '10' : rating,
    from: converted ? convertedFrom(converted[1]!) : from,
  }
}

/** The line's "de onde": the system, or the label converted. */
const fromOf = ({
  system,
  label,
  converted,
}: Pick<Judged, 'system' | 'label' | 'converted'>) => {
  // Some systems already put their name in the label ("FSK 6"); others do
  // not ("12A" of the BBFC).
  const fullLabel = label.startsWith(`${system} `)
    ? label
    : `${system} ${label}`
  return converted ? `${fullLabel} convertida` : system
}

const judge = (age: number, filmId: string, judged: Judged): Pass | Drop => {
  const { rating } = judged
  if (ratingAge(rating) > age) return drop()
  const from = fromOf(judged)
  return pass([
    requestLine(
      filmId,
      childLine(rating, from),
      judged.source,
      judged.date,
      judged.factId,
    ),
  ])
}

/** Film → the rating that holds among its stored ones. */
const readRatings = (
  db: Connection,
  films: ReadonlyArray<string>,
): Effect.Effect<ReadonlyMap<string, RatingRow>, SqliteError> =>
  Effect.gen(function* () {
    const ratings = new Map<string, RatingRow>()
    for (const row of yield* db.all(
      `SELECT * FROM faixas_etarias
             WHERE filme_id IN (SELECT value FROM json_each(?))
             ORDER BY filme_id, fato_id`,
      JSON.stringify(films),
    )) {
      const next: RatingRow = {
        factId: text(row, 'fato_id'),
        rating: text(row, 'faixa'),
        age: num(row, 'idade'),
        system: text(row, 'sistema'),
        property: text(row, 'propriedade'),
        label: text(row, 'rotulo'),
        converted: num(row, 'convertida') !== 0,
        source: text(row, 'fonte'),
        date: text(row, 'data'),
      }
      const filmId = text(row, 'filme_id')
      const current = ratings.get(filmId)
      if (current === undefined || beats(next, current))
        ratings.set(filmId, next)
    }
    return ratings
  })

/** The rating another country's system gives a film the Catálogo has no
 * ClassInd for, as the child Restrição would read it and the card says it
 * (#1222): the Ficha shows it. Null with ClassInd, or with none stored. */
export const convertedRatings = (db: Connection, films: readonly string[]) =>
  Effect.map(
    readRatings(db, films),
    (ratings) =>
      (film: string): ChildRating | null => {
        const row = ratings.get(film)
        if (row === undefined || !row.converted) return null
        return childRatingOf(childLine(row.rating, fromOf(row))) ?? null
      },
  )

/** A show's verdict by its TMDB content rating; out with none. */
const showRating = (age: number, showId: string) =>
  Effect.gen(function* () {
    const answer = yield* (yield* Tmdb).contentRating(showId)
    const converted =
      answer === undefined
        ? undefined
        : convertTmdbRating(answer.country, answer.label)
    if (answer === undefined || converted === undefined) return drop()
    const [system, rating] = converted
    return judge(age, showId, {
      rating,
      system,
      label: answer.label,
      converted: answer.country !== 'BR',
      source: TMDB_NAME,
      date: answer.date,
      factId: answer.factId,
    })
  })

const child = (age: number): Constraint => {
  const maxRating = AGE_SCALE.filter((r) => ratingAge(r) <= age).at(-1)

  return {
    name: 'child',
    toJson: () => ({ age, maxAgeRating: maxRating }),
    stored: () => ({ name: 'child', age, max_age_rating: maxRating }),
    result: () => ({}),
    evaluate: (context, films) =>
      Effect.gen(function* () {
        // `adultos` is a few hundred rows: read whole, it costs less than
        // building the `json_each` list.
        const adults = new Set(
          (yield* context.db.all('SELECT filme_id FROM adultos')).map((row) =>
            text(row, 'filme_id'),
          ),
        )
        const ratings = yield* readRatings(context.db, [...films.keys()])
        return new Map<string, Verdict>(
          [...films.keys()].map((filmId) => {
            if (adults.has(filmId)) return [filmId, drop()]
            const row = ratings.get(filmId)
            if (row === undefined) return [filmId, 'pending']
            return [
              filmId,
              judge(age, filmId, {
                rating: row.rating,
                system: row.system,
                label: row.label,
                converted: row.converted,
                source: `${row.source} ${row.property}`,
                date: row.date,
                factId: row.factId,
              }),
            ]
          }),
        )
      }),
    resolve: (_, film, consult) =>
      Effect.gen(function* () {
        if (!consult) return drop()
        if (film.kind === 'show') return yield* showRating(age, film.id)
        const answer = yield* (yield* Omdb).ageRating(film.id)
        if (answer === undefined) return drop()
        const converted = convertRating(MPA, answer.rated)
        if (converted === undefined) return drop()
        const [system, rating] = converted
        return judge(age, film.id, {
          rating,
          system,
          label: answer.rated,
          converted: true,
          source: OMDB_NAME,
          date: answer.date,
          factId: answer.factId,
        })
      }),
  }
}

export const childModule: ConstraintModule<ChildRequest> = {
  name: 'child',
  read: ({ child: age }) =>
    Effect.gen(function* () {
      if (age === undefined) return undefined
      if (age === false) return off
      if (!(age >= 0 && age <= MAX_CHILD_AGE))
        return yield* engineError(
          'invalid_usage',
          `--crianca: idade de 0 a ${MAX_CHILD_AGE} (sem idade vale L)`,
        )
      return child(age)
    }),
  label: (stored) => {
    if (childOff(stored)) return 'sem limite de idade'
    const age = stored['age']
    return typeof age === 'number' && age !== 0
      ? `com criança de ${age} anos`
      : 'com criança'
  },
}
