// Editing and deleting a watch her Trakt gave (#1745, map #1740). With her
// own Trakt connected and her consent, a Histórico item from Trakt is hers
// to change, and the change goes to Trakt so its next read does not bring
// it back: a Nota to `/sync/ratings` (or `/sync/ratings/remove`), a new
// day and a delete to `/sync/history` (the old play removed by its history
// id, the new one added at noon of the day). A Série de TV's plays are its
// episodes on Trakt: only its Nota goes; its day and its removal stay here.
//
// The change is kept in her file first (`trakt_edits:`, `people/
// trakt-edits.ts`) and her Trakt Fatos load again with it on top, so it
// holds whatever Trakt answers. Trakt failing, taking too long or refusing
// her grant is a warning, as in the Envio ao Trakt (#295): the change
// stays. Letterboxd's and the other imports' watches stay read-only.

import { Effect } from 'effect'
import { isIsoDate } from '../compat/parse.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import { resolvePerson, savePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { TraktEdit } from '../people/trakt-edits.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'
import { filmName, unknownToTrakt } from '../sessions/trakt.ts'
import {
  history,
  HISTORY_PAGE_MAX,
  type HistoryItem,
} from '../social/history.ts'
import type { Transport } from '../sources/Source.ts'
import {
  guardTraktSend,
  TRAKT_REVOKED,
  TraktAccess,
  traktRevokedWarning,
  traktTimestamp,
  writeTrakt,
  type TraktConnection,
  type TraktItems,
  type TraktSyncPath,
} from '../sources/Trakt.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { reloadPersonTrakt, traktPlays, type TraktPlay } from './trakt.ts'

export interface TraktWatchEditInput {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The Histórico item's id. */
  readonly id: string
  /** Its new day, `YYYY-MM-DD`; absent keeps it. A Trakt play always has
   * a day: "não lembro" is no day for it. */
  readonly watched?: string | undefined
  /** Her Nota from 1 to 10; `null` takes it out; absent keeps it. */
  readonly rating?: number | null | undefined
  /** Who asked: the commit's author. */
  readonly author: Author
}

export interface TraktWatchRemoveInput {
  readonly person: string
  readonly id: string
  readonly author: Author
}

export interface TraktWatchResult {
  readonly person: string
  readonly id: string
  /** Trakt took the change. */
  readonly sent: boolean
  /** Trakt failed or refused her grant, or did not know the film: the
   * change stayed here. */
  readonly warnings?: readonly string[]
}

type Deps = Environment | Sqlite | Run | DataStore | Transport

const FAILED =
  'A mudança ficou no filmes, mas o envio ao Trakt falhou. Ela volta do Trakt na próxima leitura só no filmes, que a guarda.'
const UNNAMED =
  'O Trakt não deu o id desta vez do filme, e ele tem outras: apague-a no Trakt também.'
const NOT_SENT =
  'A mudança ficou no filmes, mas não foi ao Trakt: o Trakt não está conectado com o seu sim.'

/** The item of her Histórico with `id`, read as she sees hers. */
const findItem = (slug: string, id: string) =>
  Effect.gen(function* () {
    let before: string | undefined
    for (;;) {
      const page = yield* history({
        person: slug,
        viewer: slug,
        limit: HISTORY_PAGE_MAX,
        ...(before !== undefined && { before }),
      })
      const found = page.items.find((item) => item.id === id)
      if (found !== undefined) return found
      if (page.next === null) return null
      before = page.next
    }
  })

/** Her Trakt watch, or why it is not hers to change. */
const traktWatch = (person: Person, id: string) =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (connection === null)
      return yield* engineError(
        'source_unavailable',
        'o Trakt não está configurado neste servidor (FILMES_TRAKT_CLIENT_ID)',
        'trakt_off',
      )
    const item = yield* findItem(person.slug, id)
    if (item === null || item.source.kind !== 'trakt')
      return yield* engineError(
        'not_found',
        `nenhuma vez do Trakt de ${person.name} tem o id '${id}'`,
      )
    if (!item.editable)
      return yield* engineError(
        'invalid_usage',
        `${person.name} não conectou o Trakt`,
        'trakt_not_linked',
      )
    return { connection, item }
  })

