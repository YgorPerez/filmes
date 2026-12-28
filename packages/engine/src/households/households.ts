import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { Context, Effect, Result } from 'effect'
import {
  accountByPerson,
  authorOf,
  DataStore,
  readAccounts,
  writeAccounts,
} from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { casefold, personSlug, pyStrip } from '../compat/text.ts'
import { readPeople, resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import {
  checkPresetFields,
  type PresetFields,
} from '../recommendation/programs.ts'
import {
  type Environment,
  Environment as RuntimeEnvironment,
  engineError,
  type EngineError,
  Today,
} from '../runtime/EngineError.ts'
import { AccountAccess, ownSignIn, Run } from '../runtime/Run.ts'
import { claimedSet, followAcross } from '../social/profile.ts'
import { profileApproval } from '../people/profile-approval.ts'
import {
  type Connection,
  otherReleases,
  releasesIn,
  type SqliteError,
  Sqlite,
} from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import {
  collectionFile,
  readHouseholdOffers,
  COLLECTION_FORMATS,
  readCollection,
  type CollectionFormat,
  type StoredCollection,
} from './collection-file.ts'
import {
  readHouseholdFile,
  readHouseholds,
  writeHousehold,
  removeHousehold,
  membership,
  newcomersOf,
  withNewcomers,
  tvGrants,
  withTvGrants,
  type Household,
} from './Household.ts'
import { presenteName } from '../sessions/history.ts'
import { text } from '../sqlite/row.ts'
import { seal, sealedOf, sealingKey, unseal, type Sealed } from './sealed.ts'
import {
  shownNames,
  type SecondTitle,
  titlesSql,
  secondOf,
} from '../catalog/title.ts'
import { WANTED } from '../recommendation/signals/index.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import {
  serviceIds,
  serviceWithId,
  type StreamingService,
  JUSTWATCH_ATTRIBUTION,
} from '../sources/watch-providers.ts'

// The Casa operations at the `makeEngine` edge (#485): create, read, list, rename, add and remove a member, delete.
// The request's Dono (`Owner`, or the first Dono without a login) must be a Dono and a member of the Casa: to
// anyone else the Casa does not exist (`unknown_household`). The last Dono member cannot leave. Deleting a Casa
// leaves its Sessions alone.
//
// Each write is one `DataStore` transaction, signed by the Dono who asked, that reads the Casa again inside the
// lock. Joining a Casa follows its members with a Conta both ways, in the same commit (#1153); leaving does not
// unfollow. No derived table: the recommendation reads only the Lista da Casa (`list.ts`, #502), from the document.

/** A Casa as the edges show it. */
export type HouseholdJson = Pick<
  Household,
  'name' | 'members' | 'createdBy' | 'createdOn' | 'defaults' | 'services'
> & { readonly household: string }

export type CardViewer = Pick<Person, 'slug' | 'name' | 'playbackPositions'>

type WriteError = EngineError | SqliteError | GitError

/** The longest name a Casa takes. */
const NAME_MAX = 60

const toJson = (h: Household): HouseholdJson => ({
  household: h.slug,
  name: h.name,
  members: h.members,
  createdBy: h.createdBy,
  createdOn: h.createdOn,
  defaults: h.defaults,
  services: h.services,
})

/** Who reads and watches in her Casas: the request's Dono, or the Pessoa,
 * Dono or not, whose profile someone else opened (#3676). */
export const reader = Effect.gen(function* () {
  return (yield* AccountAccess)?.borrowed
    ? yield* resolvePerson('dono')
    : yield* requester
})

/** The request's Dono; a Pessoa who is not one manages no Casa. */
export const requester = Effect.gen(function* () {
  const person = yield* resolvePerson('dono')
  if (!person.owner)
    return yield* engineError(
      'invalid_usage',
      'só um Dono cuida de uma Casa',
      'not_owner',
    )
  return person
})

const unknown = (slug: string) =>
  engineError('unknown_household', `nenhuma Casa '${slug}'`)

// Check the original membership and installation every time visible reads
// the Casa, including inside change and the debrid write transaction.
type Check = (
  h: Household,
  owner: string,
) => Effect.Effect<boolean, EngineError>
const approval = Context.Reference<Check | null>('finder/approval', {
  defaultValue: () => null,
})
/** Whether the request comes from a device a Dono approved by code: it
 * changes the Casa for her, and never sees its password. */
export const approvedByCode = Effect.map(approval, (check) => check !== null)

export const visible = Effect.fnUntraced(function* (
  slug: string,
  dono: Person,
) {
  const h = yield* readHouseholdFile(slug)
  const check = yield* approval
  if (
    !h?.members.includes(dono.slug) ||
    (check && !(yield* check(h, dono.slug)))
  )
    return yield* unknown(slug)
  return h
})

/** Fails in a profile whose opener is not in the Casa (#3677): how it is set
 * up (members, Serviços, Padrões, keys, devices, name) would outlast the
 * profile, and give her a Casa that is not hers. */
const ownSettings = Effect.fnUntraced(function* (h: Household) {
  const access = yield* AccountAccess
  if (!access?.borrowed) return
  if (access.openedBy === undefined || !h.members.includes(access.openedBy))
    return yield* ownSignIn
})

/** As `visible`, for how the Casa is set up. */
export const visibleSettings = (slug: string, dono: Person) =>
  Effect.tap(visible(slug, dono), ownSettings)

/** As `visibleSettings`, for whether the Casa plays: also in a profile open on
 * a browser that entered by the Casa's password, where nobody signed in
 * (#4068). Whoever asks says of which Casa that is. */
export const visibleToPlay = (slug: string, dono: Person) =>
  Effect.tap(visible(slug, dono), (h) =>
    Effect.flatMap(AccountAccess, (access) =>
      access?.borrowed && access.openedBy === undefined
        ? Effect.void
        : ownSettings(h),
    ),
  )

