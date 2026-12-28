import { Effect } from 'effect'
import {
  ACCESS_REVOKED,
  type LiveService,
  type NumberBase,
  type ServiceChange,
  type ServiceConnection,
  type ServiceId,
  type ServiceTitle,
  type SyncRecord,
} from '../../src/index.ts'
import { SourceFailure } from '../../src/sources/Source.ts'

// A connected service in memory (#4193), behind the interface the real ones have: the tests of what goes between
// services (#4194, #4232) put two of them in one engine (`makeEngine(vars, { services: [a, b] })`). What a Pessoa does
// there is `does`; what the Finder wrote is in `written`. As on a real one, what the Finder writes comes back in the next
// read, a title it does not know is left out, and a write made twice is there once.

/** A title's numbers, and its place inside them, as one text. */
const titleKey = ({ kind, ids, season, number }: ServiceTitle) =>
  JSON.stringify([
    kind,
    Object.entries(ids).toSorted(([a], [b]) => a.localeCompare(b)),
    season,
    number,
  ])

/** The place a change has in her list: each watch by its time, and one Nota
 * and one state per title. */
const placeOf = (change: Kept) =>
  `${titleKey(change.title)} ${change.change} ${change.change === 'watched' ? change.at : ''}`

/** A change that leaves something in her list. */
type Kept = Extract<ServiceChange, { readonly at: string | null }>

/** What each removal takes. */
const GONE = { unwatched: 'watched', unrated: 'rated', unlisted: 'state' }

/** What takes each one out. */
const REMOVAL = {
  watched: 'unwatched',
  rated: 'unrated',
  state: 'unlisted',
} as const

/** The title that holds it. */
const entryKey = ({ ids }: ServiceTitle) =>
  JSON.stringify(Object.entries(ids).toSorted(([a], [b]) => a.localeCompare(b)))

/** How many episodes a show has where it is put in `completed`. */
const ALL_EPISODES = 5

class Account {
  /** Everything that happened, in order: a cursor is a place in it. */
  readonly log: ServiceChange[] = []
  readonly list = new Map<string, Kept>()
  /** The states nobody asked for. */
  readonly byItself = new WeakSet<ServiceChange>()
  private readonly oneEntry: boolean

  constructor(
    readonly name: string,
    oneEntry: boolean,
  ) {
    this.oneEntry = oneEntry
  }

  apply(change: ServiceChange) {
    for (const one of this.oneEntry ? this.really(change) : [change])
      this.put(one)
  }

  /** What a change does where a title is one entry, by Simkl's documentation:
   * `src/imports/service-entry.ts` says each of these. */
  private really(change: ServiceChange): readonly ServiceChange[] {
    const { title } = change
    const holder = entryKey(title)
    const own = [...this.list.values()].filter(
      (one) => entryKey(one.title) === holder,
    )
    const at = 'at' in change ? change.at : null
    const state = own
      .flatMap((one) => (one.change === 'state' ? [one.state] : []))
      .at(0)
    const list = { ...title, kind: title.kind === 'film' ? 'film' : 'show' }
    const { season: _season, number: _number, ...entry } = list as ServiceTitle
    const moved = (to: 'watching' | 'completed'): ServiceChange[] => {
      if (state === to || state === 'completed') return []
      const change: Kept = { change: 'state', title: entry, state: to, at }
      this.byItself.add(change)
      return [change]
    }
    const everything = () =>
      own.map((one): ServiceChange => ({
        change: REMOVAL[one.change],
        title: one.title,
      }))
    if (title.kind === 'episode')
      return change.change === 'watched'
        ? [change, ...moved('watching')]
        : [change]
    if (change.change === 'unlisted' || change.change === 'unwatched')
      return everything()
    if (change.change !== 'rated' && change.change !== 'state')
      return title.kind === 'film' && change.change === 'watched'
        ? [change, ...moved('completed')]
        : [change]
    const seen: ServiceChange = { change: 'watched', title, at }
    if (title.kind === 'film') {
      if (change.change === 'rated')
        return own.length > 0 ? [change] : [seen, ...moved('completed'), change]
      return change.state === 'planned' || change.state === 'left'
        ? [{ change: 'unwatched', title }, change]
        : [
            ...(own.some((one) => one.change === 'watched') ? [] : [seen]),
            ...moved('completed'),
          ]
    }
    if (change.change === 'rated')
      return own.length > 0 ? [change] : [...moved('watching'), change]
    return change.change === 'state' && change.state === 'completed'
      ? [
          ...Array.from({ length: ALL_EPISODES }, (_, i): ServiceChange => ({
            change: 'watched',
            title: { ...title, kind: 'episode', season: 1, number: i + 1 },
            at,
          })).filter(
            (one) =>
              !own.some(
                (is) =>
                  is.change === 'watched' &&
                  is.title.number === one.title.number,
              ),
          ),
          change,
        ]
      : [change]
  }