/** The watch's Trakt Fatos: its plays and its Nota. */
const factsOf = (db: Connection, slug: string, item: HistoryItem) =>
  Effect.gen(function* () {
    const ids = item.facts.filter((fact) => fact.startsWith('trakt:'))
    const marks = ids.map(() => '?').join(', ')
    const rows =
      ids.length === 0
        ? []
        : yield* db.all(
            `SELECT fato_id, 'play' AS kind FROM ja_visto WHERE pessoa = ? AND fato_id IN (${marks})
             UNION ALL
             SELECT fato_id, 'rating' FROM notas WHERE pessoa = ? AND fato_id IN (${marks})`,
            slug,
            ...ids,
            slug,
            ...ids,
          )
    const others = yield* db.get(
      `SELECT count(*) AS n FROM ja_visto WHERE pessoa = ? AND filme_id = ?
       AND fato_id LIKE 'trakt:%'`,
      slug,
      item.film,
    )
    return {
      ids,
      plays: rows
        .filter((r) => r['kind'] === 'play')
        .map((r) => text(r, 'fato_id')),
      rated: rows.some((r) => r['kind'] === 'rating'),
      allPlays: Number(others?.['n'] ?? 0),
    }
  })

type Facts = Effect.Success<ReturnType<typeof factsOf>>

/** Saves the edit in her file and loads her Trakt Fatos again with it. */
const keep = (
  person: Person,
  edit: TraktEdit,
  author: Author,
  message: string,
) =>
  Effect.gen(function* () {
    const saved: Person = {
      ...person,
      traktEdits: [...(person.traktEdits ?? []), edit],
    }
    return yield* (yield* DataStore).transaction({ author, message }, (db) =>
      Effect.gen(function* () {
        const plays = yield* traktPlays(db, person)
        yield* savePerson(saved)
        yield* reloadPersonTrakt(db, saved)
        return plays
      }),
    )
  })

interface Change {
  /** The plays to take out of her Trakt history. */
  readonly drop: readonly TraktPlay[]
  /** The plays the edit could not name on Trakt (no history id). */
  readonly unnamed: number
  /** The day of a play to add. */
  readonly add: string | null
  /** Her Nota to set (1 to 10), `null` to take out, absent to keep. */
  readonly rating?: number | null
  /** The Nota's day on Trakt. */
  readonly rated: string
}

/** The posts of a change, in order. */
const postsOf = (
  item: HistoryItem,
  change: Change,
  allPlays: number,
): ReadonlyArray<readonly [TraktSyncPath, TraktItems]> => {
  const ids = { ids: { imdb: item.film } }
  const posts: Array<readonly [TraktSyncPath, TraktItems]> = []
  if (item.kind !== 'show') {
    const named = change.drop.flatMap(({ play }) =>
      play === null ? [] : [play.toString()],
    )
    if (named.length > 0)
      posts.push(['history/remove', { ids: named.map(Number) }])
    // No history id: the film itself, only when these are all its plays.
    if (change.unnamed > 0 && change.drop.length === allPlays)
      posts.push(['history/remove', { movies: [ids] }])
    if (change.add !== null)
      posts.push([
        'history',
        { movies: [{ ...ids, watched_at: traktTimestamp(change.add) }] },
      ])
  }
  const key = item.kind === 'show' ? 'shows' : 'movies'
  if (change.rating === null) posts.push(['ratings/remove', { [key]: [ids] }])
  else if (change.rating !== undefined)
    posts.push([
      'ratings',
      {
        [key]: [
          {
            ...ids,
            rating: change.rating,
            rated_at: traktTimestamp(change.rated),
          },
        ],
      },
    ])
  return posts
}

/** Sends the change to her Trakt: whether it went, and the warnings. */
const send = (
  connection: TraktConnection,
  person: Person,
  item: HistoryItem,
  change: Change,
  allPlays: number,
) =>
  Effect.gen(function* () {
    const posts = postsOf(item, change, allPlays)
    let sent = posts.length > 0
    const warnings = yield* guardTraktSend(FAILED, (warnings) =>
      Effect.gen(function* () {
        let unknown = false
        for (const [kind, body] of posts) {
          const out = yield* writeTrakt(kind, body, connection, person.slug)
          if (out === TRAKT_REVOKED) {
            warnings.push(traktRevokedWarning(person.name))
            sent = false
            return warnings
          }
          if (out === null) {
            warnings.push(NOT_SENT)
            sent = false
            return warnings
          }
          if (out.length > 0) unknown = true
        }
        if (unknown) {
          warnings.push(unknownToTrakt(yield* filmName(item.film)))
          sent = false
        }
        if (change.unnamed > 0 && change.drop.length !== allPlays) {
          warnings.push(UNNAMED)
          sent = false
        }
        return warnings
      }),
    )
    if (warnings.includes(FAILED)) sent = false
    return { sent, warnings }
  })

