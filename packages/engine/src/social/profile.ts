import { Effect } from 'effect'
import { profileApproval } from '../people/profile-approval.ts'
import { isIsoDate } from '../compat/text.ts'
import {
  existingUsers,
  DataStore,
  ENGINE_AUTHOR,
  accountByPerson,
  readAccounts,
  writeAccounts,
} from '../data/DataStore.ts'
import {
  formatMarkdown,
  parseMarkdown,
  isMapping,
  isSequence,
  pyStrValue,
  type YamlValue,
} from '../data/yaml.ts'
import {
  type PersonWriteError,
  type WrittenBy,
  savePersonAndSync,
  writePerson,
  type PersonServices,
} from '../people/actions.ts'
import {
  readPersonBySlug,
  favoritesOf,
  type FavoriteJson,
  resolvePerson,
} from '../people/people.ts'
import {
  AccountAccess,
  accountBehind,
  Run,
  type ResultCache,
} from '../runtime/Run.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  blockedPairs,
  claimedPeople,
  visibilityFor,
  type Viewer,
  type Visibility,
  hiddenNotice,
  profileTarget,
  type HiddenNotice,
  type ViewAs,
} from './visibility.ts'
import { readHouseholds } from '../households/Household.ts'
import { visibleListCount } from './lists.ts'
import { seenCounts } from './history.ts'

// Seguir (#597, map #459, ADR 0012): a Pessoa with her own Conta follows a public Perfil, one way and with no
// approval, and stops when she wants. Whom she follows is her document `follows/<slug>.md`:
//
//     ---
//     following:
//     - {person: beto, since: '2026-11-20'}
//     ---
//
// mirrored in the derived table `follows` (the rebuild step, the start-up reload and each write), which the
// Perfil's counts, the lists and the Feed (#598) read. A follow is a social item of the follower: who follows whom
// is read through `visibilityFor`, so a closed Perfil drops out of every list and count, except for her.

const FOLLOWS_FOLDER = 'follows'

/** How many Pessoas a page of followers or following has. */
export const FOLLOW_PAGE_SIZE = 50

