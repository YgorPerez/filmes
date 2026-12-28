import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { SERVICE_IDS } from '../sources/service-ids.ts'

// Pausado [paused] and Larguei [left] (#4190): what a Pessoa says of a Série de TV she stopped watching. Her
// `show-states/<slug>.json` on the DataStore is a list, the newest first, of one mark per show. It is no Fato: the
// Recomendação only leaves out what she left.

export const SHOW_STATES = ['paused', 'left'] as const
export type ShowState = (typeof SHOW_STATES)[number]

const Mark = Schema.Struct({
  /** The Série de TV (tt...), the entry shown of the work. */
  show: Schema.String,
  state: Schema.Literals(SHOW_STATES),
  /** The day she said it. */
  date: Schema.String,
  /** The instant she said it, in ms. */
  at: Schema.Finite,
  /** The connected service it came from (#4197), which takes it back when she
   * disconnects; absent on hers. */
  source: Schema.optionalKey(Schema.Literals(SERVICE_IDS)),
})
export type ShowStateMark = typeof Mark.Type

const decode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Mark)),
)

const FOLDER = 'show-states'
export const showStatesFile = (slug: string) => `${FOLDER}/${slug}.json`

/** The marks of a file's text; `file` names it in an error. */
export const parseShowStates = (
  file: string,
  text: string,
): Effect.Effect<readonly ShowStateMark[], EngineError> =>
  Effect.mapError(decode(text), () =>
    engineError(
      'invalid_data',
      `${file}: não é uma lista de estados de séries`,
    ),
  )

/** Her marks, the newest first; none without a file. */
export const readShowStates = (
  slug: string,
): Effect.Effect<readonly ShowStateMark[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = showStatesFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    return yield* parseShowStates(yield* store.locate(path), text)
  })

/** Writes her marks whole; none removes the file. */
export const writeShowStates = (
  slug: string,
  marks: readonly ShowStateMark[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    marks.length === 0
      ? store.remove(showStatesFile(slug))
      : store.write(
          showStatesFile(slug),
          `${JSON.stringify(
            marks.toSorted((a, b) => b.at - a.at),
            null,
            2,
          )}\n`,
        ),
  )

/** Takes out her marks that `ended` says are over. */
export const endShowStates = Effect.fnUntraced(function* (
  slug: string,
  ended: (mark: ShowStateMark) => boolean,
) {
  const marks = yield* readShowStates(slug)
  const left = marks.filter((mark) => !ended(mark))
  if (left.length < marks.length) yield* writeShowStates(slug, left)
})