const resultOf = (
  person: Person,
  id: string,
  out: { sent: boolean; warnings: readonly string[] },
): TraktWatchResult => ({
  person: person.slug,
  id,
  sent: out.sent,
  ...(out.warnings.length > 0 && { warnings: [...new Set(out.warnings)] }),
})

const playsOf = (
  facts: Facts,
  plays: ReadonlyMap<string, TraktPlay>,
): { drop: TraktPlay[]; unnamed: number } => {
  const drop = facts.plays.flatMap((fact) => {
    const play = plays.get(fact)
    return play === undefined ? [] : [play]
  })
  return { drop, unnamed: drop.filter(({ play }) => play === null).length }
}

/** Changes the day or the Nota of a watch her Trakt gave, here and on
 * Trakt. */
export const traktWatchEdit = (
  input: TraktWatchEditInput,
): Effect.Effect<
  TraktWatchResult,
  EngineError | SqliteError | GitError,
  Deps
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const { today } = yield* Run
    if (
      input.watched !== undefined &&
      (!isIsoDate(input.watched) || input.watched > today)
    )
      return yield* engineError(
        'invalid_usage',
        `o dia precisa ser uma data até hoje: ${input.watched}`,
      )
    const rating = input.rating
    if (
      rating !== undefined &&
      rating !== null &&
      !(Number.isInteger(rating) && rating >= 1 && rating <= 10)
    )
      return yield* engineError(
        'invalid_usage',
        `a nota vai de 1 a 10, inteira: ${rating}`,
      )
    const { connection, item } = yield* traktWatch(person, input.id)
    const facts = yield* (yield* Sqlite).read((db) =>
      factsOf(db, person.slug, item),
    )
    const day =
      input.watched !== undefined && input.watched !== item.day
        ? input.watched
        : undefined
    const nota =
      rating !== undefined &&
      rating !== item.rating &&
      !(rating === null && !facts.rated)
        ? rating
        : undefined
    if (day === undefined && nota === undefined)
      return { person: person.slug, id: input.id, sent: false }
    const rated = day ?? item.day ?? item.recorded
    const plays = yield* keep(
      person,
      {
        facts: facts.ids,
        film: item.film,
        ...(day !== undefined && { day }),
        ...(nota !== undefined && { rating: nota }),
        ...(nota !== undefined && nota !== null && !facts.rated && { rated }),
        on: today,
      },
      input.author,
      `edit trakt watch ${person.slug}: ${item.film}`,
    )
    const moved =
      day === undefined ? { drop: [], unnamed: 0 } : playsOf(facts, plays)
    const out = yield* send(
      connection,
      person,
      item,
      {
        ...moved,
        add: day ?? null,
        ...(nota !== undefined && { rating: nota }),
        rated,
      },
      facts.allPlays,
    )
    return resultOf(person, input.id, out)
  })

/** Deletes a watch her Trakt gave, here and on Trakt: its plays and, when
 * it holds the Nota, the Nota. */
export const traktWatchRemove = (
  input: TraktWatchRemoveInput,
): Effect.Effect<
  TraktWatchResult,
  EngineError | SqliteError | GitError,
  Deps
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const { today } = yield* Run
    const { connection, item } = yield* traktWatch(person, input.id)
    const facts = yield* (yield* Sqlite).read((db) =>
      factsOf(db, person.slug, item),
    )
    const plays = yield* keep(
      person,
      { facts: facts.ids, film: item.film, removed: true, on: today },
      input.author,
      `remove trakt watch ${person.slug}: ${item.film}`,
    )
    const out = yield* send(
      connection,
      person,
      item,
      {
        ...(item.kind === 'show'
          ? { drop: [], unnamed: 0 }
          : playsOf(facts, plays)),
        add: null,
        ...(facts.rated && { rating: null }),
        rated: today,
      },
      facts.allPlays,
    )
    return resultOf(person, input.id, out)
  })