/** One Pessoa she follows, since the day she began. */
interface Follow {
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
const readFollows = (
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
): Effect.Effect<
  readonly string[],
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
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
  const access = yield* accountBehind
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
const writeFollows = (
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

/** `follower` follows each of `others` from `today`; a follow she has
 * already keeps its `since`. Inside a transaction whose caller knows that
 * both have a Conta and no Bloqueio stands between them. */
export const addFollows = (
  db: Connection | null,
  follower: string,
  others: Iterable<string>,
  today: string,
): Effect.Effect<void, EngineError | SqliteError, DataStore> =>
  Effect.gen(function* () {
    const follows = yield* readFollows(follower)
    const had = new Set(follows.map((f) => f.person))
    const added = [...others]
      .filter((o) => !had.has(o))
      .map((person) => ({ person, since: today }))
    if (added.length > 0)
      yield* writeFollows(db, follower, [...follows, ...added])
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
    for (const [slug, others] of wanted)
      yield* addFollows(db, slug, others, today)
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
const followCounts = (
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

// The one-off of map #1151 (#1152, the owner's decision of 2026-12-08), run once on the data of that day, in three
// parts:
//
//   openEveryProfile   every Pessoa with her own Conta has a public Perfil
//   everyoneFollows    each of them follows every other, but for a pair
//                      with a Bloqueio either way; a follow she already
//                      had keeps its `since`
//   trimKeepers        one Conta stops keeping every Pessoa outside the
//                      Casas its own Pessoa is in that another Conta also
//                      has Acesso to
//
// Each one counts what it would change and, with `apply`, writes it: the documents in one store transaction (one
// row of `changes`, or one commit), the Acessos in one transaction of users.sqlite. A second run finds nothing to
// change and writes nothing. The outcome is counts only: never a name, a slug or an e-mail
// (`frontend/scripts/data-store.ts` prints it).

export interface OneOffInput {
  /** Writes the change; without it, only counts. */
  readonly apply?: boolean
}

/** The Pessoas that are a Conta's own (`self`), by slug, whose file is
 * there; none before users.sqlite. */
const ownPeople = Effect.gen(function* () {
  if (!(yield* existingUsers)) return []
  const slugs = yield* readAccounts((db) =>
    db
      .prepare('SELECT person FROM accounts ORDER BY person')
      .all()
      .map((row) => String(row['person'])),
  )
  const people = yield* Effect.forEach(slugs, (slug) =>
    readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null)),
  )
  return people.filter((person) => person !== null)
})

// --- 1. every Perfil public --------------------------------------------------

export interface ProfilesOpened {
  readonly applied: boolean
  /** The Pessoas with their own Conta. */
  readonly profiles: number
  /** How many had the Perfil closed: what the apply opens. */
  readonly closed: number
}

/** Opens the Perfil of every Pessoa with her own Conta. */
export const openEveryProfile = (input: OneOffInput = {}) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const apply = input.apply === true
    const count = Effect.gen(function* () {
      const people = yield* ownPeople
      return {
        profiles: people.length,
        closed: people.filter((person) => !person.profile.public),
      }
    })
    const before = yield* count
    if (!apply || before.closed.length === 0)
      return {
        applied: apply,
        profiles: before.profiles,
        closed: before.closed.length,
      } satisfies ProfilesOpened
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: 'ops: todo Perfil público (#1152)' },
      (db) =>
        Effect.gen(function* () {
          // Read again inside the write: what the app wrote since stays.
          const now = yield* count
          yield* Effect.forEach(
            now.closed,
            (person) =>
              savePersonAndSync(db, {
                ...person,
                profile: { ...person.profile, public: true },
              }),
            { discard: true },
          )
          return {
            applied: true,
            profiles: now.profiles,
            closed: now.closed.length,
          } satisfies ProfilesOpened
        }),
    )
  })

// --- 2. everyone follows everyone --------------------------------------------

export interface EveryoneFollowed {
  readonly applied: boolean
  /** The Pessoas with their own Conta. */
  readonly profiles: number
  /** The ordered pairs that may follow: all but those with a Bloqueio. */
  readonly pairs: number
  /** Pairs a Bloqueio, either way, leaves out. */
  readonly blocked: number
  /** Follows that were already there, kept with their `since`. */
  readonly existing: number
  /** Follows missing: what the apply adds, from today. */
  readonly added: number
  /** Documents the apply writes. */
  readonly documents: number
}

/** What each follower's document becomes, and the counts. */
const followPlan = Effect.gen(function* () {
  const today = (yield* Run).today
  const slugs = (yield* ownPeople).map((person) => person.slug)
  const blocks = yield* blockedPairs
  const counts = { pairs: 0, blocked: 0, existing: 0, added: 0 }
  const writes: { slug: string; follows: readonly Follow[] }[] = []
  for (const slug of slugs) {
    const follows = yield* readFollows(slug)
    const has = new Set(follows.map((f) => f.person))
    const missing: Follow[] = []
    for (const other of slugs) {
      if (other === slug) continue
      if (blocks.has(`${slug}\n${other}`)) counts.blocked += 1
      else {
        counts.pairs += 1
        if (has.has(other)) counts.existing += 1
        else missing.push({ person: other, since: today })
      }
    }
    counts.added += missing.length
    if (missing.length > 0)
      writes.push({ slug, follows: [...follows, ...missing] })
  }
  return { profiles: slugs.length, counts, writes }
})