export const tvAdministration = Effect.fnUntraced(function* (
  slug: string,
  id: string,
  active: () => boolean,
  account: string,
) {
  const dono = yield* requester
  const owner = dono.slug
  const h = yield* visibleSettings(slug, dono)
  const grant = tvGrants(h).get(id)
  if (!grant) return yield* unknown(slug)
  const key = membership(owner)
  const revision = h.rest.get(key)
  const bound = readAccounts(
    (db) => accountByPerson(db, owner)?.id === account,
  ).pipe(Effect.provideService(RuntimeEnvironment, yield* RuntimeEnvironment))
  const check: Check = (current, person) =>
    Effect.map(
      bound,
      (valid) =>
        valid &&
        active() &&
        person === owner &&
        current.slug === slug &&
        current.rest.get(key) === revision &&
        tvGrants(current).get(id)?.hash === grant.hash,
    )
  const bind = Effect.provideService(approval, check)
  const verify = bind(Effect.asVoid(visibleSettings(slug, dono)))
  return {
    shared: grant.shared,
    bind,
    profile: Effect.provideService(profileApproval, verify),
    verify,
  }
})

const nameOf = (raw: string) => {
  const name = pyStrip(raw).replace(/\s+/g, ' ')
  if (name === '')
    return Effect.fail(
      engineError(
        'invalid_usage',
        'a Casa precisa de um nome',
        'name_required',
      ),
    )
  if (name.length > NAME_MAX)
    return Effect.fail(
      engineError(
        'invalid_usage',
        `o nome da Casa vai até ${NAME_MAX} letras`,
        'name_too_long',
      ),
    )
  return Effect.succeed(name)
}

/** One commit, by the Dono, that changes the Casa she can see. */
export const change = <A, R = never>(
  slug: string,
  message: string,
  use: (
    h: Household,
    dono: Person,
    db: Connection | null,
  ) => Effect.Effect<A, EngineError | SqliteError, DataStore | R>,
): Effect.Effect<A, WriteError, DataStore | Run | R> =>
  Effect.gen(function* () {
    const dono = yield* requester
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: authorOf(dono), message: `casa ${message} ${slug}` },
      (db) => Effect.flatMap(visible(slug, dono), (h) => use(h, dono, db)),
    )
  })

/** As `change`, of how the Casa is set up. */
export const changeSettings: typeof change = (slug, message, use) =>
  change(slug, message, (h, dono, db) =>
    Effect.andThen(ownSettings(h), use(h, dono, db)),
  )

/** Slugs no Casa takes: the app's `/casas/nova` is the new-Casa form
 * (#487), so a Casa there could never open. */
const RESERVED = new Set(['nova'])

/** A slug no Casa has: from the name, with `-2`, `-3`... after it. */
const freeSlug = (name: string) =>
  Effect.gen(function* () {
    const base = personSlug(name) || 'casa'
    for (let n = 1; ; n++) {
      const slug = n === 1 ? base : `${base}-${n}`
      if (RESERVED.has(slug)) continue
      if ((yield* readHouseholdFile(slug)) === null) return slug
    }
  })

export interface CreateHouseholdInput {
  readonly name: string
  /** Pessoas besides the Dono who creates it: slug, name or alias. */
  readonly members?: readonly string[]
}

/** Of `people`, whom someone else put there: each is told once she has a
 * Conta of her own, which may come later. */
const untold = (people: readonly Person[], by: Person) =>
  new Map(
    people
      .filter(({ slug }) => slug !== by.slug)
      .map(({ slug }) => [slug, by.slug]),
  )

/** A new Casa, with the Dono who creates it as its first member. It takes her
 * own sign-in, as `addHouseholdMember` does. */
export const createHousehold = Effect.fnUntraced(function* (
  input: CreateHouseholdInput,
) {
  yield* ownSignIn
  const dono = yield* requester
  const name = yield* nameOf(input.name)
  const others = yield* Effect.forEach(input.members ?? [], resolvePerson)
  const members = [...new Set([dono.slug, ...others.map((p) => p.slug)])]
  const today = (yield* Run).today
  const claimed = yield* claimedSet
  const store = yield* DataStore
  return yield* store.transactionFiles(
    { author: authorOf(dono), message: `casa criar ${name}` },
    (db) =>
      Effect.gen(function* () {
        const household: Household = {
          slug: yield* freeSlug(name),
          name,
          members,
          createdBy: dono.slug,
          createdOn: today,
          defaults: {},
          services: [],
          list: [],
          episodes: [],
          arrivals: new Map(),
          rest: new Map(),
        }
        yield* removeHousehold(household.slug)
        yield* writeHousehold(withNewcomers(household, untold(others, dono)))
        yield* followAcross(db, claimed, members, members, today)
        return toJson(household)
      }),
  )
})

/** The Casa, to a Dono in it. */
export const readHousehold = (input: {
  readonly household: string
}): Effect.Effect<HouseholdJson, EngineError, DataStore | Run> =>
  Effect.flatMap(reader, (dono) =>
    Effect.map(visible(input.household, dono), toJson),
  )

export const DEBRID_SERVICES = [
  'real-debrid',
  'torbox',
  'alldebrid',
  'premiumize',
] as const
export type DebridService = (typeof DEBRID_SERVICES)[number]

/** The services the Finder plays through. A key of another is kept, and
 * plays once its service does. */
const PLAYING: ReadonlySet<string> = new Set<DebridService>([
  'real-debrid',
  'torbox',
])

export const playsService = (service: string) => PLAYING.has(service)

const known = (service: string): service is DebridService =>
  (DEBRID_SERVICES as readonly string[]).includes(service)

export interface HouseholdDebridStatus {
  readonly service: DebridService
  readonly configuredOn: string
  /** Whether the Finder plays through this service yet. */
  readonly plays: boolean
}

interface HouseholdDebridRow extends HouseholdDebridStatus, Sealed {}

/** The Casa's keys, at most one per service, in its order (#3447). */
const debridRows = (
  db: DatabaseSync,
  household: string,
): readonly HouseholdDebridRow[] =>
  db
    .prepare(
      `SELECT service, configured_on, nonce, tag, ciphertext FROM household_debrid
       WHERE household = ? ORDER BY position`,
    )
    .all(household)
    .map((row) => ({
      service: String(row['service']) as DebridService,
      configuredOn: String(row['configured_on']),
      plays: playsService(String(row['service'])),
      ...sealedOf(row),
    }))

