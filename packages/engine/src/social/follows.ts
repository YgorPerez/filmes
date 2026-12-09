// Seguir (#597, map #459, ADR 0012): a Pessoa with her own Conta follows a
// public Perfil, one way and with no approval, and stops when she wants.
// Whom she follows is her document `follows/<slug>.md`:
//
//     ---
//     following:
//     - {person: beto, since: '2026-11-20'}
//     ---
//
// mirrored in the derived table `follows` (the rebuild step, the start-up
// reload and each write), which the Perfil's counts, the lists and the Feed
// (#598) read. A follow is a social item of the follower: who follows whom
// is read through `visibilityFor`, so a closed Perfil drops out of every
// list and count, except for her.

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
import { readPersonBySlug } from '../people/people.ts'
import { AccountAccess } from '../runtime/AccountAccess.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { blockedPairs } from './moderation-data.ts'
import {
  claimedPeople,
  visibilityFor,
  type Viewer,
  type Visibility,
} from './visibility.ts'

const FOLLOWS_FOLDER = 'follows'

/** How many Pessoas a page of followers or following has. */
export const FOLLOW_PAGE_SIZE = 50

/** One Pessoa she follows, since the day she began. */
export interface Follow {
  readonly person: string
  readonly since: string
}

const followsFile = (slug: string) => `${FOLLOWS_FOLDER}/${slug}.md`

/** The follower's slug, from a file name under `follows/`. */
const followerOf = (path: string) =>
  path.slice(FOLLOWS_FOLDER.length + 1, -'.md'.length)

const decodeFollow = (file: string, item: YamlValue) => {
  const fields = isMapping(item) ? item : new Map<string, YamlValue>()
  const person = fields.get('person')
  const since = pyStrValue(fields.get('since') ?? null)
  if (typeof person !== 'string' || !isIsoDate(since))
    return Effect.fail(engineError('invalid_data', `${file}: Seguir inválido`))
  return Effect.succeed({ person, since })
}

/** Whom the Pessoa follows, as her document keeps them; none without one. */
export const readFollows = (
  slug: string,
): Effect.Effect<readonly Follow[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = followsFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, text)
    const list = isMapping(frontmatter)
      ? (frontmatter.get('following') ?? [])
      : null
    if (!isSequence(list))
      return yield* engineError(
        'invalid_data',
        `${file}: 'following' não é uma lista`,
      )
    return yield* Effect.forEach(list, (item) => decodeFollow(file, item))
  })

/** The Pessoas `slug` follows whose Perfil she may see now, by slug: a
 * closed Perfil and a Bloqueio drop out (#1156). */
export const followedBy = (
  slug: string,
): Effect.Effect<readonly string[], EngineError, DataStore | Environment> =>
  Effect.gen(function* () {
    const follows = yield* readFollows(slug)
    if (follows.length === 0) return []
    const rule = yield* visibilityFor(slug)
    return follows.map((f) => f.person).filter(rule.canSeeProfile)
  })

/** Her rows of `follows`, as her document has them. */
const syncFollows = (
  db: Connection,
  follower: string,
  follows: readonly Follow[],
) =>
  Effect.gen(function* () {
    yield* db.run('DELETE FROM follows WHERE follower = ?', follower)
    yield* Effect.forEach(
      follows,
      (f) =>
        db.run(
          'INSERT INTO follows (follower, followed, since) VALUES (?, ?, ?)',
          follower,
          f.person,
          f.since,
        ),
      { discard: true },
    )
  })

/** Every `follows/` document into the table (the rebuild step and the
 * start-up reload). */
export const loadFollows = (
  db: Connection,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* db.run('DELETE FROM follows')
    for (const path of yield* store.list(FOLLOWS_FOLDER)) {
      const follower = followerOf(path)
      yield* syncFollows(db, follower, yield* readFollows(follower))
    }
  })

/** The start-up reload of `follows`. */
export const reloadFollows: Effect.Effect<
  void,
  EngineError | SqliteError,
  Environment | Sqlite | DataStore
> = Effect.flatMap(Sqlite, (sqlite) => sqlite.write(loadFollows))

// --- follow and unfollow -----------------------------------------------------

export interface FollowInput extends WrittenBy {
  /** The slug of the Perfil. */
  readonly handle: string
}

export interface FollowResult {
  readonly handle: string
  /** Whether she follows the Perfil now. */
  readonly following: boolean
  /** Her document changed. */
  readonly new: boolean
}