/** Every Pessoa with her own Conta follows every other. */
export const everyoneFollows = (input: OneOffInput = {}) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const apply = input.apply === true
    const result = (plan: Effect.Success<typeof followPlan>) =>
      ({
        applied: apply,
        profiles: plan.profiles,
        ...plan.counts,
        documents: plan.writes.length,
      }) satisfies EveryoneFollowed
    const before = yield* followPlan
    if (!apply || before.writes.length === 0) return result(before)
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: 'ops: todos seguem todos (#1152)' },
      (db) =>
        Effect.gen(function* () {
          const plan = yield* followPlan
          yield* Effect.forEach(
            plan.writes,
            (write) => writeFollows(db, write.slug, write.follows),
            { discard: true },
          )
          return result(plan)
        }),
    )
  })

// --- 3. one Conta's keepers --------------------------------------------------

export interface TrimKeepersInput extends OneOffInput {
  /** The Conta, by the slug of its own Pessoa. */
  readonly account: string
}

export interface KeepersTrimmed {
  readonly applied: boolean
  /** The Pessoas the Conta keeps. */
  readonly kept: number
  /** Of them, those in a Casa of its own Pessoa: they stay. */
  readonly inHousehold: number
  /** Outside its Casas with no other Conta's Acesso: they stay, so no
   * Pessoa is left without one. */
  readonly onlyAccess: number
  /** Outside its Casas and with another Conta's Acesso: what the apply
   * drops. */
  readonly dropped: number
}

/** The Conta stops keeping whom it does not watch with and someone else
 * looks after. */
export const trimKeepers = (input: TrimKeepersInput) =>
  Effect.gen(function* () {
    const apply = input.apply === true
    const unknown = engineError(
      'invalid_usage',
      'nenhuma Conta é dessa Pessoa',
      'no_account',
    )
    if (!(yield* existingUsers)) return yield* unknown
    const home = new Set(
      (yield* readHouseholds)
        .filter((household) => household.members.includes(input.account))
        .flatMap((household) => household.members),
    )
    const trim = (db: Parameters<typeof accountByPerson>[0]) => {
      const account = accountByPerson(db, input.account)
      if (account === null) return null
      const kept = db
        .prepare(
          `SELECT person, EXISTS (
             SELECT 1 FROM person_access other
             WHERE other.person = pa.person AND other.account <> pa.account
           ) AS shared
           FROM person_access pa WHERE account = ? AND role = 'keeper'`,
        )
        .all(account.id)
        .map((row) => ({
          person: String(row['person']),
          shared: Number(row['shared']) === 1,
        }))
      const outside = kept.filter((row) => !home.has(row.person))
      const drop = outside.filter((row) => row.shared)
      if (apply) {
        const remove = db.prepare(
          `DELETE FROM person_access WHERE person = ? AND account = ? AND role = 'keeper'`,
        )
        for (const row of drop) remove.run(row.person, account.id)
      }
      return {
        applied: apply,
        kept: kept.length,
        inHousehold: kept.length - outside.length,
        onlyAccess: outside.length - drop.length,
        dropped: drop.length,
      } satisfies KeepersTrimmed
    }
    const result = yield* apply ? writeAccounts(trim) : readAccounts(trim)
    return result ?? (yield* unknown)
  })

// The Perfil (#591, map #459, ADR 0012): what anyone may read of a Pessoa with her own Conta, at `/u/<handle>`, and
// the switch she turns it off with on Meu gosto. The Perfil has her name, the day her Conta was made and how many
// public Diário entries and Listas she has, whom she follows and who follows her, her Favoritos (#1174) and, with
// her switch on, how much she saw (#2959, `history.ts`); the e-mail and the rest of her taste never. Not
// public, not claimed or not there: all answer `not_found`, so a handle tells nothing.

export interface PublicProfileInput {
  /** Her slug. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
  /** As one of her followers (#1683, "Como os outros me veem"); herself
   * when absent. Her closed or hidden Perfil is then `not_found`. */
  readonly as?: ViewAs
}

