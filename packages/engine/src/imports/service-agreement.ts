import { Effect, Schema } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { engineError } from '../runtime/EngineError.ts'
import { SERVICE_IDS, type ServiceId } from '../sources/service-ids.ts'

// The Finder and each account have their own observation. A successful write
// predicts the next observation, so an echo with a different date is harmless.
const Value = Schema.Union([
  Schema.Int,
  Schema.Literals([
    'watched',
    'planned',
    'watching',
    'completed',
    'paused',
    'left',
  ]),
  Schema.Null,
])
const Field = Schema.Struct({
  id: Schema.String,
  part: Schema.optionalKey(Schema.String),
  kind: Schema.Literals(['film', 'show', 'episode']),
  field: Schema.Literals(['rated', 'watched', 'state']),
  value: Value,
  at: Schema.NullOr(Schema.String),
})
const Origin = Schema.Literals(['finder', ...SERVICE_IDS])
const Row = Schema.Struct({
  /** The Finder changed since the write-only connection was established. */
  pending: Schema.optionalKey(Schema.Boolean),
  ...Field.fields,
  origin: Origin,
  instant: Schema.Finite,
  /** The last read before a send. A delta can leave that stale image in place. */
  awaiting: Schema.optionalKey(Schema.Record(Schema.String, Value)),
  observed: Schema.Record(Schema.String, Value),
})
export type Observation = typeof Field.Type
export type Agreement = typeof Row.Type
export type Ledger = Map<string, Agreement>
export type Snapshot = Map<string, Observation>
export const key = (item: Observation) =>
  item.field + ' ' + item.id + (item.part ? ' ' + item.part : '')
const path = (slug: string) => 'connected-services/' + slug + '/agreement.json'
const decode = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(Row)),
)
export const agreements = Effect.fnUntraced(function* (slug: string) {
  const body = yield* (yield* DataStore).read(path(slug))
  const rows =
    body === null
      ? []
      : yield* decode(body).pipe(
          Effect.mapError(() =>
            engineError('invalid_data', 'registro de sincronização inválido'),
          ),
        )
  return new Map(rows.map((row) => [key(row), row]))
})
export const keep = Effect.fnUntraced(function* (slug: string, ledger: Ledger) {
  const store = yield* DataStore
  if (ledger.size)
    yield* store.write(path(slug), JSON.stringify([...ledger.values()]) + '\n')
  else yield* store.remove(path(slug))
})

export function compare(
  ledger: Ledger,
  origin: ServiceId | 'finder',
  snapshot: Snapshot,
  now: number,
  whole = false,
) {
  for (const [place, row] of ledger)
    if (
      (row.observed[origin] != null || row.awaiting?.[origin] !== undefined) &&
      !snapshot.has(place)
    )
      snapshot.set(place, {
        id: row.id,
        ...(row.part && { part: row.part }),
        field: row.field,
        kind: row.kind,
        value: null,
        at: null,
      })
  for (const [place, change] of snapshot) {
    const old = ledger.get(place)
    const stale = old?.awaiting?.[origin]
    if (
      !whole &&
      stale !== undefined &&
      stale === change.value &&
      old?.observed[origin] !== change.value
    )
      continue
    const awaiting = { ...old?.awaiting }
    delete awaiting[origin]
    if (old?.observed[origin] === change.value) {
      if (stale !== undefined) ledger.set(place, { ...old, awaiting })
      continue
    }
    const observed = { ...old?.observed, [origin]: change.value }
    const remote = Date.parse(change.at ?? '')
    const changedList =
      origin === 'simkl' &&
      change.field === 'state' &&
      old?.observed[origin] != null
    const instant =
      (origin === 'finder' && old !== undefined) ||
      change.value === null ||
      changedList
        ? now
        : Number.isFinite(remote)
          ? remote
          : 0
    const wins =
      !old ||
      instant > old.instant ||
      (instant === old.instant &&
        (origin === 'finder' || old.origin === origin))
    ledger.set(
      place,
      wins
        ? {
            ...change,
            origin,
            instant,
            observed,
            awaiting,
            pending: old?.value !== change.value || !!old?.pending,
          }
        : { ...old, observed, awaiting },
    )
  }
}

// A disconnect is not a deletion to pass on. Only another account that
// already has this value can own it now. A local line that remains will be
// observed afresh on the next run.
export const forgetAgreement = Effect.fnUntraced(function* (
  slug: string,
  id: ServiceId,
) {
  const ledger = yield* agreements(slug)
  if (!ledger.size) return
  for (const [place, row] of ledger) {
    const { [id]: _gone, ...observed } = row.observed
    const awaiting = { ...row.awaiting }
    delete awaiting[id]
    const origin =
      row.origin === id
        ? SERVICE_IDS.find(
            (other) => other !== 'myanimelist' && observed[other] === row.value,
          )
        : row.origin
    if (!origin) ledger.delete(place)
    else
      ledger.set(place, {
        ...row,
        origin,
        awaiting,
        observed,
        ...(id === 'myanimelist' && { pending: false }),
      })
  }
  yield* keep(slug, ledger)
})
