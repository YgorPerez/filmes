import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import { ROWS_PER_TURN } from './service-agreement.ts'

// What the Finder knows of a Pessoa's MyAnimeList (#4199), which it never reads: what her last file said of each entry and what
// it sent since. `connected-services/<slug>/myanimelist-sends.json`; it goes as she disconnects.

const State = Schema.Literals([
  'planned',
  'watching',
  'paused',
  'left',
  'completed',
])
const Fields = Schema.Struct({
  status: State,
  progress: Schema.Int,
  /** From 1 to 10; 0 for none. */
  score: Schema.Int,
})
export type MalFields = typeof Fields.Type
export type MalField = keyof MalFields
const Some = Schema.Array(Schema.Literals(['status', 'progress', 'score']))

const Entry = Schema.Struct({
  /** What is there, as far as the Finder knows; null: no entry. */
  known: Schema.NullOr(Fields),
  /** The Título (tt...). */
  title: Schema.optionalKey(Schema.String),
  rewatching: Schema.optionalKey(Schema.Literal(true)),
  /** The Finder's Nota and state of the title when the file came, or at the
   * last write: until they change, hers there stands. */
  was: Schema.optionalKey(
    Schema.Struct({ score: Schema.Int, state: Schema.NullOr(State) }),
  ),
  /** What her file said before the Finder's first write; null: no entry, so
   * the Finder created it. */
  before: Schema.optionalKey(Schema.NullOr(Fields)),
  /** The fields that are as the Finder wrote them. */
  sent: Schema.optionalKey(Some),
  /** The ones an undo puts back. */
  touched: Schema.optionalKey(Some),
  /** The ones of a write nobody answered, which goes again; empty for a
   * removal. */
  open: Schema.optionalKey(Some),
  /** The ones that left the Finder with a service she disconnected. She took
   * nothing out, so what the Finder wrote of them stays there, until the Finder
   * has them again. */
  lost: Schema.optionalKey(Some),
  /** What the Finder had when she undid: it does not go until it changes. */
  held: Schema.optionalKey(
    Schema.Struct({
      progress: Schema.Int,
      score: Schema.Int,
      state: Schema.NullOr(State),
    }),
  ),
  /** `left`: she wants it out; `refused`: MyAnimeList takes no entry of it, or
   * not what the Finder had for it. Either waits for another file. */
  out: Schema.optionalKey(Schema.Literals(['left', 'refused'])),
  /** When she said it is not there. */
  sure: Schema.optionalKey(Schema.Finite),
})
export type MalEntry = typeof Entry.Type

const Row = Schema.Struct({ id: Schema.Int, ...Entry.fields })
const Head = Schema.Struct({
  /** When she brought her last file, in milliseconds; null: it waits for one. */
  file: Schema.NullOr(Schema.Finite),
  /** How many times she disconnected a service: a send that runs by then has
   * what that one brought, and starts over. */
  forgot: Schema.optionalKey(Schema.Int),
  /** The first send, from which the undo counts. */
  since: Schema.optionalKey(Schema.Finite),
  /** The last one. */
  last: Schema.optionalKey(Schema.Finite),
  /** How many entries wait for the next sync. */
  left: Schema.optionalKey(Schema.Int),
  /** The entries that wait for her word. */
  asks: Schema.optionalKey(
    Schema.Array(Schema.Struct({ id: Schema.Int, title: Schema.String })),
  ),
  /** She asked for the undo; `held`: what she had by then is kept back. */
  undoing: Schema.optionalKey(Schema.Literals(['asked', 'held'])),
  /** How many entries the last undo could not put back. */
  stayed: Schema.optionalKey(Schema.Int),
})
export type MalRecord = typeof Head.Type & {
  readonly entries: ReadonlyMap<number, MalEntry>
}

const pathOf = (slug: string) =>
  `connected-services/${slug}/myanimelist-sends.json`
const parse = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({ ...Head.fields, entries: Schema.Array(Schema.Unknown) }),
  ),
)
const decode = Schema.decodeUnknownEffect(Schema.Array(Row))

export const readSends = Effect.fnUntraced(function* (slug: string) {
  const body = yield* (yield* DataStore).read(pathOf(slug))
  if (body === null) return null
  const invalid = () =>
    engineError('invalid_data', 'registro do MyAnimeList inválido')
  const { entries: rows, ...head } = yield* Effect.mapError(
    parse(body),
    invalid,
  )
  const entries = new Map<number, MalEntry>()
  for (let at = 0; at < rows.length; at += ROWS_PER_TURN) {
    yield* Effect.yieldNow
    const part = rows.slice(at, at + ROWS_PER_TURN)
    for (const { id, ...entry } of yield* Effect.mapError(
      decode(part),
      invalid,
    ))
      entries.set(id, entry)
  }
  return { ...head, entries } satisfies MalRecord
})

/** What a send goes by: it plans again once this is another one. */
export const basisOf = ({
  file,
  forgot = 0,
}: Pick<MalRecord, 'file' | 'forgot'>) => `${file} ${forgot}`

/** The same, of what is kept: all of the entries are not read for it. */
export const basisNow = (slug: string) =>
  Effect.flatMap(DataStore, (store) =>
    Effect.map(store.read(pathOf(slug)), (body) => {
      const head = body?.slice(0, body.indexOf('"entries":')) ?? ''
      const number = (field: string) => {
        const at = new RegExp(`"${field}":(\\d+)`).exec(head)
        return at && Number(at[1])
      }
      return basisOf({
        file: number('file'),
        forgot: number('forgot') ?? 0,
      })
    }),
  )

export const writeSends = (slug: string, { entries, ...head }: MalRecord) =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      pathOf(slug),
      JSON.stringify({
        ...head,
        entries: [...entries].map(([id, entry]) => ({ id, ...entry })),
      }) + '\n',
    ),
  )

/** Whether the last sync, or an undo, did not get to the end of it. */
export const hasLeft = (slug: string) =>
  Effect.map(
    readSends(slug),
    (record) =>
      record !== null &&
      ((record.left ?? 0) > 0 || record.undoing !== undefined),
  )

/** She disconnected: what waits, what went and what the file said there. */
export const forgetSends = (slug: string) =>
  Effect.flatMap(DataStore, (store) => store.remove(pathOf(slug)))

/** She took her file out of the Finder: nothing goes until another one. What
 * was sent may still be undone. */
export const dropFile = Effect.fnUntraced(function* (slug: string) {
  const record = yield* readSends(slug)
  if (record === null) return
  const { asks: _asks, left: _left, ...rest } = record
  const entries = new Map(
    [...record.entries].filter(([, { touched }]) => touched?.length),
  )
  if (entries.size > 0)
    yield* writeSends(slug, { ...rest, file: null, entries })
  else yield* forgetSends(slug)
})