  private put(change: ServiceChange) {
    if ('at' in change) {
      const place = placeOf(change)
      const before = JSON.stringify(this.list.get(place))
      if (before === JSON.stringify(change)) return
      this.list.set(place, change)
    } else {
      const gone = `${titleKey(change.title)} ${GONE[change.change]} `
      const places = [...this.list.keys()].filter((at) => at.startsWith(gone))
      if (places.length === 0) return
      for (const at of places) this.list.delete(at)
    }
    this.log.push(change)
  }
}

type Options = {
  id?: ServiceId
  numbers?: readonly NumberBase[]
  scale?: LiveService['scale']
  /** Whether it tells what changed since a cursor; otherwise each read is her
   * whole list, as on the services with no such question. */
  sinceCursor?: boolean
  /** Whether the Finder only writes to it, as to MyAnimeList (#4199). */
  writeOnly?: boolean
  /** Whether a title is a single entry there, as on Simkl; by default, on
   * the one with its id. */
  oneEntry?: boolean
  /** The titles it has; all by default. */
  knows?: (title: ServiceTitle) => boolean
}

/** Changes without the state a title has for being watched, which a `oneEntry`
 * service gives to each one and the others then get. */
export const besidesState = (changes: readonly ServiceChange[]) =>
  changes.filter(
    (one) =>
      one.change !== 'state' ||
      (one.state !== 'watching' && one.state !== 'completed'),
  )

export class FakeService implements LiveService {
  readonly id: ServiceId
  readonly name: string
  readonly numbers: readonly NumberBase[]
  readonly scale: LiveService['scale']
  readonly connection: ServiceConnection
  readonly read: LiveService['read']
  readonly oneEntry?: true
  /** Each write that got there, in order. */
  readonly written: Array<{
    readonly person: string
    readonly changes: readonly ServiceChange[]
  }> = []
  private readonly accounts = new Map<string, Account>()
  private readonly syncs = new Map<string, SyncRecord>()
  private readonly revoked = new Set<string>()
  private logins = 0
  private failure: string | null = null
  private readonly sinceCursor: boolean
  private readonly knows: (title: ServiceTitle) => boolean

  constructor(options: Options = {}) {
    this.id = options.id ?? 'simkl'
    this.name = `Fake ${this.id}`
    this.numbers = options.numbers ?? ['imdb']
    this.scale = options.scale ?? { max: 10, step: 1 }
    this.sinceCursor = options.sinceCursor ?? true
    this.knows = options.knows ?? (() => true)
    if (options.oneEntry ?? this.id === 'simkl') this.oneEntry = true
    this.read = options.writeOnly
      ? null
      : (person, cursor) => this.changes(person, cursor)
    const running = new Map<string, string>()
    let nextLease = 0
    this.connection = {
      startSync: async (person) => {
        if (running.has(person) || !this.accounts.has(person)) return null
        const token = String(++nextLease)
        running.set(person, token)
        return token
      },
      endSync: async (person, lease) => {
        if (running.get(person) === lease) running.delete(person)
      },
      clientId: 'fake',
      signed: (account) => `signed ${account.length} ${account.at(-1)}`,
      accessToken: async (person) => this.access(person),
      connected: async (person) => this.accounts.has(person),
      lastSync: async (person, lease) =>
        lease && (!this.accounts.has(person) || running.get(person) !== lease)
          ? null
          : (this.syncs.get(person) ??
            (lease ? { cursor: null, syncedAt: null, failure: null } : null)),
      keepSync: async (person, record) => {
        if (this.accounts.has(person)) this.syncs.set(person, record)
      },
    }
  }

