import {
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from '../catalog/title-kind.ts'
import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  type Environment,
  type EngineError,
  engineError,
} from '../runtime/EngineError.ts'
import {
  Sqlite,
  type Connection,
  type SqliteError,
  otherReleases,
} from '../sqlite/Sqlite.ts'
import type { FeedPerson } from './feed.ts'
import { profileWatchedMarks, type WatchedMark } from './watched.ts'
import {
  claimedPeople,
  visibilityFor,
  type Viewer,
  type Visibility,
  hiddenNotice,
  type HiddenNotice,
} from './visibility.ts'
import { wholeHistory, type HistoryItem } from './history.ts'
import { Run, type ResultCache } from '../runtime/Run.ts'
import { type SecondTitle, secondOf, titlesSql } from '../catalog/title.ts'
import { watchedTarget } from './target-names.ts'
import { countOf } from './comments.ts'
import { addDays } from '../compat/days.ts'

// "Nos Favoritos de" (#1174, map #1173): on a film's page, the Pessoas who have the film among their Favoritos
// (#660), the ones the viewer follows (Amigos) and everyone. The Favoritos are public with the Perfil: each Pessoa
// goes through the visibility rule, so a Pessoa without her own Conta, a closed Perfil, a Bloqueio and an Oculto
// keep her out, as with the Diário. It reads the derived tables (`favorites`, `follows`). Not Evidência: nothing of
// the Recomendação reads it.

/** The most Pessoas each list names. */
export const FAVORITED_BY_MAX = 50

export interface FavoritedByInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
}

/** Nos Favoritos de [favorited by]. */
export interface FavoritedBy {
  readonly film: string
  /** How many Pessoas the viewer may see with the film among theirs. */
  readonly total: number
  /** The ones the viewer follows, by name; up to `FAVORITED_BY_MAX`. */
  readonly friends: readonly FeedPerson[]
  /** All of them, the ones she follows first, then by name; up to
   * `FAVORITED_BY_MAX`. */
  readonly everyone: readonly FeedPerson[]
}

/** The Pessoas with the film among their Favoritos whose Perfil the rule
 * lets through, the followed ones first, then by slug. */
const visiblePeople = (
  db: Connection,
  rule: Visibility,
  viewer: Viewer,
  film: string,
) =>
  Effect.map(
    db.all(
      `SELECT v.person,
              EXISTS (SELECT 1 FROM follows f
                       WHERE f.follower = ? AND f.followed = v.person)
                AS followed
         FROM favorites v
        WHERE v.film = ?
        ORDER BY followed DESC, v.person`,
      viewer,
      film,
    ),
    (rows) =>
      rows
        .map((row) => ({
          handle: String(row['person']),
          followed: row['followed'] === 1,
        }))
        .filter((person) => rule.canSeeProfile(person.handle)),
  )

/** Who has `film` among the Favoritos, as `viewer` may see. */
export const favoritedBy = (
  input: FavoritedByInput,
): Effect.Effect<
  FavoritedBy,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { viewer } = input
    const film = (yield* otherReleases).shown(input.film)
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const all = yield* sqlite.read((db) =>
      visiblePeople(db, rule, viewer, film),
    )
    const named = (people: typeof all) =>
      Effect.map(
        Effect.forEach(people, (p) =>
          Effect.map(readPersonBySlug(p.handle), (person) => ({
            handle: p.handle,
            name: person.name,
          })),
        ),
        (list) =>
          list.toSorted(
            (a, b) =>
              a.name.localeCompare(b.name, 'pt-BR') ||
              a.handle.localeCompare(b.handle),
          ),
      )
    const friends = yield* named(
      all.filter((p) => p.followed).slice(0, FAVORITED_BY_MAX),
    )
    const others = yield* named(
      all
        .filter((p) => !p.followed)
        .slice(0, FAVORITED_BY_MAX - friends.length),
    )
    return {
      film,
      total: all.length,
      friends,
      everyone: [...friends, ...others],
    }
  })

// "Amigos que viram" (#600, map #459; from the Histórico since #1744, map #1740): on a film's page, the latest watch of the
// film in the Histórico of each Pessoa she follows, as the viewer may see it (`history`, which asks the visibility rule: a
// "só eu" watch, a closed Perfil, a Bloqueio, a Histórico off the Perfil keep it out), so a Revisão replaces the first
// watch. Newest first, the ones without a day last. The average of their Notas comes with 2 or more.