const encryptionKey = sealingKey('usar o serviço de debrid')

/** The Casa's services in its order, each with its configuration date; a
 * key is never read back. */
export const readHouseholdDebrid = Effect.fnUntraced(function* (input: {
  readonly household: string
}) {
  const dono = yield* requester
  yield* visibleSettings(input.household, dono)
  return yield* debridStatuses(input.household)
})

/** For a caller that already proved its right to the Casa. */
export const debridStatuses = (household: string) =>
  readAccounts((db) =>
    debridRows(db, household).map(
      ({ service, configuredOn, plays }): HouseholdDebridStatus => ({
        service,
        configuredOn,
        plays,
      }),
    ),
  )

/** Refuses a service the Finder does not know and a key no service gives. */
export const checkDebridKey = Effect.fnUntraced(function* (input: {
  readonly service: DebridService
  readonly key: string
}) {
  if (!known(input.service))
    return yield* engineError('invalid_usage', 'serviço de debrid inválido')
  if (input.key.length === 0 || input.key.length > 8192)
    return yield* engineError('invalid_usage', 'a chave do serviço é inválida')
})

/** Keeps the Casa's key of the service: a new service goes to the end of
 * the order, and one it had keeps its place. */
export const setHouseholdDebrid = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly service: DebridService
  readonly key: string
}) {
  const { household, service } = input
  const dono = yield* requester
  yield* visibleSettings(household, dono)
  yield* checkDebridKey(input)
  const sealed = seal(yield* encryptionKey, input.key)
  const today = yield* Today
  const configuredOn = yield* today.date
  yield* writeAccounts(
    (db) => {
      db.prepare(
        `INSERT INTO household_debrid (household, service, position, configured_on, nonce, tag, ciphertext)
         VALUES (?, ?, (SELECT coalesce(max(position) + 1, 0) FROM household_debrid WHERE household = ?), ?, ?, ?, ?)
         ON CONFLICT (household, service) DO UPDATE SET
           configured_on = excluded.configured_on,
           nonce = excluded.nonce,
           tag = excluded.tag,
           ciphertext = excluded.ciphertext`,
      ).run(
        household,
        service,
        household,
        configuredOn,
        sealed.nonce,
        sealed.tag,
        sealed.ciphertext,
      )
    },
    visibleSettings(household, dono),
  )
  return {
    service,
    configuredOn,
    plays: playsService(service),
  } satisfies HouseholdDebridStatus
})

/** Puts the Casa's keys in the order of `services`. One saved since that
 * order was read goes after them, and one removed since is passed over. */
export const orderHouseholdDebrid = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly services: readonly DebridService[]
}) {
  const { household, services } = input
  const dono = yield* requester
  yield* visibleSettings(household, dono)
  if (!services.every(known))
    return yield* engineError('invalid_usage', 'serviço de debrid inválido')
  yield* writeAccounts(
    (db) => {
      const place = db.prepare(
        'UPDATE household_debrid SET position = ? WHERE household = ? AND service = ?',
      )
      const saved = debridRows(db, household).map((row) => row.service)
      ;[...new Set([...services, ...saved])].forEach((service, position) =>
        place.run(position, household, service),
      )
    },
    visibleSettings(household, dono),
  )
})

/** The row with its key in the clear. */
const opened = Effect.fnUntraced(function* (row: HouseholdDebridRow) {
  const secret = yield* encryptionKey
  const key = yield* Effect.try({
    try: () => unseal(secret, row),
    catch: () =>
      engineError(
        'invalid_usage',
        'não foi possível abrir a chave do serviço de debrid',
      ),
  })
  return { service: row.service, key, plays: row.plays }
})

/** The clear keys in the Casa's order, for a caller that already proved its
 * right to the Casa. Server only. */
export const debridCredentialsOf = Effect.fnUntraced(function* (
  household: string,
) {
  const rows = yield* readAccounts((db) => debridRows(db, household))
  return yield* Effect.forEach(rows, opened)
})

/** The clear keys the Casa plays with, in its order: those of services that
 * play, else its first. Server only, as `debridCredentialsOf`. */
export const playingDebridsOf = Effect.fnUntraced(function* (
  household: string,
) {
  const rows = yield* readAccounts((db) => debridRows(db, household))
  const playing = rows.filter(({ plays }) => plays)
  return yield* Effect.forEach(
    playing.length > 0 ? playing : rows.slice(0, 1),
    opened,
  )
})

/** Takes out the Casa's key of the service; with none named, the first one,
 * the only one an app of before several keys shows. */
export const removeHouseholdDebrid = Effect.fnUntraced(function* (input: {
  readonly household: string
  readonly service?: DebridService | undefined
}) {
  const { household } = input
  const dono = yield* requester
  yield* writeAccounts(
    (db) => {
      const service = input.service ?? debridRows(db, household)[0]?.service
      if (service !== undefined)
        db.prepare(
          'DELETE FROM household_debrid WHERE household = ? AND service = ?',
        ).run(household, service)
    },
    visibleSettings(household, dono),
  )
})

/** The Casas the Pessoa (the Dono when none) is in that the Dono is in
 * too, by name. */
export const listHouseholds = Effect.fnUntraced(function* (input: {
  readonly person?: string
}) {
  const dono = yield* reader
  const person =
    input.person === undefined ? dono : yield* resolvePerson(input.person)
  const households = (yield* readHouseholds)
    .filter(
      (h) => h.members.includes(dono.slug) && h.members.includes(person.slug),
    )
    .sort(
      (a, b) =>
        casefold(a.name).localeCompare(casefold(b.name)) ||
        a.slug.localeCompare(b.slug),
    )
  return { households: households.map(toJson) }
})

export const renameHousehold = (input: {
  readonly household: string
  readonly name: string
}): Effect.Effect<HouseholdJson, WriteError, DataStore | Run> =>
  changeSettings(input.household, 'renomear', (h) =>
    Effect.gen(function* () {
      const renamed = { ...h, name: yield* nameOf(input.name) }
      yield* writeHousehold(renamed)
      return toJson(renamed)
    }),
  )

export interface MemberInput {
  readonly household: string
  /** Slug, name or alias. */
  readonly person: string
}

