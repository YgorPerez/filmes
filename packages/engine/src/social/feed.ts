import { Effect } from 'effect'
import { displayTitleSql } from '../catalog/title.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  hiddenNotice,
  visibilityFor,
  type HiddenNotice,
  type Viewer,
  type Visibility,
} from './visibility.ts'
import {
  historyWithFacts,
  type HistoryItem,
  type HistorySource,
  type HistorySourceKind,
} from './history.ts'
import { BLOCK_ID, blockTarget } from './target-names.ts'
import {
  blockIds,
  blockIdsOf,
  blockItems,
  timelineDay,
} from './watch-blocks.ts'

// The Feed (#598, map #459, ADR 0012; from the Histórico since #1746, map #1740): what the Pessoas she follows did on the
// public side, newest first, a page at a time. Two things enter its timeline:
//
// - the watches of their Histórico (`history`, #1741) the viewer sees, from
//   every source, on the day watched ("não lembro" on the day it entered).
//   What one Pessoa saw close together is one block (#2960,
//   `watch-blocks.ts`): "Ana viu 12 filmes". A watch alone in its block is
//   an item of its own; a Sessão's chosen film also says who watched with
//   her: the Presentes whose Perfil the viewer sees by name, the others
//   counted, and one who hid it ("só eu") neither shown nor named;
// - a Lista, on the day it was made or last changed (a Lista keeps no date
//   per film, so a change is one item, at `edited_on`).
//
// The Histórico already asks the visibility rule about each watch (a closed Perfil, a Bloqueio, an Oculto, a private Fato,
// her "Já viu" switch), and the Listas go through the same rule here.

/** Items in a page of the Feed when the request names no size. */
export const FEED_PAGE_SIZE = 20

/** The most a page may ask for. */
const FEED_PAGE_MAX = 100

/** Films a Lista item shows. */
const LIST_PREVIEW = 4

/** Films a block shows in the Feed: a row on a phone. */
const BLOCK_PREVIEW = 5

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
  /** The other Presentes, unnamed: a child, a guest, a closed Perfil, a Bloqueio. */
  readonly others: number
}

/** A watch in a block; `with` is `null` out of a Sessão. */
export type FeedBlockWatch = FeedWatch & { readonly with: FeedCompany | null }

/** Bloco do Feed [feed block]: what one Pessoa saw close together. */
export interface FeedBlock {
  /** What its page names; the same while the block grows. */
  readonly id: string
  /** What a Curtida or a comment names (`watches:...`). */
  readonly target: string
  /** How many watches the viewer sees in it. */
  readonly films: number
  /** The first and the last day she watched; `null` when no watch says. */
  readonly from: string | null
  readonly to: string | null
  /** The import every one of them came from; `null` when they did not come from one. */
  readonly source: HistorySourceKind | null
}

/** Item do Feed [feed item]. */
export type FeedItem =
  | {
      /** A watch alone in its block. Its place on the timeline (`at`): the day watched, or the day it entered. */
      readonly kind: 'watch'
      readonly at: string
      readonly person: FeedPerson
      readonly watch: FeedWatch
    }
  | ({
      /** What she saw close together: two watches or more. */
      readonly kind: 'block'
      /** The day of its newest watch. */
      readonly at: string
      readonly person: FeedPerson
      /** Its newest watches, up to `BLOCK_PREVIEW`; `watchBlock` gives the rest. */
      readonly watches: readonly FeedBlockWatch[]
    } & FeedBlock)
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

const feedFilmOf = (row: Record<string, unknown>): FeedFilm => ({
  film: String(row['film']),
  title: String(row['title'] ?? row['film']),
  year: typeof row['year'] === 'number' ? row['year'] : null,
})

/** The order of the Feed, one string per item, newest first: its day, then on the same day the watches and the Listas,
 * each by a stable id. */
const keyOf = (at: string, kind: 'w' | 'l', id: string) => `${at} ${kind} ${id}`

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
                preview: films.slice(0, LIST_PREVIEW).map(feedFilmOf),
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