export interface FriendsWatchedInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
}

export interface FriendEntry {
  /** A former Diário entry's id (#1744), else the watch's Fato: what its page names. */
  readonly id: string
  /** What a Curtida or a comment names. */
  readonly target: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  /** What she wrote, whole; the screen shows its start. */
  readonly writeup: string | null
  readonly spoiler: boolean
}

export interface FriendWatched {
  readonly person: FeedPerson
  readonly entry: FriendEntry
}

/** Amigos que viram [friends watched]. */
export interface FriendsWatched {
  readonly film: string
  /** Newest first. */
  readonly friends: readonly FriendWatched[]
  /** The average of their Notas, one decimal, with 2 or more; else null. */
  readonly average: number | null
}

interface Row {
  readonly owner: string
  readonly key: string
  readonly entry: FriendEntry
}

const DIARY = 'diary:'

const toRow = (owner: string, item: HistoryItem): Row => ({
  owner,
  key: `${item.day ?? ''} ${item.recorded} ${item.id}`,
  entry: {
    id: item.target.startsWith(DIARY)
      ? item.target.slice(DIARY.length)
      : item.id,
    target: item.target,
    watched: item.day,
    rating: item.rating,
    rewatched: item.rewatch,
    writeup: item.text,
    spoiler: item.spoiler,
  },
})

/** The average of the Notas, one decimal, with 2 or more. */
const averageOf = (rows: readonly Row[]): number | null => {
  const ratings = rows.flatMap((row) =>
    row.entry.rating === null ? [] : [row.entry.rating],
  )
  if (ratings.length < 2) return null
  const sum = ratings.reduce((a, b) => a + b, 0)
  return Math.round((sum / ratings.length) * 10) / 10
}

/** What the Pessoas the viewer follows left public about `film`. */
export const friendsWatched = (
  input: FriendsWatchedInput,
): Effect.Effect<
  FriendsWatched,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    if (viewer === null) return { film, friends: [], average: null }
    const shown = (yield* otherReleases).shown(film)
    const followed = yield* (yield* Sqlite).read((db) =>
      db.all('SELECT followed FROM follows WHERE follower = ?', viewer),
    )
    const rows: Row[] = []
    for (const row of followed) {
      const owner = String(row['followed'])
      const latest = (yield* wholeHistory(owner, viewer)).find(
        (item) => item.film === shown,
      )
      if (latest !== undefined) rows.push(toRow(owner, latest))
    }
    rows.sort((a, b) => (a.key < b.key ? 1 : -1))
    const friends = yield* Effect.forEach(rows, (row) =>
      Effect.map(readPersonBySlug(row.owner), (person) => ({
        person: { handle: row.owner, name: person.name },
        entry: row.entry,
      })),
    )
    return { film, friends, average: averageOf(rows) }
  })

