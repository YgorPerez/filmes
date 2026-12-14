// The Feed (#598, map #459, ADR 0012): what the Pessoas she follows did on
// the public side, newest first, a page at a time. Three kinds of item
// enter its timeline: an entry of the Diário, on the day it was written, a
// Lista, on the day it was made or last changed (a Lista keeps no date per
// film, so a change is one item, at `edited_on`), and a Sessão pick (#1677),
// the film of a Sessão she was at, on the Sessão's day, naming only her and
// the film. Every other film she watched (an import, Dar notas, the
// Cartaz's Já vi) has no day to sit on: `feedWatched` gives those, one row
// per Pessoa. The picks and the rows follow her switch (`showWatched`). It
// reads the derived tables (`follows`, `diary_entries`, `film_lists`, the
// Já vistos and Sessões) and asks the visibility rule about each item, so a
// private item, a closed Perfil, a Bloqueio or an Oculto keep it out.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { ResultCache } from '../runtime/ResultCache.ts'
import type { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'
import { displayTitleSql } from '../catalog/title.ts'
import { marksOf, type SessionPick, type WatchedMark } from './watched.ts'

/** Items in a page of the Feed when the request names no size. */
export const FEED_PAGE_SIZE = 20

/** The most a page may ask for. */
const FEED_PAGE_MAX = 100

/** Films a Lista item shows. */
const LIST_PREVIEW = 4

export interface FeedInput {
  /** Quem olha: the Pessoa whose Feed it is; `null` follows no one. */
  readonly viewer: Viewer
  /** The `next` of the page before; the first page without it. */
  readonly before?: string
  /** From 1 to 100. */
  readonly limit?: number
}

export interface FeedPerson {
  readonly handle: string
  readonly name: string
}

export interface FeedFilm {
  readonly film: string
  /** The Catálogo's title, or the id of a film that left it. */
  readonly title: string
  readonly year: number | null
}

export interface FeedDiaryEntry extends FeedFilm {
  readonly id: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string | null
  /** The Resenha tells the story: the screen hides it until asked. */
  readonly spoiler: boolean
}

export interface FeedList {
  readonly id: string
  readonly title: string
  readonly description: string | null
  readonly ranked: boolean
  /** Not changed since the day it was made. */
  readonly created: boolean
  /** How many films it has. */
  readonly films: number
  /** Its first films, in her order. */
  readonly preview: readonly FeedFilm[]
}

/** Item do Feed [feed item]. */
export type FeedItem =
  | {
      readonly kind: 'diary'
      /** The day it entered the Feed. */
      readonly at: string
      readonly person: FeedPerson
      readonly entry: FeedDiaryEntry
    }
  | {
      readonly kind: 'list'
      readonly at: string
      readonly person: FeedPerson
      readonly list: FeedList
    }
  | {
      /** The film of a Sessão she was at (#1677), on the Sessão's day. */
      readonly kind: 'session'
      readonly at: string
      readonly person: FeedPerson
      readonly pick: SessionPick
    }

export interface FeedPage {
  readonly items: readonly FeedItem[]
  /** The `before` of the next page; `null` on the last. */
  readonly next: string | null
}

/** An item as the tables give it, before the names. */
interface Row {
  readonly key: string
  readonly at: string
  readonly owner: string
  readonly visibility: 'public' | 'private'
  readonly build: (person: FeedPerson) => FeedItem
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

const filmOf = (row: Record<string, unknown>): FeedFilm => ({
  film: String(row['film']),
  title: String(row['title'] ?? row['film']),
  year: typeof row['year'] === 'number' ? row['year'] : null,
})

/** The order of the Feed, one string per item, newest first: its day, then
 * on the same day a Lista before an entry, the entries by the number of
 * their id (the order they were written) and the Listas by id. */
const keyOf = (at: string, kind: 'd' | 'l', id: string) =>
  `${at} ${kind} ${id.replace(/^.*-(\d+)$/, (_, n: string) => n.padStart(9, '0'))}`

const diaryRows = (db: Connection, people: string) =>
  Effect.map(
    db.all(
      `SELECT d.id, d.person, d.film_id AS film, ${displayTitleSql('f')} AS title, f.ano AS year,
              d.watched, d.rating, d.rewatched, d.writeup, d.spoiler,
              d.visibility, d.created
         FROM diary_entries d LEFT JOIN filmes f ON f.id = d.film_id
        WHERE d.person IN (SELECT value FROM json_each(?))`,
      people,
    ),
    (rows) =>
      rows.map((row): Row => {
        const id = String(row['id'])
        const at = String(row['created'])
        const rating = row['rating']
        return {
          key: keyOf(at, 'd', id),
          at,
          owner: String(row['person']),
          visibility: row['visibility'] === 'private' ? 'private' : 'public',
          build: (person) => ({
            kind: 'diary',
            at,
            person,
            entry: {
              id,
              ...filmOf(row),
              watched: text(row['watched']),
              rating: typeof rating === 'number' ? rating : null,
              rewatched: row['rewatched'] === 1,
              writeup: text(row['writeup']),
              spoiler: row['spoiler'] === 1,
            },
          }),
        }
      }),
  )

const listItems = (db: Connection, people: string) =>
  Effect.map(
    db.all(
      `SELECT i.list, i.film, ${displayTitleSql('f')} AS title, f.ano AS year
         FROM film_list_items i
         JOIN film_lists l ON l.id = i.list
         LEFT JOIN filmes f ON f.id = i.film
        WHERE l.owner IN (SELECT value FROM json_each(?))
        ORDER BY i.list, i.position`,
      people,
    ),
    (rows) => Map.groupBy(rows, (row) => String(row['list'])),
  )

const listRows = (db: Connection, people: string) =>
  Effect.gen(function* () {
    const items = yield* listItems(db, people)
    const lists = yield* db.all(
      `SELECT id, owner, title, description, ranked, visibility, created_on, edited_on
         FROM film_lists WHERE owner IN (SELECT value FROM json_each(?))`,
      people,
    )
    return lists.map((row): Row => {
      const id = String(row['id'])
      const at = String(row['edited_on'])
      const films = items.get(id) ?? []
      return {
        key: keyOf(at, 'l', id),
        at,
        owner: String(row['owner']),
        visibility: row['visibility'] === 'private' ? 'private' : 'public',
        build: (person) => ({
          kind: 'list',
          at,
          person,
          list: {
            id,
            title: String(row['title']),
            description: text(row['description']),
            ranked: row['ranked'] === 1,
            created: row['created_on'] === row['edited_on'],
            films: films.length,
            preview: films.slice(0, LIST_PREVIEW).map(filmOf),
          },
        }),
      }
    })
  })

/** Whom the viewer follows. */
const followedBy = (viewer: string) =>
  Effect.gen(function* () {
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all('SELECT followed FROM follows WHERE follower = ?', viewer),
    )
    return rows.map((row) => String(row['followed']))
  })

/** The Sessão picks of whom she follows (#1677), which `marksOf` already
 * passed through the rule and her switch. */
const pickRows = (rule: Visibility, people: readonly string[]) =>
  Effect.map(marksOf(rule, people), (marks) =>
    [...marks].flatMap(([owner, { picks }]) =>
      picks.map((pick): Row => ({
        key: `${pick.day} s ${pick.id}`,
        at: pick.day,
        owner,
        visibility: 'public',
        build: (person) => ({ kind: 'session', at: pick.day, person, pick }),
      })),
    ),
  )

/** Every item of whom the viewer follows that the rule lets through,
 * newest first. */
const visibleRows = (rule: Visibility, viewer: string) =>
  Effect.gen(function* () {
    const followed = yield* followedBy(viewer)
    const people = JSON.stringify(followed)
    const rows = [
      ...(yield* (yield* Sqlite).read((db) =>
        Effect.all([diaryRows(db, people), listRows(db, people)]),
      )).flat(),
      ...(yield* pickRows(rule, followed)),
    ]
    return rows
      .filter((row) =>
        rule.canSee({
          owner: row.owner,
          visibility: row.visibility,
          hidden: false,
        }),
      )
      .toSorted((a, b) => (a.key < b.key ? 1 : -1))
  })

/** Her name, for each unique Pessoa of the page. */
const peopleBySlug = (handles: readonly string[]) =>
  Effect.map(
    Effect.forEach([...new Set(handles)], (handle) =>
      Effect.map(readPersonBySlug(handle), (person): [string, FeedPerson] => [
        handle,
        { handle, name: person.name },
      ]),
    ),
    (entries) => new Map(entries),
  )

/** A page of the viewer's Feed: the items after `before`, newest first.
 * Items on the same day keep one order, so paging never repeats nor skips
 * one. */
export const feed = (
  input: FeedInput,
): Effect.Effect<
  FeedPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const limit = input.limit ?? FEED_PAGE_SIZE
    if (!Number.isInteger(limit) || limit < 1 || limit > FEED_PAGE_MAX)
      return yield* engineError(
        'invalid_usage',
        `o tamanho da página vai de 1 a ${FEED_PAGE_MAX}: ${limit}`,
      )
    const viewer = input.viewer
    if (viewer === null) return { items: [], next: null }
    const rule = yield* visibilityFor(viewer)
    const rows = yield* visibleRows(rule, viewer)
    const before = input.before
    const after =
      before === undefined ? rows : rows.filter((row) => row.key < before)
    const page = after.slice(0, limit)
    const people = yield* peopleBySlug(page.map((row) => row.owner))
    return {
      items: page.map((row) =>
        row.build(
          people.get(row.owner) ?? { handle: row.owner, name: row.owner },
        ),
      ),
      next: after.length > limit ? (page.at(-1)?.key ?? null) : null,
    }
  })