const watchOf = (item: HistoryItem): FeedWatch => ({
  id: item.id,
  film: item.film,
  title: item.title,
  originalTitle: item.originalTitle,
  year: item.year,
  kind: item.kind,
  day: item.day,
  recorded: item.recorded,
  source: sourceOf(item.source),
  rating: item.rating,
  text: item.text,
  spoiler: item.spoiler,
  rewatch: item.rewatch,
  target: item.target,
})

/** The source as the Feed says it: never the Fonte's name nor the Sessão,
 * which name a Sessão and so its Presentes (`cartaz <id>`). */
const sourceOf = (source: HistorySource): HistorySource => ({
  kind: source.kind,
  name: '',
  session: null,
})

const DIARY_TARGET = 'diary:'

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

/** Whether a Presente hid her watch of the Sessão ("só eu"): she hid the Sessão, or marked "só eu" an app watch of hers of
 * the film that night, which folds the Sessão's into it (`history`). */
const hidSession = (person: string, at: SessionFact, film: string) =>
  Effect.map(
    Effect.flatMap(Sqlite, (sqlite) =>
      sqlite.read((db) =>
        db.get(
          `SELECT 1 AS hid FROM hidden_sessions WHERE person = ?1 AND session = ?2
           UNION ALL
           SELECT 1 FROM watch_notes w
             JOIN (SELECT fato_id, pessoa, filme_id, assistida FROM ja_visto
                   UNION ALL
                   SELECT fato_id, pessoa, filme_id, assistida FROM notas) x
               ON x.fato_id = w.fato_id
            WHERE w.visibility = 'private' AND x.pessoa = ?1
              AND x.filme_id = ?3 AND x.assistida = ?4
           LIMIT 1`,
          person,
          at.session,
          film,
          at.night,
        ),
      ),
    ),
    (row) => row !== undefined,
  )

/** Who watched the Sessão with `person`, as `rule` lets the viewer know. */
const companyOf = (
  rule: Visibility,
  person: string,
  at: SessionFact,
  film: string,
) =>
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
      if (fact !== null && (yield* hidSession(other, at, film))) continue
      if (other === rule.viewer) you = true
      else if (rule.canSeeProfile(other)) named.push(yield* personOf(other))
      else others += 1
    }
    return { named, you, others }
  })

/** A watch's place among those of its day: the day it entered, then, for
 * former Diário entries, the order she wrote them, else its Fato. */
const tieOf = (owner: string, item: HistoryItem) =>
  `${item.recorded} ${owner} ${
    item.target.startsWith(DIARY_TARGET)
      ? item.target.replace(/^.*-(\d+)$/, (_, n: string) => n.padStart(9, '0'))
      : item.id
  }`

/** Newest first, in the Feed's order. */
const watchKey = (owner: string, item: HistoryItem) =>
  keyOf(timelineDay(item), 'w', tieOf(owner, item))

const newestFirst = (owner: string, items: readonly HistoryItem[]) =>
  items.toSorted((a, b) => (watchKey(owner, a) < watchKey(owner, b) ? 1 : -1))

type Sessions = ReadonlyMap<string, SessionFact>

/** A watch with who watched with her, when it is a Sessão's. */
const withCompany =
  (rule: Visibility, owner: string, sessions: Sessions) =>
  (
    item: HistoryItem,
  ): Effect.Effect<FeedBlockWatch, EngineError | SqliteError, FeedDeps> => {
    const session = item.facts
      .map((fact) => sessions.get(fact))
      .find((found) => found !== undefined)
    const watch = watchOf(item)
    return session === undefined
      ? Effect.succeed({ ...watch, with: null })
      : Effect.map(companyOf(rule, owner, session, item.film), (company) => ({
          ...watch,
          with: company,
        }))
  }

