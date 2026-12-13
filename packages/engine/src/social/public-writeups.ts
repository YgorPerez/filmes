// Resenhas (#1679, map #1676): the public entries of the Diário with a
// Resenha, from anyone whose Perfil the viewer sees, a page at a time. Only
// what was written in filmes: an imported Letterboxd review is a Declarado
// and never an entry, and an entry with no Resenha stays out. "Populares da
// semana" come first, by the Curtidas and Comentários públicos the entry got
// in the last 7 days (Hoje and the 6 days before it), the newest first on a
// tie; then every other entry, newest first. Each item goes through
// `visibilityFor`: a private entry, a closed Perfil, a Bloqueio either way
// and an Oculto (the entry's or her Perfil's) keep it out, and a Curtida or
// a comment counts only when the viewer sees whoever left it.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { displayTitleSql } from '../catalog/title.ts'
import type { FeedDiaryEntry, FeedPerson } from './feed.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'

/** Items in a page when the request names no size. */
export const PUBLIC_REVIEWS_PAGE_SIZE = 20

/** The most a page may ask for. */
const PAGE_MAX = 100

/** The days "da semana" counts back, Hoje included. */
export const POPULAR_DAYS = 7

export interface PublicWriteupsInput {
  /** Quem olha; nobody logged in gets no page. */
  readonly viewer: Viewer
  /** The `next` of the page before; the first page without it. */
  readonly cursor?: string
  /** From 1 to 100. */
  readonly limit?: number
}

/** An entry with a Resenha, as the Feed shows an entry of the Diário. */
export interface PublicWriteup {
  /** The day it was written. */
  readonly at: string
  readonly person: FeedPerson
  readonly entry: FeedDiaryEntry
  /** Among "Populares da semana". */
  readonly popular: boolean
  /** The Curtidas and comments the viewer sees, of all time. */
  readonly hearts: number
  readonly comments: number
  /** Whether the viewer hearted it. */
  readonly hearted: boolean
}

export interface PublicWriteupsPage {
  readonly items: readonly PublicWriteup[]
  /** The `cursor` of the next page; `null` on the last. */
  readonly next: string | null
}

/** A reaction on an entry: who left it and on which day. */
interface Reaction {
  readonly by: string
  readonly on: string
}

