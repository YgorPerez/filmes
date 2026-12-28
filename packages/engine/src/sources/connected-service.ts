import { Context, type Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import type { EngineError, Environment } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import type { ServiceId } from './service-ids.ts'
import type { Transport } from './Source.ts'
import type { SourceFailure } from './failure.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'

// A connected service [connected service] (#4193, spec #4191): an account outside that a Pessoa connected and the Finder
// reads and writes, or only writes. Each one is a `LiveService`, with only what differs from the others: the numbers it
// names a title by, its score scale, and its own way to read and to write. What is the same for all (whose change wins, the echo, the
// limits) is not here, nor in any of them.
//
// The app owns the login and the tokens (`frontend/src/platform/connected-service.ts`) and gives the engine a
// `ServiceConnection`. A service switched off (`FILMES_CONNECTIONS_OFF`), or without its keys, is not in
// `LiveServices`: whoever goes through them has nothing to read, send or say about it.

/** What the app answers when the service refused a Pessoa's grant, or it ended
 * with no way to renew it: the app dropped it, and she has to connect again. */
export const ACCESS_REVOKED: unique symbol = Symbol('service access revoked')

/** The access to her account: the token, `null` without her consent, or
 * `ACCESS_REVOKED`. */
export type ServiceAccess = string | null | typeof ACCESS_REVOKED

/** Missing titles that one whole read asks about, in time for the rest of it.
 * More than the limits let go at once: that many gone are a question for her. */
export const MOST_MISSING = 1000

/** What the last sync of a connection left [sync record]. It goes with the
 * connection: she disconnects or connects again, and it is gone. */
export interface SyncRecord {
  /** Where the next read starts, in the service's own words; null for the
   * whole list. */
  readonly cursor: string | null
  /** When a sync last went through, in milliseconds; null before the first. */
  readonly syncedAt: number | null
  /** The status or code of the failure since then, or null. */
  readonly failure: string | null
  /** When the last one started, whatever came of it, in milliseconds. */
  readonly triedAt?: number | null
  /** The service asked for no request before this, in milliseconds: her day's
   * quota there ran out. */
  readonly waitUntil?: number | null
}

/** A sync record on hold until the data it goes with is kept
 * (`imports/service-lease.ts`). Called with whether it was; false when another
 * run has the lease by now, and settles it. */
export interface StagedSync {
  (commit: boolean): boolean | undefined
  /** What the data's own write marks itself with. Absent: nothing outlives the
   * process, and there is nothing to settle. */
  readonly id?: string
  /** Whether the run still has the lease, and she the connection. Never waits:
   * it is asked inside the write of her data. */
  readonly held?: () => boolean
}

/** The app supplies consented credentials from its server-only store. */
export interface ServiceConnection {
  /** The app's own id there, which some services want in each request. */
  readonly clientId: string
  /** `refused`: the token the service has just refused, so it is renewed
   * before its time, unless somebody else already did. */
  readonly accessToken: (
    person: string,
    signal: AbortSignal,
    refused?: string,
    lease?: string,
  ) => Promise<ServiceAccess>
  /** Only a grant whose token explicitly includes the required write scope. */
  readonly writeToken?: ServiceConnection['accessToken']
  /** Whether what she agreed to as she connected is that everything goes
   * there. When false, a sync only reads it; absent: yes. */
  readonly sendsAll?: boolean
  /** Whether she has her own account connected, without asking the service
   * (#1741: her Trakt watches are hers to edit). Absent: never. */
  readonly connected?: (person: string) => Promise<boolean>
  /** Her sync record, or null before the first sync. Absent: none is kept. */
  readonly lastSync?: (
    person: string,
    lease?: string,
  ) => Promise<SyncRecord | null>
  /** Keeps `record`, while she is still connected. */
  readonly keepSync?: (person: string, record: SyncRecord) => Promise<void>
  /** If acquisition stamps triedAt, check the previous attempt against
   * triedThrough atomically and omit the lease's own stamp from lastSync.
   * Null when busy or a newer attempt won the race. */
  readonly startSync?: (
    person: string,
    forMs: number,
    triedThrough?: number,
  ) => Promise<string | null>
  /** Keeps `record` on hold until her data is kept. Null if the lease is gone,
   * or an earlier one still has to be settled. */
  readonly stageSync?: (
    person: string,
    lease: string,
    record: SyncRecord,
  ) => Promise<StagedSync | null>
  /** The one on hold that a run before this lease left. */
  readonly stagedSync?: (
    person: string,
    lease: string,
  ) => Promise<StagedSync | null>
  readonly endSync?: (person: string, lease: string) => Promise<void>
  /** An account's own number under a secret of the app's, to know it again
   * without keeping it. Absent: it is not known again. */
  readonly signed?: (account: string) => string
}

/** The bases whose numbers a service names a title by. */
export type NumberBase =
  | 'imdb'
  | 'tmdb'
  | 'tvdb'
  | 'simkl'
  | 'anilist'
  | 'anidb'
  | 'mal'
  | 'kitsu'

/** A title on a service. */
export interface ServiceTitle {
  readonly kind: 'film' | 'show' | 'episode'
  /** Its numbers; for an Episódio with a `number`, those of what holds it. */
  readonly ids: Readonly<Partial<Record<NumberBase, string>>>
  /** An Episódio the service counts inside the show or entry of `ids`, for
   * having no number of its own. */
  readonly season?: number
  readonly number?: number
  /** An entry of an anime site: its episodes count from 1 in the entry, and
   * the anime id map says which Título it is (#4184). */
  readonly anime?: true
  /** What the service calls it, to show one the Catálogo does not have. */
  readonly name?: string
  readonly year?: number
  /** The end of its page's address there. */
  readonly slug?: string
}

/** Where she is with a title, as the services' lists have it. */
export type ServiceState =
  | 'planned'
  | 'watching'
  | 'paused'
  | 'left'
  | 'completed'

/** On a service where each state is a list of its own (`states`): the ones the
 * title leaves with this change. It stays in the others, which may be hers. */
type Leaves = readonly ServiceState[]

/** The dates of an entry, on a service that `counts`: one for all that was
 * watched last, and not one for each episode. */
interface EntryDates {
  readonly started: string | null
  readonly progressed: string | null
  readonly finished: string | null
}

/** An entry as the Finder last read it, on a service that `counts`. */
export interface AgreedEntry {
  /** Its last episode seen; of a film, 1. */
  readonly seen: number
  readonly rating: number | null
  readonly exact?: number | undefined
  readonly state: ServiceState | null
}

/** What a write to a service that `counts` goes by, besides its change. */
interface WriteBasis {
  /** The entry as the Finder knows it, null for none. What is otherwise there
   * by now she moved, and the write leaves it. Absent: nobody looked, and
   * nothing is lowered. */
  readonly agreed?: AgreedEntry | null
  /** To or from the service: the dates of the entry. In an undo, the ones to
   * put back, only those that the Finder moved. */
  readonly dates?: Partial<EntryDates>
  /** The day that the Finder itself gave there to a watch that leaves. */
  readonly wrote?: string
}

/** One change of her list, to or from a service. `at` is when it happened, a
 * day or an instant in ISO 8601; null when nobody knows. */
export type ServiceChange = WriteBasis & Change
type Change =
  | {
      readonly change: 'watched'
      readonly title: ServiceTitle
      readonly at: string | null
      /** The number of this one viewing, on a service that counts `plays`. */
      readonly play?: string
    }
  | {
      readonly change: 'rated'
      readonly title: ServiceTitle
      /** From 1 to 10, whole, as the Finder keeps every Nota (its half stars
       * are the same ten steps): the service turns it from and to its own
       * scale. */
      readonly rating: number
      /** The service's own score, when it is finer than `rating` tells: an
       * undo puts that one back. */
      readonly exact?: number
      readonly at: string | null
    }
  | {
      readonly change: 'state'
      readonly title: ServiceTitle
      readonly state: ServiceState
      readonly at: string | null
      readonly leaves?: Leaves
    }
  | {
      /** What it had of the title is gone: every watch, its rating, or its
       * state, which takes it out of her list, and on a `oneEntry` service
       * everything else of it too. */
      readonly change: 'unwatched' | 'unrated' | 'unlisted'
      readonly title: ServiceTitle
      /** Only these viewings of an `unwatched` title. */
      readonly plays?: readonly string[]
      readonly leaves?: Leaves
    }

/** What a read brought. */
export interface ServiceRead {
  readonly changes: readonly ServiceChange[]
  /** The next read's cursor; null for it to be whole again. */
  readonly cursor: string | null
  /** The changes are her whole list there, all of it answered: what the last
   * one had and this one has not is a deletion. False when they are only what
   * changed, or when a part did not come. */
  readonly whole: boolean
  /** The titles these changes say all of: what an earlier read had of one and
   * this has not is gone. In a whole read, a title not here came in part. */
  readonly complete?: readonly ServiceTitle[]
  /** Every title she has there now, by its own number, when the service can
   * only say that of what left: the ones not here are gone. */
  readonly listed?: readonly string[]
  /** The titles she has there that this read does not tell, for being adult or
   * impossible to read: each by the first of the service's own `numbers`, as
   * `kitsu:66`, and with nothing else of it. They are not told, which is not
   * the same as gone: what was known of them stays, nothing goes there, and an
   * undo leaves them. A service that keeps some back refuses their writes too,
   * since a later read of changes alone may not name them again. */
  readonly withheld?: readonly string[]
  /** What a Nota of the Finder's reads back as there, when her scale has fewer
   * steps than ten. Both are the same Nota. Absent: itself. */
  readonly kept?: (rating: number) => number
}

/** What a write left out: the title is not one the service knows, or it has no
 * place for the change. The rest was written. */
export interface ServiceWritten {
  readonly leftOut: readonly ServiceChange[]
  /** What else stayed there, in an undo, of changes that were made: a date the
   * service does not empty. */
  readonly stayed?: number
  /** The Notas of an undo: what each title whose score it wrote has now, by the
   * service's own number, null for none. The agreement takes them as they are,
   * or the next read would take one for an edit of hers. */
  readonly notas?: ReadonlyMap<string, number | null>
  /** She has one of them there that no read told of, as one that was adult by
   * then: the next read has to be of her whole list. */
  readonly untold?: true
}

/** `null` without her consent, `ACCESS_REVOKED` when the service refused it. */
type OnHerAccount<A> = Effect.Effect<
  A | null | typeof ACCESS_REVOKED,
  SourceFailure,
  Environment | Run | Transport
>

/** What a read or a write can meet besides: it goes by what the engine keeps
 * of her account, and a write keeps a record as it goes. */
type OnHerRecord<A> = Effect.Effect<
  A | null | typeof ACCESS_REVOKED,
  SourceFailure | EngineError | GitError | SqliteError,
  Environment | Run | Transport | DataStore
>

/** Runs one request that adds plays of the `titles` (IMDb), and keeps what
 * its own answer says of them (`imports/service-plays.ts`). */
export type NotePlays = <A>(
  titles: readonly string[],
  request: OnHerAccount<A>,
) => OnHerRecord<A>

/** What an entry of an anime list holds that the Finder may write: where she
 * is with it, how many episodes she saw and her Nota from 1 to 10, 0 for
 * none. */
export interface EntryFields {
  readonly status?: ServiceState
  readonly progress?: number
  readonly score?: number
}

/** Writes to one entry of her list, whole and with nothing read
 * (`imports/mal-send.ts`). Both may be repeated. `refused`: the service takes
 * no entry of that title. */
export interface EntryWrites {
  readonly put: (
    person: string,
    id: number,
    fields: EntryFields,
    lease?: string,
  ) => OnHerAccount<'done' | 'refused'>
  readonly remove: (
    person: string,
    id: number,
    lease?: string,
  ) => OnHerAccount<'done' | 'refused'>
}

/** A service that is on, over the connection the app keeps. */
export interface LiveService {
  readonly id: ServiceId
  /** As she reads it: "Trakt". */
  readonly name: string
  /** The numbers it takes and gives. */
  readonly numbers: readonly NumberBase[]
  /** Its own scores: from `step` to `max`. One finer than ten steps loses
   * detail in `rating`, and says it in `exact`. */
  readonly scale: { readonly max: number; readonly step: number }
  readonly connection: ServiceConnection
  /** Accepts each episode by its own IMDb number. */
  readonly episodeIds?: boolean
  /** A title is a single entry there: its watches, its Nota and its state come
   * and go together, and some writes move the state by themselves. What a write
   * may be for it is in `imports/service-entry.ts`. */
  readonly oneEntry?: true
  /** It dates a Nota with the last change of its entry, whatever that was: the
   * same Nota with a new date is no edit of hers, and one the Finder sent has
   * the time it got there. */
  readonly entryDates?: true
  /** It keeps how many episodes of an entry she has seen, and not which: only
   * the last ones can be taken out. */
  readonly counts?: true
  /** By a setting of hers, a title that turns adult leaves her list there as
   * if she had taken it out. */
  readonly hides?: true
  /** It counts every viewing: a watch sent twice is there twice, and only an
   * `unwatched` with its `plays` spares the others. What goes there is in
   * `imports/service-plays.ts`. */
  readonly plays?: true
  /** The states it has a place for, each one a list of its own; absent: all,
   * and a title has one. */
  readonly states?: Readonly<Record<'film' | 'show', readonly ServiceState[]>>
  /** For how long after a write a read may still tell what was there before
   * it, in milliseconds. Absent: never. */
  readonly staleMs?: number
  /** Which account this is, in the service's own words, to know hers again as
   * she reconnects; null when it does not say. Absent: it cannot be known. */
  readonly account?: (
    person: string,
    lease?: string,
  ) => OnHerAccount<{ readonly id: string | null }>
  /** The title's page there, for whoever shows what came from it. */
  readonly page?: (title: ServiceTitle) => string | null
  /** Her changes since `cursor`; null for her whole list. No `read` on a
   * service the Finder only writes to (MyAnimeList, #4199): what she has there
   * is not known, so nothing of it comes in, wins or counts as a deletion. */
  readonly read:
    | ((
        person: string,
        cursor: string | null,
        lease?: string,
        /** Where the service `hides`: the numbers of what the Finder knows
         * there. One that a whole read finds missing is in `withheld`, unless
         * the service shows its title and she just does not have it. */
        known?: readonly string[],
      ) => OnHerRecord<ServiceRead>)
    | null
  /** On a service with no `read` whose entries hold a count: what goes there is
   * decided entry by entry, and `write` is not used. */
  readonly entries?: EntryWrites
  /** The cursor a read would leave now, by the cheapest question there is: the
   * same one as before says that nothing changed there since. Absent: only a
   * read can tell. */
  readonly cursor?: (
    person: string,
    lease?: string,
  ) => OnHerAccount<{ readonly cursor: string }>
  /** Writes `changes`, in order of kind. Writing one twice changes nothing
   * more there, but for a watch where it counts `plays`: each request of those
   * goes through `notes`, since a later one may be refused. */
  readonly write: (
    person: string,
    changes: readonly ServiceChange[],
    lease?: string,
    notes?: NotePlays,
  ) => OnHerRecord<ServiceWritten>
  /** The undo's write, for an account that keeps more than the agreement
   * says: a count, or a finer score. It puts back what it had, only while it
   * has just what the Finder put there, and leaves out the rest. Absent: the
   * undo goes by `write`. */
  readonly takeBack?: (
    person: string,
    changes: readonly ServiceChange[],
    lease?: string,
  ) => OnHerRecord<ServiceWritten>
  /** Of a `takeBack` whose answer never got to the agreement, what it did all
   * the same, by the service's own number: of the ones not here, nothing. */
  readonly tookBack?: (
    person: string,
    numbers: readonly string[],
    lease?: string,
  ) => OnHerRecord<ReadonlyMap<string, TookBack>>
}

/** What an undo did to one title there. */
export interface TookBack {
  /** The changes it left out, by their order among the ones of the title. */
  readonly left: readonly number[]
  readonly stayed: number
  /** As in `ServiceWritten.notas`; absent when it wrote no score. */
  readonly nota?: number | null
}

/** The services that are on in this process, in the order they are sent to. */
export const LiveServices = Context.Reference<readonly LiveService[]>(
  '@filmes/engine/sources/LiveServices',
  { defaultValue: () => [] },
)