/** What the block says of its watches as a whole. */
const blockOf = (
  owner: string,
  id: string,
  watches: readonly HistoryItem[],
): FeedBlock => {
  const days = watches.flatMap((item) => item.day ?? []).toSorted()
  const sources = new Set(watches.map((item) => item.source.kind))
  const [source] = sources
  return {
    id,
    target: blockTarget(owner, id),
    films: watches.length,
    from: days[0] ?? null,
    to: days.at(-1) ?? null,
    source:
      sources.size !== 1 ||
      source === undefined ||
      source === 'app' ||
      source === 'session'
        ? null
        : source,
  }
}

/** One block of hers as a row: a watch alone stays a watch; several are one item, unless an admin hid the block. */
const blockRow = (
  rule: Visibility,
  owner: string,
  id: string,
  items: readonly HistoryItem[],
  sessions: Sessions,
): Row[] => {
  const watches = newestFirst(owner, items)
  const first = watches[0]!
  const at = timelineDay(first)
  const key = watchKey(owner, first)
  const read = withCompany(rule, owner, sessions)
  if (watches.length === 1)
    return [
      {
        key,
        owner,
        build: (person) =>
          Effect.map(read(first), ({ with: company, ...watch }) =>
            company === null
              ? { kind: 'watch', at, person, watch }
              : { kind: 'session', at, person, watch, with: company },
          ),
      },
    ]
  const block = blockOf(owner, id, watches)
  const seen = { owner, visibility: 'public', hidden: false } as const
  if (!rule.canSee({ ...seen, target: block.target })) return []
  return [
    {
      key,
      owner,
      build: (person) =>
        Effect.map(
          Effect.forEach(watches.slice(0, BLOCK_PREVIEW), read),
          (shown) => ({ kind: 'block', at, person, ...block, watches: shown }),
        ),
    },
  ]
}

/** Her watches as rows of the Feed, one per block. */
const watchRows = (rule: Visibility, owner: string, sessions: Sessions) =>
  Effect.gen(function* () {
    const items = yield* historyWithFacts(owner, rule)
    if (items.length === 0) return { rows: [], people: [] }
    const { name, imports } = yield* readPersonBySlug(owner)
    return {
      rows: [...Map.groupBy(items, blockIdsOf(imports))].flatMap(
        ([id, watches]) => blockRow(rule, owner, id, watches, sessions),
      ),
      people: [{ handle: owner, name }],
    }
  })

/** Every item of whom the viewer follows that the rule lets through,
 * newest first, and the Pessoas read for them. */
const visibleRows = (rule: Visibility, viewer: string) =>
  Effect.gen(function* () {
    const followed = yield* followedBy(viewer)
    const people = JSON.stringify(followed)
    const sessions = yield* sessionFacts(people)
    const watches = yield* Effect.forEach(followed, (owner) =>
      watchRows(rule, owner, sessions),
    )
    const lists = yield* (yield* Sqlite).read((db) =>
      listRows(rule, db, people),
    )
    return {
      rows: [...watches.flatMap(({ rows }) => rows), ...lists].toSorted(
        (a, b) => (a.key < b.key ? 1 : -1),
      ),
      people: watches.flatMap(({ people }) => people),
    }
  })

/** Her name. */
const personOf = (
  handle: string,
): Effect.Effect<FeedPerson, EngineError, DataStore | Environment> =>
  Effect.map(readPersonBySlug(handle), (person) => ({
    handle,
    name: person.name,
  }))

/** Her name, for each unique Pessoa of the page: `known` already has
 * whoever saw something. */
const peopleBySlug = (
  handles: readonly string[],
  known: readonly FeedPerson[],
) =>
  Effect.gen(function* () {
    const people = new Map(known.map((person) => [person.handle, person]))
    for (const handle of handles)
      if (!people.has(handle)) people.set(handle, yield* personOf(handle))
    return people
  })

/** The size of a page, from 1 to 100. */
const pageLimit = (limit: number) =>
  Number.isInteger(limit) && limit >= 1 && limit <= FEED_PAGE_MAX
    ? Effect.succeed(limit)
    : Effect.fail(
        engineError(
          'invalid_usage',
          `o tamanho da página vai de 1 a ${FEED_PAGE_MAX}: ${limit}`,
        ),
      )

