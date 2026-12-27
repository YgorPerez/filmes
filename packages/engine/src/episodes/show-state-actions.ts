import { Clock, Effect } from 'effect'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import {
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from '../catalog/title-kind.ts'
import { secondOf, titlesSql, type SecondTitle } from '../catalog/title.ts'
import {
  dateOf,
  invalidUsage,
  required,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from '../people/actions.ts'
import { resolvePerson } from '../people/people.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { showTitle } from './actions.ts'
import {
  readShowStates,
  SHOW_STATES,
  writeShowStates,
  type ShowState,
  type ShowStateMark,
} from './show-states.ts'

// Setting, taking off and listing Pausado and Larguei (#4190). What ends one by itself is in `facts.ts`.

/** Her mark of the show, under any id of the work. */
export const stateOf = (
  { same }: OtherReleases,
  marks: readonly ShowStateMark[],
  show: string,
): ShowStateMark | undefined => marks.find((mark) => same(mark.show, show))

export interface SetShowStateInput extends WrittenBy {
  /** Slug, name or alias. */
  readonly person: string
  /** The Série de TV (tt...). */
  readonly show: string
  /** `null` takes her Pausado or Larguei off. */
  readonly state: ShowState | null
}

export interface SetShowStateResult {
  readonly person: string
  readonly show: string
  readonly state: ShowState | null
  /** What it was: what "Desfazer" sets again. */
  readonly previous: ShowState | null
  /** False when it was so already, and nothing was written. */
  readonly changed: boolean
}

/** Says she paused or left the show, or takes that off. One mark takes the other's place; the same one again keeps its day.
 * Fails `unknown_target` on what is no Série de TV of the Catálogo. */
export const setShowState = (
  input: SetShowStateInput,
): Effect.Effect<SetShowStateResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `série ${input.person}: ${input.show} ${input.state ?? 'sem estado'}`,
    (maybeDb) =>
      Effect.gen(function* () {
        const { state } = input
        if (state !== null && !SHOW_STATES.includes(state))
          return yield* invalidUsage(
            `o estado é um de: ${SHOW_STATES.join(', ')}`,
          )
        const db = yield* required(maybeDb)
        const { slug } = yield* resolvePerson(input.person)
        yield* showTitle(db, input.show)
        const show = db.releases().shown(input.show)
        const marks = yield* readShowStates(slug)
        const before = stateOf(db.releases(), marks, show)
        const previous = before?.state ?? null
        const changed = previous !== state
        if (changed) {
          const others = marks.filter((mark) => mark !== before)
          const mark = state && {
            show,
            state,
            date: yield* dateOf(undefined),
            at: yield* Clock.currentTimeMillis,
          }
          yield* writeShowStates(slug, mark ? [mark, ...others] : others)
        }
        return { person: slug, show: input.show, state, previous, changed }
      }),
  )

/** A show she paused or left. */
export interface StatedShow extends TitleKindMark, SecondTitle {
  readonly show: string
  readonly title: string
  readonly year: number | null
  readonly state: ShowState
  /** The day she said it. */
  readonly date: string
}

/** The shows of `marks` the Catálogo has, in their order. */
export const statedShowsOf = (
  db: Connection,
  marks: readonly ShowStateMark[],
): Effect.Effect<readonly StatedShow[], SqliteError> =>
  Effect.gen(function* () {
    if (marks.length === 0) return []
    const { shown } = db.releases()
    const rows = yield* db.all(
      `SELECT f.id, ${titlesSql('f', 'title')}, f.ano, ${titleKindSql('f')}
         FROM filmes f WHERE f.id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(marks.map((mark) => shown(mark.show))),
    )
    const byId = new Map(rows.map((row) => [text(row, 'id'), row]))
    return marks.flatMap(({ show, state, date }): StatedShow[] => {
      const row = byId.get(shown(show))
      if (!row) return []
      return [
        {
          show: shown(show),
          title: text(row, 'title'),
          ...secondOf(row, 'title'),
          year: numOrNull(row, 'ano'),
          ...titleKindOf(row),
          state,
          date,
        },
      ]
    })
  })

export interface ShowStatesResult {
  readonly person: string
  /** The newest first. */
  readonly shows: readonly StatedShow[]
}

/** The shows she paused or left. */
export const showStates = (input: {
  readonly person: string
}): Effect.Effect<
  ShowStatesResult,
  EngineError | SqliteError,
  PersonServices
> =>
  Effect.gen(function* () {
    const { slug } = yield* resolvePerson(input.person)
    const marks = yield* readShowStates(slug)
    const shows = yield* (yield* Sqlite).read((db) => statedShowsOf(db, marks))
    return { person: slug, shows }
  })