// Resenhas (#1679, map #1676): the public watches given in the app with an "o que achou" (#1742; a former Diário entry's
// Resenha among them, #1744), from anyone whose Perfil the viewer sees and whose Histórico is on her Perfil, a page at a
// time. Only what was written in filmes: an imported Letterboxd review is a Declarado and never one, and a watch with
// nothing written stays out. "Populares da semana" come first, by the Curtidas and Comentários públicos the entry got in the
// last 7 days (Hoje and the 6 days before it), the newest first on a tie; then every other entry, newest first. Each item
// goes through `visibilityFor`: a private entry, a closed Perfil, a Bloqueio either way and an Oculto (the entry's or her
// Perfil's) keep it out, and a Curtida or a comment counts only when the viewer sees whoever left it.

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
export interface WriteupWatch extends TitleKindMark, SecondTitle {
  /** The Diário entry's id for a former entry (#1744), else the watch's Fato: what its page names. */
  readonly id: string
  readonly film: string
  /** The Catálogo's title, or the id of a film that left it. */
  readonly title: string
  readonly year: number | null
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

interface PublicWriteupsRow {
  readonly key: string
  readonly owner: string
  readonly build: (person: FeedPerson) => PublicWriteup
}

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** Each digit `d` as `9 - d`: a string that sorts the other way. */
const reversed = (digits: string) =>
  digits.replace(/\d/g, (d) => String(9 - Number(d)))

/** The order of the tab, one string per watch that sorts ascending: the popular ones first, by more reactions, then every
 * watch newest by the day it was written, the day watched (none last) and the number of a Diário entry's id (the order it
 * was written); the id ends a tie. */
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
         ${titlesSql('f', 'title')}, f.ano AS year, ${titleKindSql('f')},
         x.assistida AS watched, x.nota AS rating, w.rewatched, w.writeup,
         w.spoiler, x.data AS created
    FROM watch_notes w JOIN fatos x ON x.fato_id = w.fato_id
    LEFT JOIN filmes f ON f.id = x.filme_id
   WHERE w.visibility = 'public' AND trim(coalesce(w.writeup, '')) <> ''`

/** What a Curtida names: the Diário entry it was, or her watched mark. */
const writtenTarget = (row: Record<string, unknown>) => {
  const entry = text(row['entry'])
  return entry === null
    ? watchedTarget(String(row['person']), String(row['film']))
    : `diary:${entry}`
}

/** Every watch with a text the viewer may read, in the tab's order, of one title when `film` names it. `shown` says whose
 * Histórico is on her Perfil. */
const visibleRows = (
  db: Connection,
  rule: Visibility,
  today: string,
  shown: (owner: string) => boolean,
  film?: string,
) =>
  Effect.gen(function* () {
    const written = yield* film === undefined
      ? db.all(WRITTEN_SQL)
      : db.all(`${WRITTEN_SQL} AND x.filme_id = ?`, film)
    // Most titles have none: their page reads no reaction.
    if (written.length === 0) return []
    const since = addDays(today, 1 - POPULAR_DAYS)
    const reactions = yield* reactionsOf(db, rule)
    const recent = (list: readonly Reaction[]) =>
      list.filter((it) => it.on >= since && it.on <= today).length
    return written
      .filter((row) => {
        const owner = String(row['person'])
        return (
          rule.isPublic(owner) &&
          shown(owner) &&
          rule.canSee({
            owner,
            visibility: 'public',
            hidden: false,
            target: writtenTarget(row),
          })
        )
      })
      .map((row): PublicWriteupsRow => {
        const id = text(row['entry']) ?? String(row['fato_id'])
        const target = writtenTarget(row)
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
              ...secondOf(row, 'title'),
              year: typeof row['year'] === 'number' ? row['year'] : null,
              ...titleKindOf(row),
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

/** The page's size, or `invalid_usage`. */
const pageLimit = (limit = PUBLIC_REVIEWS_PAGE_SIZE) =>
  !Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX
    ? engineError(
        'invalid_usage',
        `o tamanho da página vai de 1 a ${PAGE_MAX}: ${limit}`,
      )
    : Effect.succeed(limit)

/** Whose Histórico is on her Perfil, among who wrote a public Resenha (of `film`, when named). */
const historyOwners = (film?: string) =>
  Effect.gen(function* () {
    const owners = yield* (yield* Sqlite).read((db) =>
      film === undefined
        ? db.all(
            `SELECT DISTINCT person FROM watch_notes
              WHERE visibility = 'public' AND trim(coalesce(writeup, '')) <> ''`,
          )
        : db.all(
            `SELECT DISTINCT person FROM (${WRITTEN_SQL} AND x.filme_id = ?)`,
            film,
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
    return shown
  })

/** The rows after `cursor`, up to `limit`, with who wrote each. */
const pageOf = (
  rows: readonly PublicWriteupsRow[],
  cursor: string | undefined,
  limit: number,
) =>
  Effect.gen(function* () {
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
    const limit = yield* pageLimit(input.limit)
    if (input.viewer === null) return { items: [], next: null }
    const rule = yield* visibilityFor(input.viewer)
    const today = (yield* Run).today
    const shown = yield* historyOwners()
    const rows = yield* (yield* Sqlite).read((db) =>
      visibleRows(db, rule, today, (owner) => shown.has(owner)),
    )
    return yield* pageOf(rows, input.cursor, limit)
  })

// The Finder's Resenhas of one title (#3832, spec #3810), on the page of a film and of a series: the tab's own, of that
// title alone, in the tab's order and behind the same barriers. Unlike the tab, a visitor reads them: each one is already
// open to her on its own page.

export interface TitleWriteupsInput {
  /** The film's or series' Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` is a visitor. */
  readonly viewer: Viewer
  /** The `next` of the page before; the first page without it. */
  readonly cursor?: string
  /** From 1 to 100. */
  readonly limit?: number
}

