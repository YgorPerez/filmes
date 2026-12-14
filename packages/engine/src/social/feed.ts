// The Feed (#598, map #459, ADR 0012; from the Histórico since #1746, map
// #1740): what the Pessoas she follows did on the public side, newest first,
// a page at a time. Two things enter its timeline:
//
// - every watch of their Histórico (`history`, #1741) the viewer sees, on
//   the day watched ("não lembro" on the day it entered): a Diário entry, a
//   Já vi or a Nota given in the app, one item each; the watches of one
//   import (Letterboxd, Trakt, a CSV...) on one day, one item per Pessoa,
//   source and day ("Ana viu 3 filmes em 12 mar 2023"); a Sessão's chosen
//   film, for each Presente she follows, with who watched with her: the
//   Presentes whose Perfil the viewer sees by name, the others counted, and
//   one who hid it ("só eu") neither shown nor named;
// - a Lista, on the day it was made or last changed (a Lista keeps no date
//   per film, so a change is one item, at `edited_on`).
//
// The Histórico already asks the visibility rule about each watch (a closed
// Perfil, a Bloqueio, an Oculto, a private Fato, her "Já viu" switch), and
// the Listas go through the same rule here.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'
import { displayTitleSql } from '../catalog/title.ts'
import { history, type HistoryItem, type HistorySource } from './history.ts'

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

/** A watch of her Histórico, as the Feed shows it. */
export type FeedWatch = Pick<
  HistoryItem,
  | 'id'
  | 'film'
  | 'title'
  | 'originalTitle'
  | 'year'
  | 'kind'
  | 'day'
  | 'recorded'
  | 'source'
  | 'rating'
  | 'text'
  | 'spoiler'
  | 'rewatch'
  | 'target'
>

/** Who watched a Sessão's film with her, as the viewer may know it. */
export interface FeedCompany {
  /** The Presentes whose Perfil the viewer sees, in the Sessão's order. */
  readonly named: readonly FeedPerson[]
  /** The viewer was there. */
  readonly you: boolean
  /** The other Presentes, unnamed: a child, a guest, a closed Perfil, a
   * Bloqueio. */
  readonly others: number
}

/** Item do Feed [feed item]. */
export type FeedItem =
  | {
      /** A Diário entry of hers, on the day she watched it. */
      readonly kind: 'diary'
      /** Its place on the timeline: the day watched, or the day it
       * entered. */
      readonly at: string
      readonly person: FeedPerson
      readonly entry: FeedDiaryEntry
    }
  | {
      /** One watch from the app (a Já vi, a Nota), or the only one of an
       * import on its day. */
      readonly kind: 'watch'
      readonly at: string
      readonly person: FeedPerson
      readonly watch: FeedWatch
    }
  | {
      /** The watches of one import on one day: "viu 3 filmes em ...". */
      readonly kind: 'imports'
      readonly at: string
      readonly person: FeedPerson
      readonly source: HistorySource
      /** The day watched; `null` for the ones without ("não lembro"),
       * gathered by the day they entered. */
      readonly day: string | null
      /** Two or more, newest first. */
      readonly watches: readonly FeedWatch[]
    }
  | {
      readonly kind: 'list'
      readonly at: string
      readonly person: FeedPerson
      readonly list: FeedList
    }
  | {
      /** A Sessão's chosen film, for her, on the Sessão's day. */
      readonly kind: 'session'
      readonly at: string
      readonly person: FeedPerson
      readonly watch: FeedWatch
      readonly with: FeedCompany
    }

export interface FeedPage {
  readonly items: readonly FeedItem[]
  /** The `before` of the next page; `null` on the last. */
  readonly next: string | null
}

/** An item before the names. */
interface Row {
  readonly key: string
  readonly owner: string
  readonly build: (
    person: FeedPerson,
  ) => Effect.Effect<FeedItem, EngineError | SqliteError, FeedDeps>
}

type FeedDeps = DataStore | Environment | Sqlite

const text = (value: unknown) => (typeof value === 'string' ? value : null)

const filmOf = (row: Record<string, unknown>): FeedFilm => ({
  film: String(row['film']),
  title: String(row['title'] ?? row['film']),
  year: typeof row['year'] === 'number' ? row['year'] : null,
})

/** The order of the Feed, one string per item, newest first: its day, then
 * on the same day the watches, the Listas and the import days, each by a
 * stable id. */
const keyOf = (at: string, kind: 'w' | 'l' | 'i', id: string) =>
  `${at} ${kind} ${id}`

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

