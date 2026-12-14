// What a watch given in the app says besides its film and its Nota (#1742,
// map #1740): the day she watched it (today unless she says another day,
// or that she does not remember), "o que achou" with its spoiler mark,
// "só eu", and "já tinha visto" for a first watch in the app of a film she
// had seen before. They are optional parts of her `## Já vistos` line
// (`Person.ts`), outside the fato_id: editing them keeps the watch's id.

import { Effect } from 'effect'
import { pyIsoDate } from '../compat/parse.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Seen } from './Person.ts'

/** The longest "o que achou", in characters. */
export const WRITEUP_MAX = 20_000

/** The day of a new watch when the request says nothing. */
export const TODAY = 'today'

/** What a request says of a watch; a field left out keeps what it had. */
export interface WatchFields {
  /** `YYYY-MM-DD`, `today`, or `null` for "não lembro". */
  readonly watched?: string | null
  /** "Já tinha visto antes". */
  readonly rewatch?: boolean
  /** "O que achou", up to 20.000 letters; `null` or blank clears it. */
  readonly text?: string | null
  readonly spoiler?: boolean
  /** "Só eu". */
  readonly private?: boolean
}

/** The parts of a `Seen` these fields set. */
type WatchParts = Pick<
  Seen,
  'watched' | 'rewatch' | 'private' | 'spoiler' | 'text'
>

const invalid = (message: string) => engineError('invalid_usage', message)

/** The day she watched it: a date up to today, today, or none. */
const dayOf = (
  watched: string | null,
  today: string,
): Effect.Effect<string | undefined, EngineError> => {
  if (watched === null) return Effect.undefined
  if (watched === TODAY) return Effect.succeed(today)
  const day = pyIsoDate(watched)
  if (day === null)
    return Effect.fail(invalid(`data inválida: '${watched}' (AAAA-MM-DD)`))
  if (day > today) return Effect.fail(invalid(`'${day}' ainda não chegou`))
  return Effect.succeed(day)
}

/** The watch's parts after `fields`, over what `before` had. A day in the
 * future, a date out of format or a text over 20.000 letters is
 * `invalid_usage`. */
export const watchParts = (
  before: WatchParts,
  fields: WatchFields,
  today: string,
): Effect.Effect<WatchParts, EngineError> =>
  Effect.gen(function* () {
    const watched =
      fields.watched === undefined
        ? before.watched
        : yield* dayOf(fields.watched, today)
    const given = fields.text === undefined ? before.text : fields.text
    const text = given === null || given?.trim() === '' ? undefined : given
    if (text !== undefined && text.length > WRITEUP_MAX)
      return yield* invalid(`o que achou passa de ${WRITEUP_MAX} letras`)
    const rewatch = fields.rewatch ?? before.rewatch === true
    const isPrivate = fields.private ?? before.private === true
    const spoiler = (fields.spoiler ?? before.spoiler === true) && !!text
    return {
      ...(watched === undefined ? {} : { watched }),
      ...(rewatch ? { rewatch: true as const } : {}),
      ...(isPrivate ? { private: true as const } : {}),
      ...(spoiler ? { spoiler: true as const } : {}),
      ...(text === undefined ? {} : { text }),
    }
  })

/** The `Seen` without its watch parts. */
export const withoutWatch = <S extends Seen>({
  watched: _w,
  rewatch: _r,
  private: _p,
  spoiler: _s,
  text: _t,
  ...rest
}: S) => rest
