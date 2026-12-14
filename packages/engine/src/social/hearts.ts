// Curtidas (#601, map #459, ADR 0012): a Pessoa with her own Conta hearts a
// public entry of the Diário or a public Lista of someone else's that she
// sees, and takes the heart back. What she hearted is her document
// `hearts/<slug>.md`:
//
//     ---
//     hearts:
//     - {target: 'diary:2026-11-20-1', since: '2026-11-21'}
//     ---
//
// mirrored in the derived table `hearts` (the rebuild step, the start-up
// reload and each write), which `socialCounts` reads. A Curtida is an item
// of hers: the counts go through `visibilityFor`, so the hearts of a Perfil
// closed later count only for her.

import { Effect } from 'effect'
import { isIsoDate } from '../compat/parse.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { formatMarkdown, parseMarkdown } from '../data/markdown.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlValue,
} from '../data/yaml.ts'
import type { PersonWriteError, WrittenBy } from '../people/actions.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Connection, Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import { reactableTarget } from './targets.ts'
import { visibilityFor } from './visibility.ts'

const HEARTS_FOLDER = 'hearts'

/** One target she hearted, since the day she did. */
interface Heart {
  readonly target: string
  readonly since: string
}

const heartsFile = (slug: string) => `${HEARTS_FOLDER}/${slug}.md`

const decodeHeart = (file: string, item: YamlValue) => {
  const fields = isMapping(item) ? item : new Map<string, YamlValue>()
  const target = fields.get('target')
  const since = pyStrValue(fields.get('since') ?? null)
  if (typeof target !== 'string' || !isIsoDate(since))
    return Effect.fail(engineError('invalid_data', `${file}: Curtida inválida`))
  return Effect.succeed({ target, since })
}

/** What the Pessoa hearted, as her document keeps it; none without one. */
const readHearts = (
  slug: string,
): Effect.Effect<readonly Heart[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = heartsFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, text)
    const list = isMapping(frontmatter)
      ? (frontmatter.get('hearts') ?? [])
      : null
    if (!isSequence(list))
      return yield* engineError(
        'invalid_data',
        `${file}: 'hearts' não é uma lista`,
      )
    return yield* Effect.forEach(list, (item) => decodeHeart(file, item))
  })

/** Her rows of `hearts`, as her document has them. */
const syncHearts = (db: Connection, person: string, hearts: readonly Heart[]) =>
  Effect.gen(function* () {
    yield* db.run('DELETE FROM hearts WHERE person = ?', person)
    yield* db.runMany(
      'INSERT OR IGNORE INTO hearts (person, target, since) VALUES (?, ?, ?)',
      hearts.map((h) => [person, h.target, h.since]),
    )
  })

/** Her document, whole. */
const writeHearts = (slug: string, hearts: readonly Heart[]) =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      heartsFile(slug),
      formatMarkdown(
        new Map([
          [
            'hearts',
            hearts.map(
              (h) =>
                new Map([
                  ['target', h.target],
                  ['since', h.since],
                ]),
            ),
          ],
        ]),
      ),
    ),
  )

/** The person of `hearts/<slug>.md`. */
const heartsOwner = (path: string) =>
  path.slice(HEARTS_FOLDER.length + 1, -'.md'.length)

/** Takes the Curtidas on the targets that go out of every document but
 * those of `skip`, and out of the table (an account deletion, #606). */
export const forgetHearts = (
  db: Connection,
  goes: (target: string) => boolean,
  skip: ReadonlySet<string>,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    for (const path of yield* store.list(HEARTS_FOLDER)) {
      const person = heartsOwner(path)
      if (skip.has(person)) continue
      const hearts = yield* readHearts(person)
      const kept = hearts.filter((h) => !goes(h.target))
      if (kept.length === hearts.length) continue
      yield* writeHearts(person, kept)
      yield* syncHearts(db, person, kept)
    }
  })

/** Every `hearts/` document into the table (the rebuild step and the
 * start-up reload). */
export const loadHearts = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* db.run('DELETE FROM hearts')
    for (const path of yield* store.list(HEARTS_FOLDER)) {
      const person = heartsOwner(path)
      yield* syncHearts(db, person, yield* readHearts(person))
    }
  })

// --- heart and unheart -------------------------------------------------------

export interface HeartInput extends WrittenBy {
  /** `diary:<id>` or `list:<id>`. */
  readonly target: string
}

export interface HeartResult {
  readonly target: string
  /** Whether she hearts the target now. */
  readonly hearted: boolean
  /** Her document changed. */
  readonly new: boolean
}

/** Her own Pessoa: only a Conta hearts or comments. */
export const reactor = Effect.gen(function* () {
  const access = yield* AccountAccess
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta curte ou comenta',
      'no_account',
    )
  return access.self
})

/** Writes her document whole, and her rows when there is a database. */
const saveHearts = (
  input: HeartInput,
  message: string,
  self: string,
  change: (
    hearts: readonly Heart[],
  ) => Effect.Effect<readonly Heart[] | null, EngineError, Run>,
) =>
  Effect.flatMap(DataStore, (store) =>
    store.transactionFiles(
      { author: input.author ?? ENGINE_AUTHOR, message },
      (db) =>
        Effect.gen(function* () {
          const changed = yield* change(yield* readHearts(self))
          if (changed === null) return false
          yield* writeHearts(self, changed)
          if (db !== null) yield* syncHearts(db, self, changed)
          return true
        }),
    ),
  )

type Services = DataStore | Environment | Sqlite | ResultCache | Run

/** She hearts a public item of someone else's that she sees, from today;
 * twice is one Curtida. */
export const heart = (
  input: HeartInput,
): Effect.Effect<HeartResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const item = yield* reactableTarget(
      yield* visibilityFor(self),
      input.target,
    )
    if (item.owner === self)
      return yield* engineError(
        'invalid_usage',
        'ninguém curte o que é dela',
        'self_heart',
      )
    const changed = yield* saveHearts(
      input,
      `curtir ${input.target}`,
      self,
      (hearts) =>
        Effect.gen(function* () {
          if (hearts.some((h) => h.target === input.target)) return null
          const since = (yield* Run).today
          return [...hearts, { target: input.target, since }]
        }),
    )
    return { target: input.target, hearted: true, new: changed }
  })

/** She takes her heart back; one she did not give is no change. */
export const unheart = (
  input: HeartInput,
): Effect.Effect<HeartResult, PersonWriteError, Services> =>
  Effect.gen(function* () {
    const self = yield* reactor
    const changed = yield* saveHearts(
      input,
      `descurtir ${input.target}`,
      self,
      (hearts) =>
        Effect.succeed(
          hearts.some((h) => h.target === input.target)
            ? hearts.filter((h) => h.target !== input.target)
            : null,
        ),
    )
    return { target: input.target, hearted: false, new: changed }
  })