export interface PublicProfile {
  readonly handle: string
  readonly name: string
  /** The day her Conta was made. */
  readonly memberSince: string
  /** `false` only for her: a closed Perfil is seen by no one else. */
  readonly public: boolean
  /** Only for her: "Mostrar meu Histórico no Perfil" (#1743). */
  readonly showHistory?: boolean
  /** What the Perfil lists, as many as the viewer may see: the Listas (#595), the follows (#597) and what she saw
   * (`SeenCounts`, #2959), zero for anyone else with her Histórico off the Perfil. */
  readonly counts: {
    readonly lists: number
    readonly followers: number
    readonly following: number
    /** Filmes vistos. */
    readonly watched: number
    /** Vezes: the watches of those films in her Histórico (#1743). */
    readonly history: number
    /** Séries vistas. */
    readonly shows: number
  }
  /** Her Favoritos (#660), up to 4, in her order: public with the Perfil
   * (#1174). */
  readonly favorites: readonly FavoriteJson[]
  /** Only when an admin hid her Perfil (#603), which only she and the
   * admins then see: the notice. */
  readonly hidden?: HiddenNotice
}

const notFound = (handle: string) =>
  engineError('not_found', `nenhum Perfil se chama '${handle}'`)

/** Her Conta, by her slug; none before users.sqlite. */
const accountOf = (handle: string) =>
  Effect.gen(function* () {
    if (!(yield* existingUsers)) return null
    return yield* readAccounts((db) => accountByPerson(db, handle))
  })

/** Whether `person` has a Conta of her own, without which `publicProfile` finds
 * no Perfil, hers included, and she follows no one. A list of her follows does
 * not tell: to herself it is only empty. */
export const hasAccount = (person: string) =>
  Effect.map(accountOf(person), (account) => account !== null)

/** The Perfil `viewer` may see at `handle`. */
export const publicProfile = (
  input: PublicProfileInput,
): Effect.Effect<
  PublicProfile,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const account = yield* accountOf(input.handle)
    if (account === null) return yield* notFound(input.handle)
    const person = yield* readPersonBySlug(account.person).pipe(
      Effect.orElseSucceed(() => null),
    )
    const rule = yield* visibilityFor(input.viewer, input.as)
    if (person === null || !rule.canSeeProfile(person.slug))
      return yield* notFound(input.handle)
    const follows = yield* followCounts(rule, person.slug)
    const seen = yield* seenCounts({
      person: person.slug,
      viewer: input.viewer,
      ...(input.as !== undefined && { as: input.as }),
    })
    return {
      ...hiddenNotice(rule, profileTarget(person.slug)),
      handle: person.slug,
      name: person.name,
      memberSince: account.createdOn,
      public: person.profile.public,
      ...(input.viewer === person.slug && {
        showHistory: person.profile.showHistory,
      }),
      counts: {
        lists: yield* visibleListCount(person.slug, rule),
        ...follows,
        watched: seen.films,
        history: seen.viewings,
        shows: seen.shows,
      },
      favorites: yield* (yield* Sqlite).read((db) =>
        favoritesOf(db, person.slug),
      ),
    }
  })