/** Puts the Pessoa in the Casa; one already in it changes nothing. She
 * and every other member with a Conta follow each other (#1153). In a profile
 * someone else opened it refuses: she would bring whom that profile sees into
 * a Casa of hers, and open them there for good (#3671). */
export const addHouseholdMember = Effect.fnUntraced(function* (
  input: MemberInput,
) {
  yield* ownSignIn
  const today = (yield* Run).today
  const claimed = yield* claimedSet
  return yield* changeSettings(
    input.household,
    `pôr ${input.person} em`,
    (h, dono, db) =>
      Effect.gen(function* () {
        const person = yield* resolvePerson(input.person)
        if (h.members.includes(person.slug)) return toJson(h)
        const rest = new Map(h.rest)
        rest.set(membership(person.slug), randomBytes(16).toString('hex'))
        const added = withNewcomers(
          { ...h, rest, members: [...h.members, person.slug] },
          new Map([...newcomersOf(h), ...untold([person], dono)]),
        )
        yield* writeHousehold(added)
        yield* followAcross(db, claimed, [person.slug], added.members, today)
        return toJson(added)
      }),
  )
})

/** Takes the Pessoa out of the Casa; the last Dono member stays. */
export const removeHouseholdMember = (
  input: MemberInput,
): Effect.Effect<HouseholdJson, WriteError, DataStore | Run> =>
  changeSettings(input.household, `tirar ${input.person} de`, (h) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      if (!h.members.includes(person.slug))
        return yield* engineError(
          'invalid_usage',
          `${person.name} não está em "${h.name}"`,
          'not_member',
        )
      const members = h.members.filter((m) => m !== person.slug)
      const owners = new Set(
        (yield* readPeople).filter((p) => p.owner).map((p) => p.slug),
      )
      if (!members.some((m) => owners.has(m)))
        return yield* engineError(
          'invalid_usage',
          `${person.name} é o último Dono de "${h.name}": ponha outro Dono antes`,
          'last_owner',
        )
      const rest = new Map(h.rest)
      rest.delete(membership(person.slug))
      // The TVs forget the phones she brought (#3035).
      const newcomers = new Map(newcomersOf(h))
      newcomers.delete(person.slug)
      const removed = withNewcomers(
        withTvGrants({ ...h, members, rest }, tvGrants(h)),
        newcomers,
      )
      yield* writeHousehold(removed)
      return toJson(removed)
    }),
  )

/** Sets the Casa's defaults (#489), all of them: a field left out is no
 * longer a default. Checked as a request would be. */
export const setHouseholdDefaults = (input: {
  readonly household: string
  readonly defaults: PresetFields
}): Effect.Effect<HouseholdJson, WriteError, DataStore | Run | Environment> =>
  Effect.gen(function* () {
    const defaults = yield* checkPresetFields(input.defaults, (why) =>
      engineError('invalid_usage', `padrões da Casa: ${why}`),
    )
    return yield* changeSettings(input.household, 'padrões de', (h) =>
      Effect.gen(function* () {
        const changed = { ...h, defaults }
        yield* writeHousehold(changed)
        return toJson(changed)
      }),
    )
  })

/** The Casa a request names, by slug or by name, as the request's Dono
 * sees it: one she is not in does not exist to her. */
export const requestedHousehold = (
  named: string,
): Effect.Effect<Household, EngineError, DataStore | Run> =>
  Effect.gen(function* () {
    const dono = yield* reader
    const bySlug = yield* readHouseholdFile(named)
    if (bySlug !== null && bySlug.members.includes(dono.slug)) return bySlug
    const wanted = casefold(pyStrip(named))
    const byName = (yield* readHouseholds).find(
      (h) => h.members.includes(dono.slug) && casefold(h.name) === wanted,
    )
    return byName ?? (yield* unknown(named))
  })

/** What a Session says of its Casa (#489): the name, to a Dono in it;
 * `deleted` when the Casa is gone. To anyone else, no name. */
export interface SessionHousehold {
  readonly household: string
  readonly name: string | null
  readonly deleted: boolean
}

export const sessionHousehold = (
  slug: string,
  viewer: string | null,
): Effect.Effect<SessionHousehold, EngineError, DataStore> =>
  Effect.map(readHouseholdFile(slug), (h) => ({
    household: slug,
    name:
      h !== null && viewer !== null && h.members.includes(viewer)
        ? h.name
        : null,
    deleted: h === null,
  }))

/** Deletes the Casa's documents and rows. Its Sessions stay, with a `casa` slug
 * that no longer finds one. */
export const deleteHousehold = (input: {
  readonly household: string
}): Effect.Effect<
  { readonly household: string },
  WriteError,
  DataStore | Run | Environment | Sqlite
> =>
  Effect.andThen(
    ownSignIn,
    change(input.household, 'excluir', (h) =>
      Effect.as(removeHousehold(h.slug), { household: h.slug }),
    ),
  )

// The Lista da Casa [household list] (#502): the films a Casa wants to see ("queremos ver"). Any member puts a film
// on it or takes one off: a Dono as herself, a Presente through the Link da Sessão with the Session's Dono signing
// (`person` names her). Each entry keeps who put it and when; a film already on the list stays as it was. Written
// in the Casa's own document (`list`, `Household.ts`), through `DataStore`.
//
// In a Session of the Casa, each film on the list gets a bonus in the Regra's score and the line "na lista da Casa
// (Iara pôs)" (`recommendation/signals/household-list.ts`), and Só das listas keeps it.

/** A film on the Lista da Casa, as the edges show it. */
export interface HouseholdListFilm extends SecondTitle {
  /** The IMDb id. */
  readonly film: string
  /** The Catálogo's title, or the id when the film left it. */
  readonly title: string
  readonly year: number | null
  /** Who put it there: her slug and her name. */
  readonly addedBy: string
  readonly addedByName: string
  /** `YYYY-MM-DD`. */
  readonly addedOn: string
}

/** The Lista da Casa, the latest first. */
export interface HouseholdList {
  readonly household: string
  readonly films: ReadonlyArray<HouseholdListFilm>
}