/** Her own Pessoa: only a Conta follows. */
const follower = Effect.gen(function* () {
  const access = yield* AccountAccess
  if (access === null)
    return yield* engineError(
      'invalid_usage',
      'só quem entrou com a própria Conta segue um Perfil',
      'no_account',
    )
  return access.self
})

/** Writes her document whole, and her rows when there is a database. */
const saveFollows = (
  input: FollowInput,
  message: string,
  change: (
    follows: readonly Follow[],
    self: string,
  ) => Effect.Effect<readonly Follow[] | null, EngineError, Run>,
) =>
  Effect.gen(function* () {
    const self = yield* follower
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: input.author ?? ENGINE_AUTHOR, message },
      (db) =>
        Effect.gen(function* () {
          const changed = yield* change(yield* readFollows(self), self)
          if (changed === null) return false
          yield* writeFollows(db, self, changed)
          return true
        }),
    )
  })

/** Her document whole, and her rows when there is a database; inside a
 * transaction. */
export const writeFollows = (
  db: Connection | null,
  slug: string,
  follows: readonly Follow[],
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* store.write(
      followsFile(slug),
      formatMarkdown(
        new Map([
          [
            'following',
            follows.map(
              (f) =>
                new Map([
                  ['person', f.person],
                  ['since', f.since],
                ]),
            ),
          ],
        ]),
      ),
    )
    if (db !== null) yield* syncFollows(db, slug, follows)
  })

/** `follower` stops following `followed`, if she did; inside a
 * transaction (a Bloqueio, #603). */
export const dropFollow = (
  db: Connection | null,
  follower: string,
  followed: string,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const follows = yield* readFollows(follower)
    if (follows.some((f) => f.person === followed))
      yield* writeFollows(
        db,
        follower,
        follows.filter((f) => f.person !== followed),
      )
  })

/** Seguir da Casa (#1153): each Pessoa in `joining` and each other in
 * `members` follow each other both ways, from `today`, when both have their
 * own Conta and no Bloqueio stands between them either way. A follow she
 * has already keeps its `since`. Inside the Casa's transaction; `claimed`
 * is read before it, since it lives in users.sqlite. */
export const followAcross = (
  db: Connection | null,
  claimed: ReadonlySet<string>,
  joining: readonly string[],
  members: readonly string[],
  today: string,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const blocked = yield* blockedPairs
    const wanted = new Map<string, Set<string>>()
    const want = (a: string, b: string) => {
      const set = wanted.get(a) ?? new Set<string>()
      set.add(b)
      wanted.set(a, set)
    }
    for (const a of joining)
      for (const b of members)
        if (
          a !== b &&
          claimed.has(a) &&
          claimed.has(b) &&
          !blocked.has(`${a}\n${b}`)
        ) {
          want(a, b)
          want(b, a)
        }
    for (const [slug, others] of wanted) {
      const follows = yield* readFollows(slug)
      const had = new Set(follows.map((f) => f.person))
      const added = [...others]
        .filter((o) => !had.has(o))
        .map((person) => ({ person, since: today }))
      if (added.length > 0)
        yield* writeFollows(db, slug, [...follows, ...added])
    }
  })

/** The Pessoas with their own Conta, as a set, for `followAcross`. */
export const claimedSet: Effect.Effect<
  ReadonlySet<string>,
  EngineError,
  Environment
> = Effect.map(claimedPeople, (slugs) => new Set(slugs))

/** She follows the Perfil at `handle`, from today. Only a public Perfil,
 * not her own: anything else is `not_found`, as `publicProfile` answers. */
export const follow = (
  input: FollowInput,
): Effect.Effect<
  FollowResult,
  PersonWriteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.gen(function* () {
    const self = yield* follower
    if (input.handle === self)
      return yield* engineError(
        'invalid_usage',
        'ninguém segue o próprio Perfil',
        'self_follow',
      )
    const rule = yield* visibilityFor(self)
    if (!rule.canSeeProfile(input.handle))
      return yield* engineError(
        'not_found',
        `nenhum Perfil se chama '${input.handle}'`,
      )
    const changed = yield* saveFollows(
      input,
      `seguir ${input.handle}`,
      (follows) =>
        Effect.gen(function* () {
          if (follows.some((f) => f.person === input.handle)) return null
          const since = (yield* Run).today
          return [...follows, { person: input.handle, since }]
        }),
    )
    return { handle: input.handle, following: true, new: changed }
  })