  /** She connects, with what her list there already has. */
  connect(person: string, list: readonly ServiceChange[] = []) {
    this.revoked.delete(person)
    this.syncs.delete(person)
    this.accounts.set(
      person,
      new Account(`account ${++this.logins}`, this.oneEntry ?? false),
    )
    this.does(person, ...list)
    return this
  }

  disconnect(person: string) {
    this.accounts.delete(person)
    this.syncs.delete(person)
  }

  /** She connects the same account again, after its grant ended. */
  reconnect(person: string) {
    this.revoked.delete(person)
    this.syncs.delete(person)
  }

  readonly account: NonNullable<LiveService['account']> = (person) =>
    this.ask(person, ({ name }) => ({ id: name }))

  /** She takes the Finder's access back on the service itself. */
  revoke(person: string) {
    this.disconnect(person)
    this.revoked.add(person)
  }

  /** What she does there. */
  does(person: string, ...changes: readonly ServiceChange[]) {
    const account = this.accountOf(person)
    for (const change of changes) account.apply(change)
  }

  /** She deletes one of the plays she has of a title there. */
  losesPlay(person: string, title: ServiceTitle, at: string) {
    const change = { change: 'watched', title, at } as const
    const { list, log } = this.accountOf(person)
    if (list.delete(placeOf(change))) log.push({ change: 'unwatched', title })
  }

  /** Her list there goes at once, by accident or not. */
  empties(person: string) {
    const account = this.accountOf(person)
    for (const { change, title } of account.list.values())
      account.apply({ change: REMOVAL[change], title })
  }

  /** Every request fails with `reason`, until `up`. */
  down(reason = 'HTTP 503') {
    this.failure = reason
  }

  /** One request that fails, whatever the others do. */
  refuses(reason = 'HTTP 503') {
    return Effect.fail(new SourceFailure({ reason, transient: false }))
  }

  up() {
    this.failure = null
  }

  /** Her list there now, without the states the service set by itself. */
  list(person: string): readonly ServiceChange[] {
    const { byItself } = this.accountOf(person)
    return this.all(person).filter((change) => !byItself.has(change))
  }

  /** The same with them, as a read has it. */
  all(person: string): readonly ServiceChange[] {
    return [...this.accountOf(person).list.values()]
  }

  private changes(person: string, cursor: string | null) {
    return this.ask(person, (account) => {
      const since = cursor !== null && this.sinceCursor
      return {
        changes: since
          ? account.log.slice(Number(cursor))
          : [...account.list.values()],
        cursor: this.sinceCursor ? String(account.log.length) : null,
        whole: !since,
      }
    })
  }

  readonly write: LiveService['write'] = (person, changes) =>
    this.ask(person, (account) => {
      const taken = changes.filter((change) => this.takes(change))
      for (const change of taken) account.apply(change)
      this.written.push({ person, changes: taken })
      return { leftOut: changes.filter((change) => !this.takes(change)) }
    })

  /** Simkl has no Nota of an episode, and a show is not watched as one. */
  private takes({ change, title }: ServiceChange) {
    const own = title.kind === 'episode' ? ['watched', 'unwatched'] : null
    return (
      this.knows(title) &&
      !(this.oneEntry && own?.includes(change) === false) &&
      !(this.oneEntry && title.kind === 'show' && change === 'unwatched')
    )
  }

  private accountOf(person: string) {
    const account = this.accounts.get(person)
    if (account === undefined) throw new Error(`${person} is not connected`)
    return account
  }

  /** As the app: a refused grant is said once, and then there is none. */
  private access(person: string) {
    if (this.revoked.delete(person)) return ACCESS_REVOKED
    return this.accounts.has(person) ? `fake-token-of-${person}` : null
  }

  private ask<A>(
    person: string,
    answer: (account: Account) => A,
  ): Effect.Effect<A | null | typeof ACCESS_REVOKED, SourceFailure> {
    return Effect.suspend(
      (): Effect.Effect<A | null | typeof ACCESS_REVOKED, SourceFailure> => {
        const access = this.access(person)
        if (access === null || access === ACCESS_REVOKED)
          return Effect.succeed(access)
        if (this.failure !== null)
          return Effect.fail(
            new SourceFailure({ reason: this.failure, transient: false }),
          )
        return Effect.succeed(answer(this.accountOf(person)))
      },
    )
  }
}
