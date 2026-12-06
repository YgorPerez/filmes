// Inscrições de aviso [pushSubscription] (#578, map #457): the browsers a
// Pessoa gets Avisos on, one entry per push endpoint, in
// `push/<slug>.json` on the DataStore:
//
//     [{"endpoint": "https://...", "keys": {"p256dh": "...", "auth": "..."},
//       "created_on": "2026-11-20", "device": "Chrome no Android",
//       "kinds": ["reminder"]}]
//
// `kinds` are the Aviso kinds the browser takes; without it, every kind,
// also one a later map adds. An endpoint belongs to one Pessoa at a time:
// subscribing it for another moves it (a shared phone). Subscribing the
// same endpoint again for her replaces the keys and the device and keeps
// the date and the kinds. A file left empty is removed. Each write is one
// store transaction, signed by the caller: `author` when given (a link
// write signs as the Session's Dono), else the logged-in Pessoa.

import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { personFile } from '../people/people.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import { authorFor } from '../sessions/open.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { NOTIFICATION_KINDS } from './kinds/index.ts'

export const PUSH_FOLDER = 'push'

export interface PushKeys {
  readonly p256dh: string
  readonly auth: string
}

/** What the browser gives when it subscribes, and the device's label. */
export interface NewPushSubscription {
  readonly endpoint: string
  readonly keys: PushKeys
  /** A short label, "Chrome no Android" (`deviceLabel`). */
  readonly device: string
  /** The Aviso kinds it takes; omitted or null, every kind. */
  readonly kinds?: ReadonlyArray<string> | null
}

export interface PushSubscription {
  readonly endpoint: string
  readonly keys: PushKeys
  readonly created_on: string
  readonly device: string
  /** The Aviso kinds it takes; null, every kind. */
  readonly kinds: ReadonlyArray<string> | null
}

/** Who signs a write: the Pessoa's slug, else the logged-in one. */
export interface PushWriteOptions {
  readonly author?: string
}

type PushEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError | GitError,
  EngineServices | Run
>

/** Whether the subscription takes Avisos of `kind`. */
export const takesKind = (
  subscription: PushSubscription,
  kind: string,
): boolean => subscription.kinds === null || subscription.kinds.includes(kind)

const pushFile = (slug: string) => `${PUSH_FOLDER}/${slug}.json`

const invalid = (path: string) =>
  engineError('invalid_data', `${path} não é uma lista de Inscrições de aviso`)

const isText = (value: unknown): value is string => typeof value === 'string'

const decodeEntry = (entry: unknown): PushSubscription | null => {
  if (typeof entry !== 'object' || entry === null) return null
  const e = entry as Record<string, unknown>
  const keys = e['keys'] as Record<string, unknown> | null | undefined
  const kinds = e['kinds'] ?? null
  if (
    !isText(e['endpoint']) ||
    !isText(e['created_on']) ||
    !isText(e['device']) ||
    !isText(keys?.['p256dh']) ||
    !isText(keys?.['auth']) ||
    (kinds !== null && !(Array.isArray(kinds) && kinds.every(isText)))
  )
    return null
  return {
    endpoint: e['endpoint'],
    keys: { p256dh: keys['p256dh'], auth: keys['auth'] },
    created_on: e['created_on'],
    device: e['device'],
    kinds,
  }
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const parse = (path: string, text: string) => {
  const json = parseJson(text)
  const list = Array.isArray(json) ? json.map(decodeEntry) : [null]
  return list.every((s) => s !== null)
    ? Effect.succeed(list as PushSubscription[])
    : invalid(path)
}

const readFile = (path: string) =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(path)
    return text === null ? [] : yield* parse(path, text)
  })

const encodeEntry = (s: PushSubscription) => ({
  endpoint: s.endpoint,
  keys: { p256dh: s.keys.p256dh, auth: s.keys.auth },
  created_on: s.created_on,
  device: s.device,
  ...(s.kinds === null ? {} : { kinds: s.kinds }),
})

const writeFile = (path: string, list: ReadonlyArray<PushSubscription>) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    if (list.length === 0) return yield* store.remove(path)
    yield* store.write(
      path,
      `${JSON.stringify(list.map(encodeEntry), null, 2)}\n`,
    )
  })

/** Fails with `not_found` when the Pessoa has no file. */
const requirePerson = (slug: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* store.ready
    if ((yield* store.read(personFile(slug))) === null)
      return yield* engineError('not_found', `não há Pessoa '${slug}'`)
  })

const checkKinds = (kinds: ReadonlyArray<string> | null | undefined) => {
  const known = new Set(NOTIFICATION_KINDS.map((k) => k.name))
  const unknown = (kinds ?? []).filter((k) => !known.has(k))
  return unknown.length === 0
    ? Effect.void
    : engineError(
        'invalid_usage',
        `não há Aviso do tipo ${unknown.map((k) => `'${k}'`).join(', ')}`,
      )
}

