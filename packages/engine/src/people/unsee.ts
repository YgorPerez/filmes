import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import {
  engineError,
  type EngineError,
  type Environment,
} from '../runtime/EngineError.ts'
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
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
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
// write. The app keeps `undo`, the lines it took out, for its "Desfazer": they go back as they were, so their fato_ids,
// dates and Fonte are the same. A Já visto an import or a Sessão gave is not hers to delete here: while one is there, Não
// vi refuses with its Fonte (`seen_elsewhere`), and the film page names it (`seenElsewhere`).
//
// The app sends the removal to her Trakt (`unseenToTrakt`) only once "Desfazer" is gone, after 10 seconds: her history and
// her rating of the film, when she connected her own account and consented. It sends nothing once the film is seen again
// (she undid it, or saw it since). Trakt failing is a warning, as in the Envio ao Trakt (#295): the film stays not seen.

export interface UnseeInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The film's Catálogo id (tt...). */
  readonly film: string
}

export interface UnseeResult {
  readonly person: string
  readonly film: string
  /** How many of her Já vistos left her file. */
  readonly removed: number
  /** What "Desfazer" gives back to `restoreUnseen`; the app keeps it, never the page. */
  readonly undo: string
}

const ownSeen = (person: Person, film: string) =>
  Effect.map(items(person, 'seen'), (all) =>
    all.filter((seen) => seen.target === film),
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
      const own = yield* ownSeen(person, input.film)
      if (own.length === 0)
        return yield* engineError(
          'unknown_seen',
          `${person.slug} não tem Já visto de ${input.film} no arquivo`,
        )
      let updated = person
      for (const seen of own) updated = yield* removeItem(updated, 'seen', seen)
      yield* savePersonAndSync(db, updated)
      return {
        person: person.slug,
        film: input.film,
        removed: own.length,
        undo: JSON.stringify(own.map(seenLine)),
      }
    }),
  )

export interface RestoreUnseenInput extends WrittenBy {
  readonly person: string
  readonly film: string
  /** `unseeFilm`'s `undo`. */
  readonly undo: string
}

export interface RestoreUnseenResult {
  readonly person: string
  readonly film: string
  /** The fato_ids back in her file. */
  readonly restored: readonly string[]
}

/** The Já vistos `undo` holds, all of `film`, or null when it is no undo of that film. */
const undone = (undo: string, film: string): Seen[] | null => {
  let lines: unknown
  try {
    lines = JSON.parse(undo)
  } catch {
    return null
  }
  if (!Array.isArray(lines) || lines.length === 0) return null
  const seen = lines.map((line) =>
    typeof line === 'string' ? seenOfLine(line) : null,
  )
  return seen.every((s): s is Seen => s !== null && s.target === film)
    ? seen
    : null
}

/** "Desfazer": puts back what `unseeFilm` took out, as it was. */
export const restoreUnseen = (
  input: RestoreUnseenInput,
): Effect.Effect<RestoreUnseenResult, PersonWriteError, PersonServices> =>
  writePerson(input, `desfazer nao vi ${input.person}: ${input.film}`, (db) =>
    Effect.gen(function* () {
      const person = yield* resolvePerson(input.person)
      const seen = undone(input.undo, input.film)
      if (seen === null)
        return yield* engineError(
          'invalid_usage',
          `o desfazer não é de ${input.film}`,
        )
      let updated = person
      for (const item of seen)
        updated = (yield* addItem(updated, 'seen', item)).person
      yield* savePersonAndSync(db, updated)
      return {
        person: person.slug,
        film: input.film,
        restored: seen.map((item) => seenId(person.slug, item)),
      }
    }),
  )

export interface UnseenToTraktInput {
  readonly person: string
  readonly film: string
}

export interface UnseenToTraktResult {
  readonly person: string
  readonly film: string
  /** Trakt took the removal. */
  readonly sent: boolean
  /** Trakt failed, refused her grant or did not know the film. */
  readonly warnings?: readonly string[]
}

const FAILED =
  'O filme saiu do Finder, mas o envio ao Trakt falhou: tire-o do histórico do Trakt também.'

/** Takes the film out of her Trakt history and ratings, unless she has seen it again. */
export const unseenToTrakt = (
  input: UnseenToTraktInput,
): Effect.Effect<
  UnseenToTraktResult,
  EngineError | SqliteError,
  Environment | Sqlite | Run | DataStore | Transport
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const none = { person: person.slug, film: input.film, sent: false }
    const connection = yield* TraktAccess
    if (connection === null) return none
    const again = yield* (yield* Sqlite).read((db) =>
      db.get(
        'SELECT 1 FROM ja_vistos WHERE pessoa = ? AND filme_id = ? LIMIT 1',
        person.slug,
        input.film,
      ),
    )
    if (again !== undefined) return none
    const body: TraktItems = { movies: [{ ids: { imdb: input.film } }] }
    const posts: TraktSyncPath[] = ['history/remove', 'ratings/remove']
    let sent = true
    const warnings = yield* guardTraktSend(FAILED, (warnings) =>
      Effect.gen(function* () {
        for (const kind of posts) {
          const out = yield* writeTrakt(kind, body, connection, person.slug)
          if (out === TRAKT_REVOKED) {
            warnings.push(traktRevokedWarning(person.name))
            sent = false
            return warnings
          }
          if (out === null) {
            sent = false
            return warnings
          }
          if (out.length > 0) {
            warnings.push(unknownToTrakt(yield* filmName(input.film)))
            sent = false
            return warnings
          }
        }
        return warnings
      }),
    )
    if (warnings.includes(FAILED)) sent = false
    return {
      ...none,
      sent,
      ...(warnings.length > 0 && { warnings: [...new Set(warnings)] }),
    }
  })