/** She stops following `handle`; one she did not follow is no change. */
export const unfollow = (
  input: FollowInput,
): Effect.Effect<
  FollowResult,
  PersonWriteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.map(
    saveFollows(input, `deixar de seguir ${input.handle}`, (follows) =>
      Effect.succeed(
        follows.some((f) => f.person === input.handle)
          ? follows.filter((f) => f.person !== input.handle)
          : null,
      ),
    ),
    (changed) => ({ handle: input.handle, following: false, new: changed }),
  )

// --- reads ---------------------------------------------------------------------

export interface FollowListInput {
  /** The slug of the Perfil. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
  /** 1 and up; 1 when left out. */
  readonly page?: number
}

export interface FollowPerson {
  readonly handle: string
  readonly name: string
  /** The day the follow began. */
  readonly since: string
}

export interface FollowList {
  readonly handle: string
  readonly page: number
  /** How many the viewer may see, over every page. */
  readonly total: number
  /** Whether a later page has more. */
  readonly more: boolean
  readonly people: readonly FollowPerson[]
}

type Side = 'followers' | 'following'

/** The other end of each follow of `handle` the rule lets through: a
 * follow is the follower's item, and the one followed must be public too
 * (or the viewer), so a closed Perfil is named nowhere. Newest first; on
 * the same day, by handle. */
const visibleFollows = (
  db: Connection,
  rule: Visibility,
  handle: string,
  side: Side,
) =>
  Effect.map(
    side === 'followers'
      ? db.all(
          'SELECT follower AS other, follower, followed, since FROM follows WHERE followed = ? ORDER BY since DESC, follower',
          handle,
        )
      : db.all(
          'SELECT followed AS other, follower, followed, since FROM follows WHERE follower = ? ORDER BY since DESC, followed',
          handle,
        ),
    (rows) =>
      rows
        .filter(
          (row) =>
            rule.canSee({
              owner: String(row['follower']),
              visibility: 'public',
              hidden: false,
            }) && rule.canSeeProfile(String(row['followed'])),
        )
        .map((row) => ({
          handle: String(row['other']),
          since: String(row['since']),
        })),
  )

/** The Perfil at `handle` must be one the viewer sees. */
const visibleProfile = (rule: Visibility, handle: string) =>
  rule.canSeeProfile(handle)
    ? Effect.void
    : Effect.fail(
        engineError('not_found', `nenhum Perfil se chama '${handle}'`),
      )

/** How many follow her and whom she follows, as `viewer` may see; for
 * `publicProfile`, which has checked her Perfil already. */
export const followCounts = (
  rule: Visibility,
  handle: string,
): Effect.Effect<
  { readonly followers: number; readonly following: number },
  EngineError | SqliteError,
  Environment | Sqlite
> =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.all({
        followers: Effect.map(
          visibleFollows(db, rule, handle, 'followers'),
          (list) => list.length,
        ),
        following: Effect.map(
          visibleFollows(db, rule, handle, 'following'),
          (list) => list.length,
        ),
      }),
    ),
  )

const followList =
  (side: Side) =>
  (
    input: FollowListInput,
  ): Effect.Effect<
    FollowList,
    EngineError | SqliteError,
    DataStore | Environment | Sqlite
  > =>
    Effect.gen(function* () {
      const page = input.page ?? 1
      if (!Number.isInteger(page) || page < 1)
        return yield* engineError('invalid_usage', `página inválida: ${page}`)
      const rule = yield* visibilityFor(input.viewer)
      yield* visibleProfile(rule, input.handle)
      const sqlite = yield* Sqlite
      const all = yield* sqlite.read((db) =>
        visibleFollows(db, rule, input.handle, side),
      )
      const start = (page - 1) * FOLLOW_PAGE_SIZE
      const people = yield* Effect.forEach(
        all.slice(start, start + FOLLOW_PAGE_SIZE),
        (f) =>
          Effect.map(readPersonBySlug(f.handle), (person) => ({
            handle: f.handle,
            name: person.name,
            since: f.since,
          })),
      )
      return {
        handle: input.handle,
        page,
        total: all.length,
        more: start + FOLLOW_PAGE_SIZE < all.length,
        people,
      }
    })

/** Who follows the Perfil at `handle`, a page at a time. */
export const followers = followList('followers')

/** Whom the Perfil at `handle` follows, a page at a time. */
export const following = followList('following')
