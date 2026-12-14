// Resenhas (#1679, map #1676): the public watches given in the app with an
// "o que achou" (#1742; a former Diário entry's Resenha among them, #1744),
// from anyone whose Perfil the viewer sees and whose Histórico is on her
// Perfil, a page at a time. Only what was written in filmes: an imported
// Letterboxd review is a Declarado and never one, and a watch with nothing
// written stays out. "Populares da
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
import type { FeedPerson } from './feed.ts'
import { watchedTarget } from './target-names.ts'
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

/** A watch with what she wrote of it. */
export interface WriteupWatch {
  /** The Diário entry's id for a former entry (#1744), else the watch's
   * Fato: what its page names. */
  readonly id: string
  readonly film: string
  /** The Catálogo's title, or the id of a film that left it. */
  readonly title: string
  readonly year: number | null
  readonly kind: 'film' | 'show'
  /** The day she watched it; `null`: "não lembro". */
  readonly watched: string | null
  /** 1 to 10. */
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string
  /** What she wrote tells the story: the screen hides it until asked. */
  readonly spoiler: boolean
  /** What a Curtida or a comment names: `diary:<id>` or her `seen:` mark. */
  readonly target: string
}

/** A watch with what she wrote, as the tab shows it. */
export interface PublicWriteup {
  /** The day it entered. */
  readonly at: string
  readonly person: FeedPerson
  readonly entry: WriteupWatch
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

/** The order of the tab, one string per watch that sorts ascending: the
 * popular ones first, by more reactions, then every watch newest by the
 * day it was written, the day watched (none last) and the number of a
 * Diário entry's id (the order it was written); the id ends a tie. */
const keyOf = (
  score: number,
  created: string,
  watched: string | null,
  id: string,
) => {
  const number = /-(\d+)$/.exec(id)?.[1]?.padStart(9, '0') ?? '000000000'
  const day = (watched ?? '0000-00-00').replaceAll('-', '')
  const newest = `${reversed(`${created.replaceAll('-', '')}${day}${number}`)} ${id}`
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
      `SELECT target, person, since FROM hearts
        WHERE target LIKE 'diary:%' OR target LIKE 'seen:%'`,
    ))
      .map((row) => ({
        target: String(row['target']),
        by: String(row['person']),
        on: String(row['since']),
      }))
      .filter((heart) => sees(heart.by))
    const comments = (yield* db.all(
      `SELECT id, target, author, written FROM public_comments
        WHERE target LIKE 'diary:%' OR target LIKE 'seen:%'`,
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

/** Her app watches' Fatos with something written and not "só eu". */
const WRITTEN_SQL = `
  WITH fatos AS (
    SELECT fato_id, pessoa, filme_id, data, assistida, NULL AS nota
      FROM ja_visto
    UNION ALL
    SELECT fato_id, pessoa, filme_id, data, assistida, nota FROM notas
  )
  SELECT x.fato_id, w.entry, x.pessoa AS person, x.filme_id AS film,
         ${displayTitleSql('f')} AS title, f.ano AS year, f.kind,
         x.assistida AS watched, x.nota AS rating, w.rewatched, w.writeup,
         w.spoiler, x.data AS created
    FROM watch_notes w JOIN fatos x ON x.fato_id = w.fato_id
    LEFT JOIN filmes f ON f.id = x.filme_id
   WHERE w.visibility = 'public' AND trim(coalesce(w.writeup, '')) <> ''`

/** Every watch with a text the viewer may read, in the tab's order.
 * `shown` says whose Histórico is on her Perfil. */
const visibleRows = (
  db: Connection,
  rule: Visibility,
  today: string,
  shown: (owner: string) => boolean,
) =>
  Effect.gen(function* () {
    const since = daysBefore(today, POPULAR_DAYS - 1)
    const reactions = yield* reactionsOf(db, rule)
    const recent = (list: readonly Reaction[]) =>
      list.filter((it) => it.on >= since && it.on <= today).length
    const targetOf = (row: Record<string, unknown>) => {
      const entry = text(row['entry'])
      return entry === null
        ? watchedTarget(String(row['person']), String(row['film']))
        : `diary:${entry}`
    }
    return (yield* db.all(WRITTEN_SQL))
      .filter((row) => {
        const owner = String(row['person'])
        return (
          rule.isPublic(owner) &&
          shown(owner) &&
          rule.canSee({
            owner,
            visibility: 'public',
            hidden: false,
            target: targetOf(row),
          })
        )
      })
      .map((row): Row => {
        const id = text(row['entry']) ?? String(row['fato_id'])
        const target = targetOf(row)
        const at = String(row['created'])
        const hearts = reactions.hearts.get(target) ?? []
        const comments = reactions.comments.get(target) ?? []
        const score = recent(hearts) + recent(comments)
        const rating = row['rating']
        return {
          key: keyOf(score, at, text(row['watched']), id),
          owner: String(row['person']),
          build: (person) => ({
            at,
            person,
            entry: {
              id,
              film: String(row['film']),
              title: String(row['title'] ?? row['film']),
              year: typeof row['year'] === 'number' ? row['year'] : null,
              kind: row['kind'] === 'show' ? 'show' : 'film',
              watched: text(row['watched']),
              rating:
                typeof rating === 'number'
                  ? Math.round(rating * 20) / 10
                  : null,
              rewatched: row['rewatched'] === 1,
              writeup: String(row['writeup']),
              spoiler: row['spoiler'] === 1,
              target,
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
    const owners = yield* sqlite.read((db) =>
      db.all(
        `SELECT DISTINCT person FROM watch_notes
          WHERE visibility = 'public' AND trim(coalesce(writeup, '')) <> ''`,
      ),
    )
    const shown = new Set<string>()
    for (const row of owners) {
      const owner = String(row['person'])
      const person = yield* readPersonBySlug(owner).pipe(
        Effect.map((p) => p.profile.showHistory),
        Effect.orElseSucceed(() => false),
      )
      if (person) shown.add(owner)
    }
    const rows = yield* sqlite.read((db) =>
      visibleRows(db, rule, today, (owner) => shown.has(owner)),
    )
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