const changeVisibility = (
  input: SetProfilePublicInput | SetShowHistoryInput,
  message: string,
  refusal: string,
) =>
  writePerson(input, `pessoa perfil ${input.person}: ${message}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const access = yield* AccountAccess
      if (access !== null && access.self !== person.slug)
        return yield* engineError('invalid_usage', refusal, 'not_self')
      const verify = yield* profileApproval
      yield* verify
      const key = 'public' in input ? 'public' : 'showHistory'
      const value = 'public' in input ? input.public : input.show
      const changed = person.profile[key] !== value
      if (changed)
        yield* savePersonAndSync(db, {
          ...person,
          profile: { ...person.profile, [key]: value },
        })
      return { person: person.slug, new: changed }
    }),
  )

type VisibilityInput = WrittenBy & { readonly person: string }
type VisibilityResult = { readonly person: string; readonly new: boolean }
type Public = { readonly public: boolean }
type Show = { readonly show: boolean }
export type SetProfilePublicInput = VisibilityInput & Public
export type SetProfilePublicResult = VisibilityResult & Public
export type SetShowHistoryInput = VisibilityInput & Show
export type SetShowHistoryResult = VisibilityResult & Show

/** Opens or closes her Perfil. Only her own Conta does it: a keeper never
 * makes a Pessoa public, nor hides her. Without a Conta (a script), as
 * asked. */
export const setProfilePublic = (
  input: SetProfilePublicInput,
): Effect.Effect<SetProfilePublicResult, PersonWriteError, PersonServices> =>
  Effect.map(
    changeVisibility(
      input,
      input.public ? 'público' : 'fechado',
      'só a própria Pessoa abre ou fecha o Perfil dela',
    ),
    (result) => ({ ...result, public: input.public }),
  )

/** "Mostrar meu Histórico no Perfil" (#1743; the "Já viu" switch of #1677): off, no one else sees her Histórico, imports and
 * Diário included, nor her watched marks, on the Perfil or in the Feed; the Perfil stays open with her Listas and the rest.
 * Only her own Conta does it, like the Perfil's switch. */
export const setShowHistory = (
  input: SetShowHistoryInput,
): Effect.Effect<SetShowHistoryResult, PersonWriteError, PersonServices> =>
  Effect.map(
    changeVisibility(
      input,
      `${input.show ? 'mostra' : 'esconde'} o Diário`,
      'só a própria Pessoa decide se mostra o Diário',
    ),
    (result) => ({ ...result, show: input.show }),
  )

// The document of a Convite de amizade (#3201, `friend-invite.ts`), `invites/<slug>.md`, beside the follows it makes.

export const INVITES_FOLDER = 'invites'

export const inviteFile = (slug: string) => `${INVITES_FOLDER}/${slug}.md`

interface Accepted {
  readonly person: string
  readonly day: string
}

export interface KeptInvite extends FriendInvite {
  readonly accepted: readonly Accepted[]
}

export interface FriendInvite {
  /** The secret the link carries. */
  readonly token: string
  /** The first day it no longer works. */
  readonly expiresOn: string
}

const decodeAccepted = (file: string, item: YamlValue) => {
  const fields = isMapping(item) ? item : new Map<string, YamlValue>()
  const person = fields.get('person')
  const day = pyStrValue(fields.get('day') ?? null)
  return typeof person === 'string' && isIsoDate(day)
    ? Effect.succeed({ person, day })
    : Effect.fail(engineError('invalid_data', `${file}: aceite inválido`))
}

export const readInvite = (
  slug: string,
): Effect.Effect<KeptInvite | null, EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = inviteFile(slug)
    const content = yield* store.read(path)
    if (content === null) return null
    const file = yield* store.locate(path)
    const { frontmatter } = yield* parseMarkdown(file, content)
    const fields = isMapping(frontmatter)
      ? frontmatter
      : new Map<string, YamlValue>()
    const token = fields.get('token')
    const expiresOn = pyStrValue(fields.get('expires_on') ?? null)
    const accepted = fields.get('accepted') ?? []
    if (
      typeof token !== 'string' ||
      !isIsoDate(expiresOn) ||
      !isSequence(accepted)
    )
      return yield* engineError('invalid_data', `${file}: convite inválido`)
    return {
      token,
      expiresOn,
      accepted: yield* Effect.forEach(accepted, (item) =>
        decodeAccepted(file, item),
      ),
    }
  })

export const writeInvite = (
  slug: string,
  { token, expiresOn, accepted }: KeptInvite,
) =>
  Effect.flatMap(DataStore, (store) =>
    store.write(
      inviteFile(slug),
      formatMarkdown(
        new Map<string, YamlValue>([
          ['token', token],
          ['expires_on', expiresOn],
          [
            'accepted',
            accepted.map(
              (a) =>
                new Map([
                  ['person', a.person],
                  ['day', a.day],
                ]),
            ),
          ],
        ]),
      ),
    ),
  )
