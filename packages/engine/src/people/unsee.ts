import { Clock, Effect } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
import { syncsAll } from '../imports/service-plays.ts'
import type { Run } from '../runtime/Run.ts'
import { filmName, unknownToTrakt } from '../sessions/history.ts'
import {
  guardTraktSend,
  TRAKT_REVOKED,
  TraktAccess,
  traktRevokedWarning,
  writeTrakt,
  type Transport,
  type TraktItems,
  type TraktSyncPath,
} from '../sources/Source.ts'
import { releasesIn, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import {
  required,
  savePersonAndSync,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from './actions.ts'
import { seenElsewhere, seenId } from './facts.ts'
import { resolvePerson } from './people.ts'
import {
  addItem,
  items,
  removeItem,
  seenLine,
  seenOfLine,
  type Person,
  type Seen,
} from './Person.ts'

// Não vi (#2029, map #2026): on the film page, Vi is a toggle. On a film she has seen, a tap deletes her own Já vistos of
// the film from her file (the app's Já vi, the Nota she gave in the app, the watch she logged, a former Diário entry) in one
// write. A Já visto an import or a Sessão gave is not hers to delete here: while one is there, Não vi refuses with its
// Fonte (`seen_elsewhere`), and the film page names it (`seenElsewhere`).
//
// The same write holds what it took out in `unseen/<slug>.json`, with a due time (`undoMs` from now, the caller's
// choice): until then "Desfazer" (`restoreUnseen`) puts the lines back as they were, so their fato_ids, dates and Fonte
// are the same. The hold is a document, not process memory, so any process over the store can undo it or send it.
// Past the due time `sendDueUnseen` claims each hold in a transaction, which removes it, and only then sends the
// removal to her Trakt: her history and her rating of the film, when she connected her own account and consented. A
// hold that was undone is gone, so nothing is sent for it, and a claimed one is gone for Desfazer and for a second
// sender. Nothing goes once the film is seen again (she saw it since). Trakt failing is a warning, as in the Envio ao
// Trakt (#295): the film stays not seen.

export interface UnseeInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catálogo id (tt...). */
  readonly film: string
  /** How long, in milliseconds from now, "Desfazer" can bring it back. */
  readonly undoMs: number
}

export interface UnseeResult {
  readonly person: string
  readonly film: string
  /** How many of her Já vistos left her file. */
  readonly removed: number
  /** Until when (ISO 8601) "Desfazer" can bring it back; after it, the removal goes to her Trakt. */
  readonly due: string
}

// --- the holds ---------------------------------------------------------------

const HOLDS_FOLDER = 'unseen'
const holdsPath = (slug: string) => `${HOLDS_FOLDER}/${slug}.json`

/** One Não vi waiting for its due time: the Já visto lines it took out of her file. */
interface Hold {
  readonly film: string
  readonly due: string
  readonly seen: readonly string[]
}

const isHold = (value: unknown): value is Hold => {
  if (typeof value !== 'object' || value === null) return false
  const h = value as Record<string, unknown>
  return (
    typeof h['film'] === 'string' &&
    typeof h['due'] === 'string' &&
    Array.isArray(h['seen']) &&
    h['seen'].every((line) => typeof line === 'string')
  )
}

const parseHolds = (text: string | null): Hold[] => {
  if (text === null) return []
  try {
    const json: unknown = JSON.parse(text)
    return Array.isArray(json) ? json.filter(isHold) : []
  } catch {
    return []
  }
}

const readHolds = (slug: string) =>
  Effect.flatMap(DataStore, (store) =>
    Effect.map(store.read(holdsPath(slug)), parseHolds),
  )

/** Writes her holds; none left removes the file. */
const writeHolds = (slug: string, holds: readonly Hold[]) =>
  Effect.flatMap(DataStore, (store) =>
    holds.length === 0
      ? store.remove(holdsPath(slug))
      : store.write(holdsPath(slug), `${JSON.stringify(holds, null, 2)}\n`),
  )

const isDue = (hold: Hold, now: number) => Date.parse(hold.due) <= now

/** Her own Já vistos of the film, under any id of its work (#3377). */
const ownSeen = (person: Person, film: string, { same }: OtherReleases) =>
  Effect.map(items(person, 'seen'), (all) =>
    all.filter((seen) => same(seen.target, film)),
  )

/** Deletes her own Já vistos, Nota and logged watches of the film, in one write. */
export const unseeFilm = (
  input: UnseeInput,
): Effect.Effect<UnseeResult, PersonWriteError, PersonServices> =>
  writePerson(input, `nao vi ${input.person}: ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const elsewhere = yield* seenElsewhere(
        yield* required(db),
        person.slug,
        input.film,
      )
      if (elsewhere.length > 0)
        return yield* engineError(
          'invalid_usage',
          `${person.name} viu ${input.film} por ${elsewhere.join(', ')}: isso não se apaga pela página do filme`,
          'seen_elsewhere',
        )
      const releases = releasesIn(db)
      const own = yield* ownSeen(person, input.film, releases)
      if (own.length === 0)
        return yield* engineError(
          'unknown_seen',
          `${person.slug} não tem Já visto de ${input.film} no arquivo`,
        )
      let updated = person
      for (const seen of own) updated = yield* removeItem(updated, 'seen', seen)
      yield* savePersonAndSync(db, updated)
      const due = new Date(
        (yield* Clock.currentTimeMillis) + Math.max(0, input.undoMs),
      ).toISOString()
      const holds = yield* readHolds(person.slug)
      const before = holds.find((hold) => releases.same(hold.film, input.film))
      const lines = own.map(seenLine)
      yield* writeHolds(person.slug, [
        ...holds.filter((hold) => hold !== before),
        {
          film: input.film,
          due,
          seen: [...new Set([...(before?.seen ?? []), ...lines])],
        },
      ])
      return {
        person: person.slug,
        film: input.film,
        removed: own.length,
        due,
      }
    }),
  )

export interface RestoreUnseenInput extends WrittenBy {
  readonly person: string
  readonly film: string
}

export interface RestoreUnseenResult {
  readonly person: string
  readonly film: string
  /** The fato_ids back in her file. */
  readonly restored: readonly string[]
}

/** "Desfazer": puts back what `unseeFilm` took out, as it was, while its hold is not due; past it, `undo_expired`. */
export const restoreUnseen = (
  input: RestoreUnseenInput,
): Effect.Effect<RestoreUnseenResult, PersonWriteError, PersonServices> =>
  writePerson(input, `desfazer nao vi ${input.person}: ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const now = yield* Clock.currentTimeMillis
      const holds = yield* readHolds(person.slug)
      const { same } = releasesIn(db)
      const hold = holds.find((h) => same(h.film, input.film))
      const seen = hold?.seen.map(seenOfLine) ?? []
      if (
        hold === undefined ||
        isDue(hold, now) ||
        !seen.every((s): s is Seen => s !== null && same(s.target, input.film))
      )
        return yield* engineError(
          'invalid_usage',
          `já não dá para desfazer o Não vi de ${input.film}`,
          'undo_expired',
        )
      let updated = person
      for (const item of seen)
        updated = (yield* addItem(updated, 'seen', item)).person
      yield* savePersonAndSync(db, updated)
      yield* writeHolds(
        person.slug,
        holds.filter((h) => h !== hold),
      )
      return {
        person: person.slug,
        film: input.film,
        restored: seen.map((item) => seenId(person.slug, item)),
      }
    }),
  )