interface Row {
  readonly key: string
  readonly owner: string
  readonly build: (person: FeedPerson) => PublicWriteup
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** The day `days` before `day`, both `YYYY-MM-DD`. */
const daysBefore = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

/** Each digit `d` as `9 - d`: a string that sorts the other way. */
const reversed = (digits: string) =>
  digits.replace(/\d/g, (d) => String(9 - Number(d)))

/** The order of the tab, one string per entry that sorts ascending: the
 * popular ones first, by more reactions, then every entry newest by the
 * day it was written and the number of its id (the order it was written). */
const keyOf = (score: number, created: string, id: string) => {
  const number = id.replace(/^.*-(\d+)$/, '$1').padStart(9, '0')
  const newest = reversed(`${created.replaceAll('-', '')}${number}`)
  return score > 0
    ? `0 ${reversed(String(score).padStart(9, '0'))} ${newest}`
    : `1 ${newest}`
}

/** The Curtidas and comments on each entry, from whom the viewer sees. */
const reactionsOf = (db: Connection, rule: Visibility) =>
  Effect.gen(function* () {
    const sees = (by: string, target?: string) =>
      rule.canSee({
        owner: by,
        visibility: 'public',
        hidden: false,
        ...(target === undefined ? {} : { target }),
      })
    const hearts = (yield* db.all(
      `SELECT target, person, since FROM hearts WHERE target LIKE 'diary:%'`,
    ))
      .map((row) => ({
        target: String(row['target']),
        by: String(row['person']),
        on: String(row['since']),
      }))
      .filter((heart) => sees(heart.by))
    const comments = (yield* db.all(
      `SELECT id, target, author, written FROM public_comments WHERE target LIKE 'diary:%'`,
    ))
      .map((row) => ({
        target: String(row['target']),
        by: String(row['author']),
        on: String(row['written']),
        id: String(row['id']),
      }))
      .filter((said) => sees(said.by, `comment:${said.id}`))
    const byTarget = <A extends { readonly target: string }>(
      list: readonly A[],
    ): ReadonlyMap<string, readonly A[]> =>
      Map.groupBy(list, (item) => item.target)
    return { hearts: byTarget(hearts), comments: byTarget(comments) }
  })

/** Every entry with a Resenha the viewer may read, in the tab's order. */
const visibleRows = (db: Connection, rule: Visibility, today: string) =>
  Effect.gen(function* () {
    const since = daysBefore(today, POPULAR_DAYS - 1)
    const reactions = yield* reactionsOf(db, rule)
    const recent = (list: readonly Reaction[]) =>
      list.filter((it) => it.on >= since && it.on <= today).length
    const entries = yield* db.all(
      `SELECT d.id, d.person, d.film_id AS film, ${displayTitleSql('f')} AS title, f.ano AS year,
              d.watched, d.rating, d.rewatched, d.writeup, d.spoiler, d.created
         FROM diary_entries d LEFT JOIN filmes f ON f.id = d.film_id
        WHERE d.visibility = 'public' AND trim(coalesce(d.writeup, '')) <> ''`,
    )
    return entries
      .filter((row) => {
        const owner = String(row['person'])
        return (
          rule.isPublic(owner) &&
          rule.canSee({
            owner,
            visibility: 'public',
            hidden: false,
            target: `diary:${String(row['id'])}`,
          })
        )
      })
      .map((row): Row => {
        const id = String(row['id'])
        const target = `diary:${id}`
        const at = String(row['created'])
        const hearts = reactions.hearts.get(target) ?? []
        const comments = reactions.comments.get(target) ?? []
        const score = recent(hearts) + recent(comments)
        const rating = row['rating']
        return {
          key: keyOf(score, at, id),
          owner: String(row['person']),
          build: (person) => ({
            at,
            person,
            entry: {
              id,
              film: String(row['film']),
              title: String(row['title'] ?? row['film']),
              year: typeof row['year'] === 'number' ? row['year'] : null,
              watched: text(row['watched']),
              rating: typeof rating === 'number' ? rating : null,
              rewatched: row['rewatched'] === 1,
              writeup: text(row['writeup']),
              spoiler: row['spoiler'] === 1,
            },
            popular: score > 0,
            hearts: hearts.length,
            comments: comments.length,
            hearted: hearts.some((heart) => heart.by === rule.viewer),
          }),
        }
      })
      .toSorted((a, b) => (a.key < b.key ? -1 : 1))
  })

const personOf = (handle: string) =>
  Effect.map(readPersonBySlug(handle), (person) => ({
    handle,
    name: person.name,
  }))

/** A page of the Resenhas tab: the entries after `cursor`. While the
 * reactions stay the same, paging never repeats nor skips one. */
export const publicWriteups = (
  input: PublicWriteupsInput,
): Effect.Effect<
  PublicWriteupsPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.gen(function* () {
    const limit = input.limit ?? PUBLIC_REVIEWS_PAGE_SIZE
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX)
      return yield* engineError(
        'invalid_usage',
        `o tamanho da página vai de 1 a ${PAGE_MAX}: ${limit}`,
      )
    if (input.viewer === null) return { items: [], next: null }
    const rule = yield* visibilityFor(input.viewer)
    const today = (yield* Run).today
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) => visibleRows(db, rule, today))
    const cursor = input.cursor
    const after =
      cursor === undefined ? rows : rows.filter((row) => row.key > cursor)
    const page = after.slice(0, limit)
    return {
      items: yield* Effect.forEach(page, (row) =>
        Effect.map(personOf(row.owner), row.build),
      ),
      next: after.length > limit ? (page.at(-1)?.key ?? null) : null,
    }
  })