export interface HouseholdListInput {
  readonly household: string
  /** The film's IMDb id. */
  readonly film: string
  /** The member who puts or takes it (slug, name or alias); the request's
   * Dono when absent. A Presente on the Link da Sessão names herself. */
  readonly person?: string
}

type ListWriteError = EngineError | SqliteError | GitError

/** The member the change is by: `person`, or the Dono. */
const memberOf = (h: Household, dono: Person, person: string | undefined) =>
  Effect.gen(function* () {
    if (person === undefined) return dono
    const found = yield* resolvePerson(person)
    if (!h.members.includes(found.slug))
      return yield* engineError(
        'invalid_usage',
        `${found.name} não está em "${h.name}"`,
        'not_member',
      )
    return found
  })

/** The Lista da Casa with each work once, as its entry shown (#3377) and as it went on the list first. */
const listShown = (h: Household, { shown }: OtherReleases) => {
  const list = new Map<string, Household['list'][number]>()
  for (const entry of h.list) {
    const film = shown(entry.film)
    if (!list.has(film)) list.set(film, { ...entry, film })
  }
  return [...list.values()]
}

const listOf = (
  h: Household,
): Effect.Effect<
  HouseholdList,
  EngineError | SqliteError,
  DataStore | Sqlite
> =>
  Effect.gen(function* () {
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const list = listShown(h, yield* otherReleases)
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT id, ${titlesSql('filmes')}, ano FROM filmes
          WHERE id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(list.map((e) => e.film)),
      ),
    )
    const films = new Map(rows.map((row) => [text(row, 'id'), row]))
    return {
      household: h.slug,
      films: list.toReversed().map((e) => {
        const row = films.get(e.film)
        const year = row?.['ano']
        return {
          film: e.film,
          title: row === undefined ? e.film : text(row, 'titulo'),
          ...(row && secondOf(row)),
          year: typeof year === 'number' ? year : null,
          addedBy: e.addedBy,
          addedByName: presenteName(e.addedBy, names),
          addedOn: e.addedOn,
        }
      }),
    }
  })

/** The Lista da Casa, to a Dono in the Casa. */
export const readHouseholdList = (input: {
  readonly household: string
}): Effect.Effect<
  HouseholdList,
  EngineError | SqliteError,
  DataStore | Sqlite | Run
> =>
  Effect.gen(function* () {
    const dono = yield* reader
    return yield* listOf(yield* visible(input.household, dono))
  })

/** The film must be in the Catálogo. */
const knownFilm = (film: string) =>
  Effect.gen(function* () {
    const row = yield* (yield* Sqlite).read((db) =>
      db.get('SELECT id FROM filmes WHERE id = ?', film),
    )
    if (row === undefined)
      return yield* engineError(
        'unknown_film',
        `nenhum filme '${film}' no Catálogo`,
      )
  })

/** Puts the film on the Lista da Casa, by `person` or the Dono; a film
 * already on it stays as it was. */
export const addToHouseholdList = (
  input: HouseholdListInput,
): Effect.Effect<HouseholdList, ListWriteError, DataStore | Sqlite | Run> =>
  Effect.gen(function* () {
    yield* knownFilm(input.film)
    const today = (yield* Run).today
    const h = yield* change(
      input.household,
      `listar ${input.film} em`,
      (h, dono, db) =>
        Effect.gen(function* () {
          const by = yield* memberOf(h, dono, input.person)
          const { same } = releasesIn(db)
          if (h.list.some((e) => same(e.film, input.film))) return h
          const added: Household = {
            ...h,
            list: [
              ...h.list,
              { film: input.film, addedBy: by.slug, addedOn: today },
            ],
          }
          yield* writeHousehold(added)
          return added
        }),
    )
    return yield* listOf(h)
  })

/** Takes the film off the Lista da Casa, by `person` or the Dono; a film
 * not on it changes nothing. */
export const removeFromHouseholdList = (
  input: HouseholdListInput,
): Effect.Effect<HouseholdList, ListWriteError, DataStore | Sqlite | Run> =>
  Effect.gen(function* () {
    const h = yield* change(
      input.household,
      `deslistar ${input.film} de`,
      (h, dono, db) =>
        Effect.gen(function* () {
          yield* memberOf(h, dono, input.person)
          const { same } = releasesIn(db)
          if (!h.list.some((e) => same(e.film, input.film))) return h
          const removed = {
            ...h,
            list: h.list.filter((e) => !same(e.film, input.film)),
          }
          yield* writeHousehold(removed)
          return removed
        }),
    )
    return yield* listOf(h)
  })

/** The Lista of a Session's Casa, film → who put it there (her name), for
 * the recommendation; empty when the Casa is gone. No member check: the
 * Session already belongs to the Casa. */
export const householdListFilms = (
  household: string,
): Effect.Effect<
  ReadonlyMap<string, string>,
  EngineError | SqliteError,
  DataStore | Sqlite
> =>
  Effect.gen(function* () {
    const h = yield* readHouseholdFile(household)
    if (h === null || h.list.length === 0) return new Map()
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    return new Map(
      listShown(h, yield* otherReleases).map(
        (e) => [e.film, presenteName(e.addedBy, names)] as const,
      ),
    )
  })

/** A member who saw a film, and the day of her latest Já visto of it. */
export interface HouseholdSeenBy {
  readonly person: string
  readonly name: string
  /** `YYYY-MM-DD`. */
  readonly date: string
}

/** Most films the search asks about at once. */
const SEEN_FILMS_MAX = 50

/** Which members of the Casa saw some films. */
export interface HouseholdSeen {
  /** The Casa's members, in its order. */
  readonly members: ReadonlyArray<string>
  /** Film → the members with a Já visto of it, in the Casa's order; a
   * film nobody saw is not there. */
  readonly films: Readonly<Record<string, ReadonlyArray<HouseholdSeenBy>>>
}

/** Which members of the Casa saw each of `films` (#1104), for the
 * Queremos ver search to say so before a film goes on the list. To a Dono
 * outside the Casa, it does not exist. */
export const householdSeen = (input: {
  readonly household: string
  readonly films: ReadonlyArray<string>
}): Effect.Effect<
  HouseholdSeen,
  EngineError | SqliteError,
  DataStore | Sqlite | Run