/** A page of the viewer's Feed: the items after `before`, newest first.
 * Items on the same day keep one order, so paging never repeats nor skips
 * one. */
export const feed = (
  input: FeedInput,
): Effect.Effect<FeedPage, EngineError | SqliteError, FeedDeps> =>
  Effect.gen(function* () {
    const limit = yield* pageLimit(input.limit ?? FEED_PAGE_SIZE)
    const viewer = input.viewer
    if (viewer === null) return { items: [], next: null }
    const rule = yield* visibilityFor(viewer)
    const { rows, people: known } = yield* visibleRows(rule, viewer)
    const before = input.before
    const after =
      before === undefined ? rows : rows.filter((row) => row.key < before)
    const page = after.slice(0, limit)
    const people = yield* peopleBySlug(
      page.map((row) => row.owner),
      known,
    )
    return {
      items: yield* Effect.forEach(page, (row) =>
        row.build(
          people.get(row.owner) ?? { handle: row.owner, name: row.owner },
        ),
      ),
      next: after.length > limit ? (page.at(-1)?.key ?? null) : null,
    }
  })

export interface WatchBlockInput {
  /** Her slug. */
  readonly person: string
  readonly viewer: Viewer
  /** The block's `id`, as the Feed gave it. */
  readonly id: string
  /** The `next` of the page before; the first page without it. */
  readonly before?: string
  /** From 1 to 100. */
  readonly limit?: number
}

/** A page of a block's watches. */
export interface WatchBlock extends FeedBlock {
  readonly watches: readonly FeedBlockWatch[]
  /** The `before` of the next page; `null` on the last. */
  readonly next: string | null
  /** `private` when no one else sees a film in it. */
  readonly visibility: 'public' | 'private'
  /** The Oculto notice, for her and the admins. */
  readonly hidden?: HiddenNotice
}

/** Films in a page of a block when the request names no size. */
const BLOCK_PAGE_SIZE = 60

/** Her watches of the block `id` that the rule lets through, newest first. */
const watchesOfBlock = (rule: Visibility, person: string, id: string) =>
  Effect.gen(function* () {
    const items = BLOCK_ID.test(id) ? yield* historyWithFacts(person, rule) : []
    if (items.length === 0) return []
    const idOf = yield* blockIds(person)
    return newestFirst(
      person,
      items.filter((item) => idOf(item) === id),
    )
  })

/** The block `id` of hers, as the viewer may see it; none there, or unseen, is `not_found`. */
export const watchBlock = (
  input: WatchBlockInput,
): Effect.Effect<WatchBlock, EngineError | SqliteError, FeedDeps> =>
  Effect.gen(function* () {
    const { person, id, before } = input
    const limit = yield* pageLimit(input.limit ?? BLOCK_PAGE_SIZE)
    const rule = yield* visibilityFor(input.viewer)
    const watches = yield* watchesOfBlock(rule, person, id)
    const target = blockTarget(person, id)
    const item =
      watches.length === 0 ? undefined : (yield* blockItems(person)).get(id)
    if (item === undefined || !rule.canSee({ ...item, target }))
      return yield* engineError(
        'not_found',
        `nenhum bloco do Histórico é '${id}'`,
      )
    const after =
      before === undefined
        ? watches
        : watches.filter((watch) => watchKey(person, watch) < before)
    const page = after.slice(0, limit)
    const last = page.at(-1)
    const sessions = yield* sessionFacts(JSON.stringify([person]))
    return {
      ...blockOf(person, id, watches),
      watches: yield* Effect.forEach(page, withCompany(rule, person, sessions)),
      next:
        after.length > limit && last !== undefined
          ? watchKey(person, last)
          : null,
      visibility: item.visibility,
      ...hiddenNotice(rule, target),
    }
  })
