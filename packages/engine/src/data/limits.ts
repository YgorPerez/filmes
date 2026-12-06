// Write limits per Conta (#527, map #458): with open sign-up, one account or
// a script must not fill the store. Every store transaction of a run with a
// Conta (`AccountAccess`) takes a token from her bucket, before the write
// lock: the bucket holds `[writes] burst`, refills `per_minute` a minute, and
// no more than `per_minute` writes go in any minute. Over it the write is
// `rate_limited` and nothing is written. An admin (`admin: true` on her
// Pessoa) is never refused; a run with no Conta (a script, the start-up
// reload, the Session link) has no bucket.
//
// With `FILMES_MAINTENANCE=1` (the cutover to users.sqlite, #483) the same
// wrapper refuses every transaction, admin and script included, with
// `maintenance`: the store is being copied, and a write would be lost. The
// start-up reload writes only the derived database, so the app still comes
// up and serves reads.
//
// The buckets live in the process, by the clock (`Clock`, so a test runs on
// the TestClock): a restart, or the other container of a blue-green swap,
// starts them full. The quotas, which must survive both, are counted from the
// data (`people/quotas.ts`). Numbers in `config/limits.toml`.

import { Clock, Effect, Layer, Schema } from 'effect'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Environment } from '../runtime/Environment.ts'
import { accountByPerson, readAccounts } from './accounts.ts'
import { DataStore, type DataStoreShape } from './DataStore.ts'
import { parseMarkdown } from './markdown.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
} from './yaml.ts'

const Positive = Schema.Int.check(Schema.isGreaterThan(0))
const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

/** `config/limits.toml`. */
const Limits = Schema.Struct({
  writes: Schema.Struct({ per_minute: Positive, burst: Positive }),
  quotas: Schema.Struct({
    people: Count,
    open_sessions: Count,
    imports_per_day: Count,
  }),
  sign_ups: Schema.Struct({ per_hour_per_ip: Positive }),
})

export type Limits = typeof Limits.Type

/** The limits as `config/limits.toml` has them, for the edges (the login
 * callback counts sign-ups by them). */
export const accountLimits: Effect.Effect<Limits, EngineError, Environment> =
  Effect.flatMap(Environment, (env) => env.readConfig('limits', Limits))

/** Whether the Pessoa is an admin, from her document. */
const isAdmin = (
  store: Pick<DataStoreShape, 'read'>,
  person: string,
): Effect.Effect<boolean, EngineError> =>
  Effect.gen(function* () {
    if (person === '') return false
    const path = `people/${person}.md`
    const text = yield* store.read(path)
    if (text === null) return false
    const { frontmatter } = yield* parseMarkdown(path, text)
    return isMapping(frontmatter) && pyTruthy(frontmatter.get('admin') ?? null)
  })

const MINUTE = 60_000

interface Bucket {
  tokens: number
  /** When `tokens` was counted. */
  at: number
  /** The writes of the last minute, oldest first. */
  recent: number[]
}

/** Buckets idle this long are full and forgotten. */
const FORGET_AFTER = 10 * MINUTE

/** Takes a token from the Conta's bucket, if there is one to take. */
const take = (
  buckets: Map<string, Bucket>,
  account: string,
  now: number,
  { per_minute, burst }: Limits['writes'],
): boolean => {
  const bucket = buckets.get(account) ?? { tokens: burst, at: now, recent: [] }
  bucket.tokens = Math.min(
    burst,
    bucket.tokens + ((now - bucket.at) * per_minute) / MINUTE,
  )
  bucket.at = now
  bucket.recent = bucket.recent.filter((time) => time > now - MINUTE)
  buckets.set(account, bucket)
  if (bucket.tokens < 1 || bucket.recent.length >= per_minute) return false
  bucket.tokens -= 1
  bucket.recent.push(now)
  if (buckets.size > 1000)
    for (const [key, other] of buckets)
      if (now - other.at > FORGET_AFTER) buckets.delete(key)
  return true
}

const inMaintenance = engineError(
  'maintenance',
  'O filmes está em manutenção e não grava nada agora. Tente de novo em alguns minutos.',
)

const refused = (perMinute: number) =>
  engineError(
    'rate_limited',
    `Muitas gravações seguidas: o limite é de ${perMinute} por minuto. Espere um pouco e tente de novo.`,
  )

/** The store underneath, with each transaction of a Conta admitted by her
 * bucket first, and none in maintenance. */
export const limitWrites: Layer.Layer<
  DataStore,
  never,
  DataStore | Environment
> = Layer.effect(
  DataStore,
  Effect.gen(function* () {
    const store = yield* DataStore
    const env = yield* Environment
    const buckets = new Map<string, Bucket>()
    const admit = Effect.gen(function* () {
      if (env.maintenance) return yield* inMaintenance
      const access = yield* AccountAccess
      if (access === null) return
      const { writes } = yield* env.readConfig('limits', Limits)
      const now = yield* Clock.currentTimeMillis
      if (take(buckets, access.account, now, writes)) return
      if (yield* isAdmin(store, access.self)) return
      return yield* refused(writes.per_minute)
    })
    return DataStore.of({
      ...store,
      transaction: (options, use) =>
        Effect.andThen(admit, store.transaction(options, use)),
      transactionFiles: (options, use) =>
        Effect.andThen(admit, store.transactionFiles(options, use)),
    })
  }),
)