export interface UnseenSent {
  readonly person: string
  readonly film: string
  /** Trakt took the removal. */
  readonly sent: boolean
  /** Trakt failed, refused her grant or did not know the film. */
  readonly warnings?: readonly string[]
}

export interface DueUnseenResult {
  /** Each hold it claimed, and what Trakt made of it. */
  readonly sent: readonly UnseenSent[]
  /** The next due time (ISO 8601) of a hold still waiting, or null when none is. */
  readonly next: string | null
}

const FAILED =
  'O filme saiu do Finder, mas o envio ao Trakt falhou: tire-o do histórico do Trakt também.'

/** The send's answer when she has not consented: nothing went, and nothing failed. */
const NOT_CONSENTED: readonly string[] = Object.freeze([])

type TraktServices = Environment | Sqlite | Run | DataStore | Transport

/** Claims her due holds, in one transaction that removes them; the ones still waiting stay. */
const claimDue = (slug: string, now: number) =>
  Effect.flatMap(DataStore, (store) =>
    store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `nao vi para o trakt ${slug}` },
      () =>
        Effect.gen(function* () {
          const holds = yield* readHolds(slug)
          const due = holds.filter((hold) => isDue(hold, now))
          if (due.length > 0)
            yield* writeHolds(
              slug,
              holds.filter((hold) => !isDue(hold, now)),
            )
          return {
            due,
            waiting: holds.filter((hold) => !isDue(hold, now)),
          }
        }),
    ),
  )