/** One store transaction, signed by the caller. */
const write = <A>(
  message: string,
  options: PushWriteOptions,
  use: Effect.Effect<A, EngineError, EngineServices | Run>,
): PushEffect<A> =>
  Effect.gen(function* () {
    const author = yield* authorFor(
      options.author ?? (yield* Owner) ?? undefined,
    )
    return yield* (yield* DataStore).transactionFiles(
      { author, message },
      () => use,
    )
  })

/** Takes the endpoint out of every file but `keep`'s; the Pessoas whose
 * file had it. */
const removeEverywhere = (endpoint: string, keep: string | null) =>
  Effect.gen(function* () {
    const had: string[] = []
    for (const path of yield* (yield* DataStore).list(PUSH_FOLDER)) {
      if (!path.endsWith('.json') || path === keep) continue
      const list = yield* readFile(path)
      const rest = list.filter((s) => s.endpoint !== endpoint)
      if (rest.length === list.length) continue
      yield* writeFile(path, rest)
      had.push(path.slice(PUSH_FOLDER.length + 1, -'.json'.length))
    }
    return had
  })

const subscribed = (
  before: PushSubscription | undefined,
  next: NewPushSubscription,
  today: string,
): PushSubscription => ({
  endpoint: next.endpoint,
  keys: { p256dh: next.keys.p256dh, auth: next.keys.auth },
  created_on: before?.created_on ?? today,
  device: next.device,
  kinds: next.kinds !== undefined ? next.kinds : (before?.kinds ?? null),
})

/** Subscribes a browser for the Pessoa: the same endpoint replaces hers,
 * and leaves any other Pessoa. */
export const subscribePush = (
  person: string,
  subscription: NewPushSubscription,
  options: PushWriteOptions = {},
): PushEffect<PushSubscription> =>
  Effect.gen(function* () {
    yield* requirePerson(person)
    yield* checkKinds(subscription.kinds)
    const { today } = yield* Run
    const path = pushFile(person)
    return yield* write(
      `push subscribe ${person}`,
      options,
      Effect.gen(function* () {
        yield* removeEverywhere(subscription.endpoint, path)
        const list = yield* readFile(path)
        const at = list.findIndex((s) => s.endpoint === subscription.endpoint)
        const entry = subscribed(list[at], subscription, today)
        yield* writeFile(
          path,
          at === -1 ? [...list, entry] : list.with(at, entry),
        )
        return entry
      }),
    )
  })

/** The Pessoa's Inscrições de aviso, in the order she subscribed. */
export const pushSubscriptions = (
  person: string,
): Effect.Effect<ReadonlyArray<PushSubscription>, EngineError, DataStore> =>
  Effect.andThen(requirePerson(person), readFile(pushFile(person)))

/** Takes her browser out; true when she had it. */
export const unsubscribePush = (
  person: string,
  endpoint: string,
  options: PushWriteOptions = {},
): PushEffect<boolean> =>
  Effect.gen(function* () {
    yield* requirePerson(person)
    const path = pushFile(person)
    return yield* write(
      `push unsubscribe ${person}`,
      options,
      Effect.gen(function* () {
        const list = yield* readFile(path)
        const rest = list.filter((s) => s.endpoint !== endpoint)
        if (rest.length !== list.length) yield* writeFile(path, rest)
        return rest.length !== list.length
      }),
    )
  })

/** Sets the Aviso kinds her browser takes; null is every kind. Another
 * Pessoa's endpoint, or none, is `not_found`. */
export const setPushKinds = (
  person: string,
  endpoint: string,
  kinds: ReadonlyArray<string> | null,
  options: PushWriteOptions = {},
): PushEffect<PushSubscription> =>
  Effect.gen(function* () {
    yield* requirePerson(person)
    yield* checkKinds(kinds)
    const path = pushFile(person)
    return yield* write(
      `push kinds ${person}`,
      options,
      Effect.gen(function* () {
        const list = yield* readFile(path)
        const at = list.findIndex((s) => s.endpoint === endpoint)
        if (at === -1)
          return yield* engineError(
            'not_found',
            `${person} não tem essa Inscrição de aviso`,
          )
        const entry = { ...list[at]!, kinds }
        yield* writeFile(path, list.with(at, entry))
        return entry
      }),
    )
  })

/** Drops an endpoint the push service said is gone, from whoever has it;
 * the Pessoas who had it. Signed by the engine unless an author is given. */
export const dropPushSubscription = (
  endpoint: string,
  options: PushWriteOptions = {},
): PushEffect<ReadonlyArray<string>> =>
  write('push drop gone endpoint', options, removeEverywhere(endpoint, null))