// --- quotas ------------------------------------------------------------------
//
// Counted from the data when a Conta is about to go over, so a restart
// forgets nothing: the Pessoas she keeps (`person_access`, `keeper`), the
// Sessions whose Dono is her own Pessoa and that have no Feedback nor
// `deleted_on`, and the import files recorded today in the Pessoas she has
// Acesso to. Over one, `quota_exceeded` with a reason naming it.

/** Who a quota is counted for: a Conta and her own Pessoa. */
interface Holder {
  readonly account: string
  readonly self: string
}

type Quota = keyof Limits['quotas']

/** The quota's number for the holder, or null when she has none (no Conta,
 * or an admin). */
const quotaFor = (
  holder: Holder | null,
  quota: Quota,
): Effect.Effect<number | null, EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    if (holder === null) return null
    if (yield* isAdmin(yield* DataStore, holder.self)) return null
    return (yield* accountLimits).quotas[quota]
  })

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`

const MESSAGES: Record<Quota, (n: number) => string> = {
  people: (n) =>
    `Esta conta já cuida de ${plural(n, 'Pessoa', 'Pessoas')}, o limite. Tire uma antes de criar outra.`,
  open_sessions: (n) =>
    `Esta conta já tem ${plural(n, 'Sessão aberta', 'Sessões abertas')}, o limite. Conte como foi ou exclua uma antes de abrir outra.`,
  imports_per_day: (n) =>
    `Esta conta já fez ${plural(n, 'import', 'imports')} hoje, o limite. Tente de novo amanhã.`,
}

const REASONS = {
  people: 'people_quota',
  open_sessions: 'sessions_quota',
  imports_per_day: 'imports_quota',
} as const

/** Fails when `count` (run only for a holder with a quota) reached it. */
const within = <R>(
  holder: Holder | null,
  quota: Quota,
  count: Effect.Effect<number, EngineError, R>,
): Effect.Effect<void, EngineError, R | DataStore | Environment> =>
  Effect.gen(function* () {
    const limit = yield* quotaFor(holder, quota)
    if (limit === null || (yield* count) < limit) return
    return yield* engineError(
      'quota_exceeded',
      MESSAGES[quota](limit),
      REASONS[quota],
    )
  })

/** The request's Conta, as a holder. */
const requestHolder: Effect.Effect<Holder | null> = Effect.map(
  AccountAccess,
  (access) =>
    access === null ? null : { account: access.account, self: access.self },
)

/** The Conta that is the Pessoa, if any. */
const holderOf = (person: string) =>
  readAccounts((db) => {
    const account = accountByPerson(db, person)
    return account === null ? null : { account: account.id, self: person }
  })

const keptCount = (holder: Holder) =>
  readAccounts((db) =>
    Number(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM person_access WHERE account = ? AND role = 'keeper'",
        )
        .get(holder.account)?.['n'] ?? 0,
    ),
  )

/** Refuses a new Pessoa the Conta would keep past `[quotas] people`: the
 * request's Conta, or, for a guest of the Session link, the Conta of
 * `owner`, the Session's Dono. */
export const checkPeopleQuota = (owner?: string | null) =>
  Effect.gen(function* () {
    const holder =
      owner === undefined
        ? yield* requestHolder
        : owner === null
          ? null
          : yield* holderOf(owner)
    yield* within(
      holder,
      'people',
      holder === null ? Effect.succeed(0) : keptCount(holder),
    )
  })

/** A document's frontmatter, or an empty mapping. */
const frontOf = (
  store: DataStoreShape,
  path: string,
): Effect.Effect<YamlMapping, EngineError> =>
  Effect.gen(function* () {
    const text = yield* store.read(path)
    if (text === null) return new Map()
    const { frontmatter } = yield* parseMarkdown(path, text)
    return isMapping(frontmatter) ? frontmatter : new Map()
  })

/** Refuses a new Session past `[quotas] open_sessions` of the request's
 * Conta. */
export const checkOpenSessionsQuota = Effect.gen(function* () {
  const holder = yield* requestHolder
  const store = yield* DataStore
  yield* within(
    holder,
    'open_sessions',
    Effect.gen(function* () {
      let open = 0
      for (const path of yield* store.list('sessions')) {
        if (!path.endsWith('.md')) continue
        const front = yield* frontOf(store, path)
        if (
          front.get('owner') === holder?.self &&
          !pyTruthy(front.get('feedback') ?? null) &&
          !pyTruthy(front.get('deleted_on') ?? null)
        )
          open += 1
      }
      return open
    }),
  )
})

/** Refuses a new import file past `[quotas] imports_per_day` of the
 * request's Conta: the files recorded `today` in the Pessoas she has Acesso
 * to, but those of kind `skip` (a snapshot that replaces the last one). */
export const checkImportsQuota = (today: string, skip: string) =>
  Effect.gen(function* () {
    const holder = yield* requestHolder
    const store = yield* DataStore
    yield* within(
      holder,
      'imports_per_day',
      Effect.gen(function* () {
        const people = yield* readAccounts((db) =>
          db
            .prepare('SELECT person FROM person_access WHERE account = ?')
            .all(holder?.account ?? '')
            .map((row) => String(row['person'])),
        )
        let count = 0
        for (const person of people) {
          const records = (yield* frontOf(store, `people/${person}.md`)).get(
            'imports',
          )
          if (!isSequence(records)) continue
          for (const record of records)
            if (
              isMapping(record) &&
              pyStrValue(record.get('date') ?? null) === today &&
              record.get('kind') !== skip
            )
              count += 1
        }
        return count
      }),
    )
  })
