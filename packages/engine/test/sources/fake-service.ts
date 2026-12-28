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

class Account {
  /** Everything that happened, in order: a cursor is a place in it. */
  readonly log: ServiceChange[] = []
  readonly list = new Map<string, Kept>()

  apply(change: ServiceChange) {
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
  /** The titles it has; all by default. */
  knows?: (title: ServiceTitle) => boolean
}

export class FakeService implements LiveService {
  readonly id: ServiceId
  readonly name: string
  readonly numbers: readonly NumberBase[]
  readonly scale: LiveService['scale']
  readonly connection: ServiceConnection
  readonly read: LiveService['read']
  /** Each write that got there, in order. */
  readonly written: Array<{
    readonly person: string
    readonly changes: readonly ServiceChange[]
  }> = []
  private readonly accounts = new Map<string, Account>()
  private readonly syncs = new Map<string, SyncRecord>()
  private readonly revoked = new Set<string>()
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
    this.accounts.set(person, new Account())
    this.does(person, ...list)
    return this
  }

  disconnect(person: string) {
    this.accounts.delete(person)
    this.syncs.delete(person)
  }

  /** She takes the Finder's access back on the service itself. */
  revoke(person: string) {
    this.disconnect(person)
    this.revoked.add(person)
  }

  /** What she does there. */
  does(person: string, ...changes: readonly ServiceChange[]) {
    const account = this.account(person)
    for (const change of changes) account.apply(change)
  }

  /** Her list there goes at once, by accident or not. */
  empties(person: string) {
    const account = this.account(person)
    for (const { change, title } of account.list.values())
      account.apply({ change: REMOVAL[change], title })
  }

  /** Every request fails with `reason`, until `up`. */
  down(reason = 'HTTP 503') {
    this.failure = reason
  }

  up() {
    this.failure = null
  }

  /** Her list there now. */
  list(person: string): readonly ServiceChange[] {
    return [...this.account(person).list.values()]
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
      const taken = changes.filter(({ title }) => this.knows(title))
      for (const change of taken) account.apply(change)
      this.written.push({ person, changes: taken })
      return { leftOut: changes.filter(({ title }) => !this.knows(title)) }
    })

  private account(person: string) {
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
        return Effect.succeed(answer(this.account(person)))
      },
    )
  }
}