> =>
  Effect.gen(function* () {
    const h = yield* visible(input.household, yield* reader)
    const films = [...new Set(input.films)].slice(0, SEEN_FILMS_MAX)
    if (films.length === 0) return { members: h.members, films: {} }
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT asked.value AS filme_id, pessoa, max(data) AS data
           FROM json_each(?1) asked
           JOIN ja_vistos ON filme_id = shown_title(asked.value)
          WHERE pessoa IN (SELECT value FROM json_each(?2))
          GROUP BY asked.value, pessoa`,
        JSON.stringify(films),
        JSON.stringify(h.members),
      ),
    )
    const seen: Record<string, HouseholdSeenBy[]> = {}
    for (const row of rows) {
      const film = text(row, 'filme_id')
      const person = text(row, 'pessoa')
      ;(seen[film] ??= []).push({
        person,
        name: names.get(person) ?? person,
        date: text(row, 'data'),
      })
    }
    const order = (p: HouseholdSeenBy) => h.members.indexOf(p.person)
    for (const film of Object.keys(seen))
      seen[film]!.sort((a, b) => order(a) - order(b))
    return { members: h.members, films: seen }
  })

// What a Casa wants to see, as the Chegou reads it (#657, #1176): the films on its members' current Watchlists,
// less what each has seen (as Só das listas reads them), and the films on the Lista da Casa (#502), which stay
// until someone takes them off. Read by the daily check (`notifications/kinds/arrival.ts`) and by the Chegou page
// (`arrivals.ts`), so both name the same lists.

/** A film the Casa wants: its title and whose list it is on. */
interface WantedFilm extends SecondTitle {
  readonly title: string
  readonly year: number | null
  /** The members with it on their Watchlist, by slug. */
  readonly by: ReadonlyArray<string>
  /** It is on the Lista da Casa. */
  readonly household: boolean
}

/** The films the Casa wants, by id, in id order; a film that left the
 * Catálogo is not there. */
export const wantedFilms = (household: Household) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(
        db.all(
          `SELECT x.pessoa, f.id AS filme_id, f.ano,
                  ${titlesSql('f')}
             FROM (
               SELECT DISTINCT w.pessoa, w.filme_id
               ${WANTED}
                 AND w.pessoa IN (SELECT value FROM json_each(?1))
               UNION ALL
               SELECT DISTINCT NULL, shown_title(value) FROM json_each(?2)
             ) x JOIN filmes f ON f.id = x.filme_id
            ORDER BY f.id, x.pessoa`,
          JSON.stringify(household.members),
          JSON.stringify(household.list.map((e) => e.film)),
        ),
        (rows) => {
          const films = new Map<string, WantedFilm>()
          for (const row of rows) {
            const id = text(row, 'filme_id')
            const person = row['pessoa']
            const year = row['ano']
            const before = films.get(id)
            films.set(id, {
              title: text(row, 'titulo'),
              ...secondOf(row),
              year: typeof year === 'number' ? year : null,
              by:
                typeof person === 'string'
                  ? [...(before?.by ?? []), person]
                  : (before?.by ?? []),
              household: (before?.household ?? false) || person === null,
            })
          }
          return films
        },
      ),
    ),
  )

const and = (parts: ReadonlyArray<string>) =>
  parts.length <= 1
    ? parts.join('')
    : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`

/** "Está na sua lista e na de Iara", as `person` reads it; the Lista da
 * Casa comes last ("Está na lista de Iara e na da Casa"). */
export const whoseList = (
  person: string,
  wanted: Pick<WantedFilm, 'by' | 'household'>,
  names: ReadonlyMap<string, string>,
): string => {
  const others = wanted.by
    .filter((p) => p !== person)
    .map((p) => names.get(p) ?? p)
  const tails = [
    ...(others.length === 0 ? [] : [`de ${and(others)}`]),
    ...(wanted.household ? ['da Casa'] : []),
  ]
  const parts = wanted.by.includes(person)
    ? ['na sua lista', ...tails.map((tail) => `na ${tail}`)]
    : tails.map((tail, i) => (i === 0 ? `na lista ${tail}` : `na ${tail}`))
  return `Está ${and(parts)}`
}

// The Chegou page's read (#1176, map #1173): what arrived on the Serviços of the Dono's Casas, the newest day
// first. It reads only what the daily check (#657, `notifications/kinds/arrival.ts`) already wrote: `arrivals:` of
// each Casa (film and day) and `household-offers/<slug>.json` (the services the film was on at that check); no film
// is asked of TMDB here. The service's name and logo come from the list of Brazil's services the Casa picks from
// (#494, 7 days in the cache); without it the service goes out by its id alone.
//
// A film shows while the Casa still wants it (a member's Watchlist, less what she has seen, or the Lista da Casa)
// and one of the Casa's Serviços of today had it at that check, under any of its TMDB ids (#1696): the first of
// them, in the Casa's order. A Casa the Dono is not in is not read. Pages by a cursor over the total order (day,
// newest first; then the Casa's slug and the film's id).

export const ARRIVALS_PAGE_SIZE = 20
const ARRIVALS_PAGE_MAX = 60

/** A film that arrived on a Serviço of a Casa. */
export interface ArrivalItem extends SecondTitle {
  /** The Casa's slug and name. */
  readonly household: string
  readonly householdName: string
  /** The IMDb id. */
  readonly film: string
  readonly title: string
  readonly year: number | null
  /** The day the check found it: `YYYY-MM-DD`. */
  readonly day: string
  /** The Casa's service it arrived on; `name` and `logo` are null when
   * the list of services could not be read. */
  readonly service: {
    readonly id: number
    readonly name: string | null
    readonly logo: string | null
  }
  /** "Está na sua lista e na de Iara", as the Dono reads it. */
  readonly whose: string
}

export interface ArrivalsPage {
  readonly items: ReadonlyArray<ArrivalItem>
  /** The `before` of the next page; null on the last. */
  readonly next: string | null
  /** The Dono's Casas, and how many of them have Serviços: what an empty
   * page says is missing. */
  readonly households: number
  readonly withServices: number
}

export interface ArrivalsInput {
  /** One Casa's slug; all the Dono's Casas without it. */
  readonly household?: string
  /** The `next` of the page before. */
  readonly before?: string
  readonly limit?: number
}

const cursorOf = (item: ArrivalItem) =>
  `${item.day}|${item.household}|${item.film}`

/** Newest day first; then the Casa and the film, so no page repeats. */
const inOrder = (a: ArrivalItem, b: ArrivalItem) =>
  b.day.localeCompare(a.day) ||
  a.household.localeCompare(b.household) ||
  a.film.localeCompare(b.film)

/** Whether `item` comes after the cursor `before` in the page order. */
const after = (item: ArrivalItem, before: string) => {
  const [day = '', household = '', film = ''] = before.split('|')
  return inOrder(item, { ...item, day, household, film }) > 0
}

/** The first of the Casa's services, in its order, that had the film at
 * its check, under any of the service's TMDB ids (#1696). */
const firstServiceWith = (
  h: Household,
  had: ReadonlyArray<number>,
  services: ReadonlyArray<StreamingService> | null,
) =>
  h.services.find((service) =>
    had.some((offered) => serviceIds(services, service).has(offered)),
  )

/** One Casa's arrivals that still show, in no order. */
const arrivalsOf = (
  h: Household,
  viewer: string,
  names: ReadonlyMap<string, string>,
  services: ReadonlyArray<StreamingService> | null,
) =>
  Effect.gen(function* () {
    if (h.arrivals.size === 0 || h.services.length === 0) return []
    const wanted = yield* wantedFilms(h)
    const offers = yield* readHouseholdOffers(h.slug)
    return [...h.arrivals].flatMap(([film, day]): ArrivalItem[] => {
      const want = wanted.get(film)
      const had = offers[film]?.services ?? []
      const id = firstServiceWith(h, had, services)
      if (want === undefined || id === undefined) return []
      const service =
        services === null ? undefined : serviceWithId(services, id)
      return [
        {
          household: h.slug,
          householdName: h.name,
          film,
          ...shownNames(want),
          year: want.year,
          day,
          service: {
            id,
            name: service?.name ?? null,
            logo: service?.logo ?? null,
          },
          whose: whoseList(viewer, want, names),
        },
      ]
    })
  })

/** A page of what arrived on the Serviços of the Dono's Casas. */
export const householdArrivals = (
  input: ArrivalsInput = {},
): Effect.Effect<
  ArrivalsPage,
  EngineError | SqliteError,
  DataStore | Sqlite | Run | Tmdb
> =>
  Effect.gen(function* () {
    const dono = yield* reader
    const mine = (yield* readHouseholds).filter((h) =>
      h.members.includes(dono.slug),
    )
    const read = mine.filter(
      (h) => input.household === undefined || h.slug === input.household,
    )
    if (input.household !== undefined && read.length === 0)
      return yield* engineError(
        'unknown_household',
        `nenhuma Casa '${input.household}'`,
      )
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const listed = read.some((h) => h.arrivals.size > 0)
      ? yield* Effect.result((yield* Tmdb).streamingServices)
      : null
    const services =
      listed !== null && Result.isSuccess(listed) ? listed.success : null
    const all = (yield* Effect.forEach(read, (h) =>
      arrivalsOf(h, dono.slug, names, services),
    ))
      .flat()
      .filter((i) => input.before === undefined || after(i, input.before))
      .toSorted(inOrder)
    const limit = Math.min(
      Math.max(1, Math.trunc(input.limit ?? ARRIVALS_PAGE_SIZE)),
      ARRIVALS_PAGE_MAX,
    )
    const items = all.slice(0, limit)
    return {
      items,
      next: all.length > limit ? cursorOf(items.at(-1)!) : null,
      households: mine.length,
      withServices: mine.filter((h) => h.services.length > 0).length,
    }
  })

// Coleção da Casa [collection] (#656): the films a Casa owns, each on disc (`disc`: DVD, Blu-ray) or as a file
// (`file`), in filmes-dados as `household-collections/<slug>.json`, a list of `{ film, format }` in the order they
// came in. Any Dono member reads and edits it; to anyone else the Casa does not exist (`unknown_household`). Só o
// que temos passes a film in the Coleção even with no offer in Brazil (`only_ours`, the line "na coleção da Casa");
// it is no Fato and adds no utility.

/** A film of the Coleção as the Casa page shows it. */
export interface CollectionFilmJson extends SecondTitle {
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly format: CollectionFormat
}

export interface CollectionJson {
  readonly household: string
  /** In the order they came in; one that left the Catálogo is not shown. */
  readonly films: ReadonlyArray<CollectionFilmJson>
}

/** The Coleção with each work once, as its entry shown (#3377). */
const collectionShown = (
  stored: StoredCollection,
  { shown }: OtherReleases,
): StoredCollection => {
  const films = new Map<string, StoredCollection[number]>()
  for (const { film, format } of stored)
    if (!films.has(shown(film)))
      films.set(shown(film), { film: shown(film), format })
  return [...films.values()]
}

/** The films with their title and year; one the Catálogo lacks is left
 * out. */
const collectionJson = (
  db: Connection,
  household: string,
  stored: StoredCollection,
): Effect.Effect<CollectionJson, SqliteError> =>
  Effect.map(
    Effect.forEach(collectionShown(stored, db.releases()), ({ film, format }) =>
      Effect.map(
        db.get(
          `SELECT ${titlesSql('filmes')}, ano FROM filmes WHERE id = ?`,
          film,
        ),
        (row): CollectionFilmJson | null =>
          row === undefined
            ? null
            : {
                film,
                title: String(row.titulo),
                ...secondOf(row),
                year: row.ano === null ? null : Number(row.ano),
                format,
              },
      ),
    ),
    (films) => ({
      household,
      films: films.filter((f): f is CollectionFilmJson => f !== null),
    }),
  )

/** The Coleção of a Casa the Dono is in. */
export const householdCollection = (input: {
  readonly household: string
}): Effect.Effect<
  CollectionJson,
  EngineError | SqliteError,
  DataStore | Sqlite | Run
> =>
  Effect.gen(function* () {
    const { household } = yield* readHousehold(input)
    const stored = yield* readCollection(household)
    return yield* (yield* Sqlite).read((db) =>
      collectionJson(db, household, stored),
    )
  })

const refused = (message: string) =>
  Effect.fail(engineError('invalid_usage', message))

/** Writes the Coleção, or takes the file out when it is empty. */
const writeCollection = (slug: string, films: StoredCollection) =>
  Effect.flatMap(DataStore, (store) =>
    films.length === 0
      ? store.remove(collectionFile(slug))
      : store.write(
          collectionFile(slug),
          `${JSON.stringify(films, null, 2)}\n`,
        ),
  )

/** One commit that changes the Coleção of a Casa the Dono is in, and
 * returns it. */
const changeCollection = (
  household: string,
  message: string,
  edit: (
    films: StoredCollection,
    db: Connection,
  ) => Effect.Effect<StoredCollection, EngineError | SqliteError>,
): Effect.Effect<
  CollectionJson,
  EngineError | SqliteError | GitError,
  DataStore | Run
> =>
  change(household, message, (h, _, db) =>
    Effect.gen(function* () {
      if (db === null)
        return yield* engineError(
          'missing_database',
          'a Coleção precisa do banco para achar os filmes',
        )
      const films = yield* edit(yield* readCollection(h.slug), db)
      yield* writeCollection(h.slug, films)
      return yield* collectionJson(db, h.slug, films)
    }),
  )

export interface AddToCollectionInput {
  /** The Casa's slug. */
  readonly household: string
  /** A tconst of the Catálogo. */
  readonly film: string
  readonly format: CollectionFormat
}

/** Puts a film in the Coleção at the end, or changes the format of one it
 * has, in place. */
export const addToCollection = (input: AddToCollectionInput) =>
  Effect.gen(function* () {
    if (!/^tt\d+$/.test(input.film))
      return yield* refused(`'${input.film}' não é um filme (tt...)`)
    if (!COLLECTION_FORMATS.includes(input.format))
      return yield* refused(
        `formato '${String(input.format)}': disc (disco) ou file (arquivo)`,
      )
    return yield* changeCollection(
      input.household,
      `coleção +${input.film} de`,
      (films, db) =>
        Effect.gen(function* () {
          const row = yield* db.get(
            'SELECT 1 FROM filmes WHERE id = ?',
            input.film,
          )
          if (row === undefined)
            return yield* engineError(
              'unknown_target',
              `'${input.film}' não está no Catálogo`,
            )
          const entry = { film: input.film, format: input.format }
          const { same } = db.releases()
          return films.some((f) => same(f.film, input.film))
            ? films.map((f) =>
                same(f.film, input.film) ? { ...entry, film: f.film } : f,
              )
            : [...films, entry]
        }),
    )
  })

/** Takes a film out of the Coleção; one it does not have changes
 * nothing. */
export const removeFromCollection = (input: {
  readonly household: string
  readonly film: string
}) =>
  changeCollection(input.household, `coleção -${input.film} de`, (films, db) =>
    Effect.succeed(
      films.filter((f) => !db.releases().same(f.film, input.film)),
    ),
  )

// A Casa's Serviços (#494): the streaming services of Brazil it has, TMDB provider ids, which Só o que temos reads
// (#496). The list to pick from is TMDB's `/watch/providers/movie` for Brazil (JustWatch's data), the most common
// first, cached 7 days like where to watch a film.
//
// Setting them replaces the Casa's list. A new id must be on TMDB's list (`unknown_service` otherwise); without the
// list (no key, TMDB down) the Casa keeps or drops what it has but gains nothing (`source_unavailable`), so a Dono
// can still take a service out.

export interface StreamingServicesJson {
  /** The services of Brazil, the most common first; null when TMDB did not
   * answer. */
  readonly services: ReadonlyArray<StreamingService> | null
  /** TMDB's and JustWatch's notices, when the list came. */
  readonly attributions: ReadonlyArray<
    typeof TMDB_ATTRIBUTION | typeof JUSTWATCH_ATTRIBUTION
  >
  readonly warnings: ReadonlyArray<string>
}

/** The streaming services of Brazil a Casa picks from. */
export const streamingServices: Effect.Effect<
  StreamingServicesJson,
  EngineError | SqliteError,
  Tmdb | Run
> = Effect.gen(function* () {
  const run = yield* Run
  const before = (yield* run.warnings).length
  const services = yield* (yield* Tmdb).streamingServices
  return {
    services,
    attributions:
      services === null ? [] : [TMDB_ATTRIBUTION, JUSTWATCH_ATTRIBUTION],
    warnings: (yield* run.warnings).slice(before),
  }
})

export interface HouseholdServicesInput {
  readonly household: string
  /** TMDB provider ids; the Casa's whole list, which replaces the one it
   * had. */
  readonly services: readonly number[]
}

/** Sets the Casa's Serviços, in the order given, each once. */
export const setHouseholdServices = Effect.fnUntraced(function* (
  input: HouseholdServicesInput,
) {
  const wanted = [...new Set(input.services)]
  // TMDB is asked before the write lock, and only when the Casa gains a
  // service; inside it, the Casa is read again.
  const before = yield* readHouseholdFile(input.household)
  const gains = wanted.some((id) => !before?.services.includes(id))
  const known = gains ? yield* (yield* Tmdb).streamingServices : null
  return yield* changeSettings(input.household, 'serviços de', (h) =>
    Effect.gen(function* () {
      const added = wanted.filter((id) => !h.services.includes(id))
      if (added.length > 0 && known === null)
        return yield* engineError(
          'source_unavailable',
          'sem a lista de Serviços do TMDB, a Casa não ganha Serviço novo agora',
        )
      const unknown = added.find(
        (id) => known === null || serviceWithId(known, id) === undefined,
      )
      if (unknown !== undefined)
        return yield* engineError(
          'invalid_usage',
          `nenhum Serviço ${unknown} no Brasil`,
          'unknown_service',
        )
      const updated = { ...h, services: wanted }
      yield* writeHousehold(updated)
      return toJson(updated)
    }),
  )
})