/** The ids her Já vistos of the film had, which are the ones her Trakt has. */
const heldIds = (hold: Hold) => {
  const ids = hold.seen.flatMap((line) => seenOfLine(line)?.target ?? [])
  return ids.length === 0 ? [hold.film] : [...new Set(ids)]
}

/** What Trakt made of the hold's removal from her history and ratings. */
const removalOutcome = (
  slug: string,
  name: string,
  hold: Hold,
): Effect.Effect<
  Pick<UnseenSent, 'sent' | 'warnings'>,
  EngineError | SqliteError,
  TraktServices
> =>
  Effect.gen(function* () {
    const { film } = hold
    const connection = yield* TraktAccess
    // The sync of the services takes it out, and only the play it knows.
    if (connection === null || syncsAll(connection)) return { sent: false }
    const again = yield* (yield* Sqlite).read((db) =>
      db.get(
        'SELECT 1 FROM ja_vistos WHERE pessoa = ? AND filme_id = shown_title(?) LIMIT 1',
        slug,
        film,
      ),
    )
    if (again !== undefined) return { sent: false }
    const body: TraktItems = {
      movies: heldIds(hold).map((imdb) => ({ ids: { imdb } })),
    }
    const posts: TraktSyncPath[] = ['history/remove', 'ratings/remove']
    const warnings = yield* guardTraktSend(FAILED, (warnings) =>
      Effect.gen(function* () {
        for (const kind of posts) {
          const out = yield* writeTrakt(kind, body, connection, slug)
          if (out === TRAKT_REVOKED)
            return [...warnings, traktRevokedWarning(name)]
          if (out === null) return NOT_CONSENTED
          if (out.length > 0)
            return [...warnings, unknownToTrakt(yield* filmName(film))]
        }
        return warnings
      }),
    )
    if (warnings === NOT_CONSENTED) return { sent: false }
    return warnings.length === 0
      ? { sent: true }
      : { sent: false, warnings: [...new Set(warnings)] }
  })

/** Every hold past its due time, claimed and sent to her Trakt; see the header. */
export const sendDueUnseen: Effect.Effect<
  DueUnseenResult,
  PersonWriteError,
  TraktServices
> = Effect.gen(function* () {
  const store = yield* DataStore
  const now = yield* Clock.currentTimeMillis
  const sent: UnseenSent[] = []
  let next: string | null = null
  for (const path of yield* store.list(HOLDS_FOLDER)) {
    const slug = path.slice(HOLDS_FOLDER.length + 1, -'.json'.length)
    const { due, waiting } = yield* claimDue(slug, now)
    for (const hold of waiting)
      if (next === null || Date.parse(hold.due) < Date.parse(next))
        next = hold.due
    if (due.length === 0) continue
    const person = yield* resolvePerson(slug)
    for (const hold of due)
      sent.push({
        person: slug,
        film: hold.film,
        ...(yield* removalOutcome(slug, person.name, hold)),
      })
  }
  return { sent, next }
})