/** One of the title's Resenhas; an Oculto one, which only its author and the admins see, with the notice. */
export interface TitleWriteup extends PublicWriteup {
  readonly hidden?: HiddenNotice
}

export interface TitleWriteups {
  readonly film: string
  /** How many the viewer may read, all pages. */
  readonly total: number
  readonly items: readonly TitleWriteup[]
  /** The `cursor` of the next page; `null` on the last. */
  readonly next: string | null
  /** Whether the viewer has a Conta of her own, to give a Curtida or comment. */
  readonly canReact: boolean
}

/** The public Resenhas of `film`, as `viewer` may see them. */
export const titleWriteups = (
  input: TitleWriteupsInput,
): Effect.Effect<
  TitleWriteups,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | Run
> =>
  Effect.gen(function* () {
    const limit = yield* pageLimit(input.limit)
    const { viewer } = input
    const film = (yield* otherReleases).shown(input.film)
    const shown = yield* historyOwners(film)
    if (shown.size === 0)
      return { film, total: 0, items: [], next: null, canReact: false }
    const rule = yield* visibilityFor(viewer)
    const today = (yield* Run).today
    const rows = yield* (yield* Sqlite).read((db) =>
      visibleRows(db, rule, today, (owner) => shown.has(owner), film),
    )
    const page = yield* pageOf(rows, input.cursor, limit)
    return {
      film,
      total: rows.length,
      items: page.items.map((item) => ({
        ...item,
        ...hiddenNotice(rule, item.entry.target),
      })),
      next: page.next,
      canReact: viewer !== null && (yield* claimedPeople).includes(viewer),
    }
  })

// The page of a watched mark (#1678, map #1676), `/u/<slug>/viu/<tconst>`: her film from the Perfil's "Já viu",
// with her Nota and the Sessão nights, the Curtidas and comments on it (`seen:<slug>.<tconst>`, `targets.ts`) and
// whether the viewer hearted it.

export interface WatchedMarkInput {
  readonly handle: string
  readonly film: string
  readonly viewer: Viewer
}

/** A watched mark as its page shows it. */
export interface WatchedMarkPage extends WatchedMark {
  /** Her slug and name. */
  readonly handle: string
  readonly name: string
  /** `seen:<slug>.<film>`, what a Curtida, a comment or a Denúncia names. */
  readonly target: string
  readonly hearts: number
  readonly comments: number
  /** Whether the viewer hearted it. */
  readonly hearted: boolean
  /** Only when an admin hid it (#603): the notice she and the admins see. */
  readonly hidden?: HiddenNotice
}

/** One film of her "Já viu", for its own page: her Nota, the nights and
 * the reactions the viewer may see. A Perfil or a film the viewer does not
 * see there (the switch off, a film only in her Diário, an Oculto mark of
 * someone else's) is `not_found`, like the Perfil. */
export const watchedMark = (
  input: WatchedMarkInput,
): Effect.Effect<
  WatchedMarkPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer)
    const films = yield* profileWatchedMarks(rule, input.handle)
    // A link from before the pair names the other id (#3377).
    const shown = (yield* otherReleases).shown(input.film)
    const found = films.find((film) => film.film === shown)
    const target = watchedTarget(input.handle, shown)
    if (
      found === undefined ||
      !rule.canSee({
        owner: input.handle,
        visibility: 'public',
        hidden: false,
        target,
      })
    )
      return yield* engineError(
        'not_found',
        `'${input.handle}' não mostra '${input.film}' como visto`,
      )
    const name = yield* readPersonBySlug(input.handle).pipe(
      Effect.map((person) => person.name),
      Effect.orElseSucceed(() => input.handle),
    )
    const counts = yield* (yield* Sqlite).read((db) =>
      countOf(db, rule, target),
    )
    return {
      ...found,
      handle: input.handle,
      name,
      ...counts,
      ...hiddenNotice(rule, target),
    }
  })