const listRows = (rule: Visibility, db: Connection, people: string) =>
  Effect.gen(function* () {
    const items = yield* listItems(db, people)
    const lists = yield* db.all(
      `SELECT id, owner, title, description, ranked, visibility, created_on, edited_on
         FROM film_lists WHERE owner IN (SELECT value FROM json_each(?))`,
      people,
    )
    return lists
      .filter((row) =>
        rule.canSee({
          owner: String(row['owner']),
          visibility: row['visibility'] === 'private' ? 'private' : 'public',
          hidden: false,
        }),
      )
      .map((row): Row => {
        const id = String(row['id'])
        const at = String(row['edited_on'])
        const films = items.get(id) ?? []
        return {
          key: keyOf(at, 'l', id),
          owner: String(row['owner']),
          build: (person) =>
            Effect.succeed({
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

const HISTORY_PAGE = 100

/** Every watch of her Histórico the viewer sees; none of a Perfil the
 * viewer does not see. */
const wholeHistory = (person: string, viewer: string, before?: string) =>
  Effect.gen(function* () {
    const items: HistoryItem[] = []
    let next = before
    for (;;) {
      const page = yield* history({
        person,
        viewer,
        limit: HISTORY_PAGE,
        ...(next !== undefined && { before: next }),
      })
      items.push(...page.items)
      if (page.next === null) return items
      next = page.next
    }
  }).pipe(
    Effect.catchIf(
      (error) => error._tag === 'EngineError' && error.code === 'not_found',
      () => Effect.succeed([] as HistoryItem[]),
    ),
  )

const watchOf = (item: HistoryItem): FeedWatch => ({
  id: item.id,
  film: item.film,
  title: item.title,
  originalTitle: item.originalTitle,
  year: item.year,
  kind: item.kind,
  day: item.day,
  recorded: item.recorded,
  // A Sessão's id names its Presentes: the Feed never says it.
  source: { ...item.source, session: null },
  rating: item.rating,
  text: item.text,
  spoiler: item.spoiler,
  rewatch: item.rewatch,
  target: item.target,
})

/** Where a watch sits on the timeline. */
const atOf = (item: HistoryItem) => item.day ?? item.recorded

/** A source of hers that is an import, whose days gather. */
const imported = (item: HistoryItem) =>
  item.source.kind !== 'app' &&
  item.source.kind !== 'diary' &&
  item.source.kind !== 'session'

const DIARY_TARGET = 'diary:'

const diaryEntryOf = (item: HistoryItem): FeedDiaryEntry => ({
  id: item.target.slice(DIARY_TARGET.length),
  film: item.film,
  title: item.title,
  year: item.year,
  watched: item.day,
  rating: item.rating,
  rewatched: item.rewatch,
  writeup: item.text,
  spoiler: item.spoiler,
})

/** The Sessão of a Sessão Fato, and its night. */
interface SessionFact {
  readonly session: string
  readonly night: string
}

const sessionFacts = (people: string) =>
  Effect.gen(function* () {
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT j.fato_id, j.sessao, s.data AS night
           FROM ja_visto j JOIN sessoes s ON s.id = j.sessao
          WHERE j.pessoa IN (SELECT value FROM json_each(?))`,
        people,
      ),
    )
    return new Map(
      rows.map((row): [string, SessionFact] => [
        String(row['fato_id']),
        { session: String(row['sessao']), night: String(row['night']) },
      ]),
    )
  })

/** Whether a Presente hid her watch of the Sessão ("só eu"), as her own
 * Histórico says: the watch that holds her Fato of it is private. */
const hidSession = (person: string, fact: string, night: string) =>
  Effect.map(
    history({
      person,
      viewer: person,
      limit: HISTORY_PAGE,
      before: `${night}￿`,
    }),
    (page) =>
      page.items.find((item) => item.facts.includes(fact))?.visibility ===
      'private',
  )

/** Who watched the Sessão with `person`, as `rule` lets the viewer know. */
const companyOf = (rule: Visibility, person: string, at: SessionFact) =>
  Effect.gen(function* () {
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT p.pessoa, j.fato_id
           FROM sessao_presentes p
           LEFT JOIN ja_visto j ON j.sessao = p.sessao AND j.pessoa = p.pessoa
          WHERE p.sessao = ? AND p.pessoa <> ?
          ORDER BY p.rowid`,
        at.session,
        person,
      ),
    )
    const named: FeedPerson[] = []
    let you = false
    let others = 0
    for (const row of rows) {
      const other = String(row['pessoa'])
      const fact = text(row['fato_id'])
      if (fact !== null && (yield* hidSession(other, fact, at.night))) continue
      if (other === rule.viewer) you = true
      else if (rule.canSeeProfile(other)) named.push(yield* personOf(other))
      else others += 1
    }
    return { named, you, others }
  })

/** A watch's place among those of its day: the day it entered, then, for
 * Diário entries, the order she wrote them, else its Fato. */
const tieOf = (owner: string, item: HistoryItem) =>
  `${item.recorded} ${owner} ${
    item.target.startsWith(DIARY_TARGET)
      ? item.target.replace(/^.*-(\d+)$/, (_, n: string) => n.padStart(9, '0'))
      : item.id
  }`

/** Her watches as rows of the Feed: one per watch, the imported ones
 * gathered by source and day, the Sessão ones with who watched. */
const watchRows = (
  rule: Visibility,
  owner: string,
  items: readonly HistoryItem[],
  sessions: ReadonlyMap<string, SessionFact>,
): Row[] => {
  const rows: Row[] = []
  const days = new Map<string, HistoryItem[]>()
  for (const item of items) {
    const at = atOf(item)
    const key = keyOf(at, 'w', tieOf(owner, item))
    const session = item.facts
      .map((fact) => sessions.get(fact))
      .find((found) => found !== undefined)
    if (session !== undefined)
      rows.push({
        key,
        owner,
        build: (person) =>
          Effect.map(companyOf(rule, owner, session), (company) => ({
            kind: 'session' as const,
            at,
            person,
            watch: watchOf(item),
            with: company,
          })),
      })
    else if (item.target.startsWith(DIARY_TARGET))
      rows.push({
        key,
        owner,
        build: (person) =>
          Effect.succeed({
            kind: 'diary',
            at,
            person,
            entry: diaryEntryOf(item),
          }),
      })
    else if (imported(item)) {
      const day = `${item.source.kind} ${item.source.name}\n${item.day ?? '-'} ${at}`
      days.set(day, [...(days.get(day) ?? []), item])
    } else
      rows.push({
        key,
        owner,
        build: (person) =>
          Effect.succeed({ kind: 'watch', at, person, watch: watchOf(item) }),
      })
  }
  for (const [group, watches] of days) {
    const first = watches[0]!
    const at = atOf(first)
    rows.push({
      key:
        watches.length === 1
          ? keyOf(at, 'w', tieOf(owner, first))
          : keyOf(at, 'i', `${owner} ${group.replace('\n', ' ')}`),
      owner,
      build: (person) =>
        Effect.succeed(
          watches.length === 1
            ? { kind: 'watch', at, person, watch: watchOf(first) }
            : {
                kind: 'imports',
                at,
                person,
                source: { ...first.source, session: null },
                day: first.day,
                watches: watches.map(watchOf),
              },
        ),
    })
  }
  return rows
}

/** Every item of whom the viewer follows that the rule lets through,
 * newest first. */
const visibleRows = (rule: Visibility, viewer: string) =>
  Effect.gen(function* () {
    const followed = yield* followedBy(viewer)
    const people = JSON.stringify(followed)
    const sessions = yield* sessionFacts(people)
    const watches = yield* Effect.forEach(followed, (owner) =>
      Effect.map(wholeHistory(owner, viewer), (items) =>
        watchRows(rule, owner, items, sessions),
      ),
    )
    const lists = yield* (yield* Sqlite).read((db) =>
      listRows(rule, db, people),
    )
    return [...watches.flat(), ...lists].toSorted((a, b) =>
      a.key < b.key ? 1 : -1,
    )
  })

/** Her name, for each Pessoa of the page. */
const personOf = (handle: string) =>
  Effect.map(readPersonBySlug(handle), (person) => ({
    handle,
    name: person.name,
  }))

/** A page of the viewer's Feed: the items after `before`, newest first.
 * Items on the same day keep one order, so paging never repeats nor skips
 * one. */
export const feed = (
  input: FeedInput,
): Effect.Effect<FeedPage, EngineError | SqliteError, FeedDeps> =>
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
    return {
      items: yield* Effect.forEach(page, (row) =>
        Effect.flatMap(personOf(row.owner), row.build),
      ),
      next: after.length > limit ? (page.at(-1)?.key ?? null) : null,
    }
  })