/** Rows of "Também viram" in a page when the request names no size. */
export const FEED_WATCHED_PAGE_SIZE = 10

/** Films a row shows. */
export const FEED_WATCHED_FILMS = 8

export interface FeedWatchedInput {
  readonly viewer: Viewer
  /** The `next` of the page before; the first page without it. */
  readonly after?: string
  /** Rows, from 1 to 100. */
  readonly limit?: number
}

/** One Pessoa she follows and what she watched without a day. */
export interface FeedWatchedRow {
  readonly person: FeedPerson
  /** Her newest recorded marks, up to `FEED_WATCHED_FILMS`. */
  readonly films: readonly WatchedMark[]
  /** How many films she has there in all. */
  readonly total: number
}

export interface FeedWatchedPage {
  readonly rows: readonly FeedWatchedRow[]
  /** The `after` of the next page; `null` on the last. */
  readonly next: string | null
}

/** "Também viram" (#1677): for each Pessoa the viewer follows, the films she
 * watched that the timeline has no day for (not in her public Diário nor a
 * Sessão pick), the Pessoa with the newest mark first. */
export const feedWatched = (
  input: FeedWatchedInput,
): Effect.Effect<
  FeedWatchedPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const limit = input.limit ?? FEED_WATCHED_PAGE_SIZE
    if (!Number.isInteger(limit) || limit < 1 || limit > FEED_PAGE_MAX)
      return yield* engineError(
        'invalid_usage',
        `o tamanho da página vai de 1 a ${FEED_PAGE_MAX}: ${limit}`,
      )
    const viewer = input.viewer
    if (viewer === null) return { rows: [], next: null }
    const rule = yield* visibilityFor(viewer)
    const marks = yield* marksOf(rule, yield* followedBy(viewer))
    const rows = [...marks]
      .flatMap(([owner, { marks: films }]) =>
        films.length === 0
          ? []
          : [{ key: `${films[0]!.recorded} ${owner}`, owner, films }],
      )
      .toSorted((a, b) => (a.key < b.key ? 1 : -1))
    const after = input.after
    const rest =
      after === undefined ? rows : rows.filter((row) => row.key < after)
    const page = rest.slice(0, limit)
    const people = yield* peopleBySlug(page.map((row) => row.owner))
    return {
      rows: page.map((row) => ({
        person: people.get(row.owner) ?? { handle: row.owner, name: row.owner },
        films: row.films.slice(0, FEED_WATCHED_FILMS),
        total: row.films.length,
      })),
      next: rest.length > limit ? (page.at(-1)?.key ?? null) : null,
    }
  })
