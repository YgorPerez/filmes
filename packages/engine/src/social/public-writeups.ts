import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import { type Environment, type EngineError, engineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { type FeedPerson, type FeedDiaryEntry, profileWatchedMarks, type WatchedMark } from './watched.ts'
import { visibilityFor, type Viewer, type Visibility, hiddenNotice, type HiddenNotice } from './diary.ts'
import { Run, type ResultCache } from '../runtime/Run.ts'
import { displayTitleSql } from '../catalog/title.ts'
import { countOf, watchedTarget } from './comments.ts'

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
const visiblePeople = (db: Connection, rule: Visibility, viewer: Viewer, film: string) =>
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
): Effect.Effect<FavoritedBy, EngineError | SqliteError, DataStore | Environment | Sqlite> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const all = yield* sqlite.read((db) => visiblePeople(db, rule, viewer, film))
    const named = (people: typeof all) =>
      Effect.map(
        Effect.forEach(people, (p) =>
          Effect.map(readPersonBySlug(p.handle), (person) => ({
            handle: p.handle,
            name: person.name,
          })),
        ),
        (list) => list.toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.handle.localeCompare(b.handle)),
      )
    const friends = yield* named(all.filter((p) => p.followed).slice(0, FAVORITED_BY_MAX))
    const others = yield* named(all.filter((p) => !p.followed).slice(0, FAVORITED_BY_MAX - friends.length))
    return {
      film,
      total: all.length,
      friends,
      everyone: [...friends, ...others],
    }
  })

// "Amigos que viram" (#600, map #459): on a film's page, what the Pessoas she follows left public in the Diário
// about the film. One entry per Pessoa, her latest in the Diário's order (the day she watched it, the ones she does
// not remember last, then the order she wrote them), so a Revisão replaces the first watch. The average of their
// Notas comes with 2 or more. It reads the derived tables (`follows`, `diary_entries`) and asks the visibility rule
// about each entry, like the Feed (#598): a private entry, a closed Perfil and a Bloqueio keep it out.

export interface FriendsWatchedInput {
  /** The film's Catalog id (tt...). */
  readonly film: string
  /** Quem olha; `null` follows no one. */
  readonly viewer: Viewer
}

export interface FriendEntry {
  readonly id: string
  readonly watched: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  /** The Resenha whole; the screen shows its start. */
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

const text = (value: unknown) => (typeof value === 'string' ? value : null)

/** The Diário's order, newest first: the watched day, then the number of
 * the id (the order she wrote them). */
const keyOf = (watched: string | null, id: string) => `${watched ?? ''} ${id.replace(/\d+$/, (n) => n.padStart(9, '0'))}`

const toRow = (row: Record<string, unknown>): Row => {
  const id = String(row['id'])
  const watched = text(row['watched'])
  const rating = row['rating']
  return {
    owner: String(row['person']),
    key: keyOf(watched, id),
    entry: {
      id,
      watched,
      rating: typeof rating === 'number' ? rating : null,
      rewatched: row['rewatched'] === 1,
      writeup: text(row['writeup']),
      spoiler: row['spoiler'] === 1,
    },
  }
}

/** The entries of the film by whom the viewer follows that the rule lets
 * through, the latest of each Pessoa, newest first. */
const latestVisible = (db: Connection, rule: Visibility, viewer: string, film: string) =>
  Effect.map(
    db.all(
      `SELECT d.id, d.person, d.watched, d.rating, d.rewatched, d.writeup,
              d.spoiler, d.visibility
         FROM diary_entries d
         JOIN follows f ON f.followed = d.person AND f.follower = ?
        WHERE d.film_id = ?`,
      viewer,
      film,
    ),
    (rows) => {
      const seen = rows.filter((row) =>
        rule.canSee({
          owner: String(row['person']),
          visibility: row['visibility'] === 'private' ? 'private' : 'public',
          hidden: false,
        }),
      )
      const latest = new Map<string, Row>()
      for (const row of seen.map(toRow)) {
        const kept = latest.get(row.owner)
        if (kept === undefined || kept.key < row.key) latest.set(row.owner, row)
      }
      return [...latest.values()].toSorted((a, b) => (a.key < b.key ? 1 : -1))
    },
  )

/** The average of the Notas, one decimal, with 2 or more. */
const averageOf = (rows: readonly Row[]): number | null => {
  const ratings = rows.flatMap((row) => (row.entry.rating === null ? [] : [row.entry.rating]))
  if (ratings.length < 2) return null
  const sum = ratings.reduce((a, b) => a + b, 0)
  return Math.round((sum / ratings.length) * 10) / 10
}

/** What the Pessoas the viewer follows left public about `film`. */
export const friendsWatched = (
  input: FriendsWatchedInput,
): Effect.Effect<FriendsWatched, EngineError | SqliteError, DataStore | Environment | Sqlite> =>
  Effect.gen(function* () {
    const { film, viewer } = input
    if (viewer === null) return { film, friends: [], average: null }
    const rule = yield* visibilityFor(viewer)
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) => latestVisible(db, rule, viewer, film))
    const friends = yield* Effect.forEach(rows, (row) =>
      Effect.map(readPersonBySlug(row.owner), (person) => ({
        person: { handle: row.owner, name: person.name },
        entry: row.entry,
      })),
    )
    return { film, friends, average: averageOf(rows) }
  })

// Resenhas (#1679, map #1676): the public entries of the Diário with a Resenha, from anyone whose Perfil the viewer
// sees, a page at a time. Only what was written in filmes: an imported Letterboxd review is a Declarado and never
// an entry, and an entry with no Resenha stays out. "Populares da semana" come first, by the Curtidas and
// Comentários públicos the entry got in the last 7 days (Hoje and the 6 days before it), the newest first on a tie;
// then every other entry, newest first. Each item goes through `visibilityFor`: a private entry, a closed Perfil, a
// Bloqueio either way and an Oculto (the entry's or her Perfil's) keep it out, and a Curtida or a comment counts
// only when the viewer sees whoever left it.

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

interface PublicWriteupsRow {
  readonly key: string
  readonly owner: string
  readonly build: (person: FeedPerson) => PublicWriteup
}

const publicWriteupsText = (value: unknown) => (typeof value === 'string' ? value : null)

/** The day `days` before `day`, both `YYYY-MM-DD`. */
const daysBefore = (day: string, days: number) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - days)
  return date.toISOString().slice(0, 10)
}

/** Each digit `d` as `9 - d`: a string that sorts the other way. */
const reversed = (digits: string) => digits.replace(/\d/g, (d) => String(9 - Number(d)))

/** The order of the tab, one string per entry that sorts ascending: the
 * popular ones first, by more reactions, then every entry newest by the
 * day it was written and the number of its id (the order it was written). */
const publicWriteupsKeyOf = (score: number, created: string, id: string) => {
  const number = id.replace(/^.*-(\d+)$/, '$1').padStart(9, '0')
  const newest = reversed(`${created.replaceAll('-', '')}${number}`)
  return score > 0 ? `0 ${reversed(String(score).padStart(9, '0'))} ${newest}` : `1 ${newest}`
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
    const hearts = (yield* db.all(`SELECT target, person, since FROM hearts WHERE target LIKE 'diary:%'`))
      .map((row) => ({
        target: String(row['target']),
        by: String(row['person']),
        on: String(row['since']),
      }))
      .filter((heart) => sees(heart.by))
    const comments = (yield* db.all(`SELECT id, target, author, written FROM public_comments WHERE target LIKE 'diary:%'`))
      .map((row) => ({
        target: String(row['target']),
        by: String(row['author']),
        on: String(row['written']),
        id: String(row['id']),
      }))
      .filter((said) => sees(said.by, `comment:${said.id}`))
    const byTarget = <A extends { readonly target: string }>(list: readonly A[]): ReadonlyMap<string, readonly A[]> =>
      Map.groupBy(list, (item) => item.target)
    return { hearts: byTarget(hearts), comments: byTarget(comments) }
  })

/** Every entry with a Resenha the viewer may read, in the tab's order. */
const visibleRows = (db: Connection, rule: Visibility, today: string) =>
  Effect.gen(function* () {
    const since = daysBefore(today, POPULAR_DAYS - 1)
    const reactions = yield* reactionsOf(db, rule)
    const recent = (list: readonly Reaction[]) => list.filter((it) => it.on >= since && it.on <= today).length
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
      .map((row): PublicWriteupsRow => {
        const id = String(row['id'])
        const target = `diary:${id}`
        const at = String(row['created'])
        const hearts = reactions.hearts.get(target) ?? []
        const comments = reactions.comments.get(target) ?? []
        const score = recent(hearts) + recent(comments)
        const rating = row['rating']
        return {
          key: publicWriteupsKeyOf(score, at, id),
          owner: String(row['person']),
          build: (person) => ({
            at,
            person,
            entry: {
              id,
              film: String(row['film']),
              title: String(row['title'] ?? row['film']),
              year: typeof row['year'] === 'number' ? row['year'] : null,
              watched: publicWriteupsText(row['watched']),
              rating: typeof rating === 'number' ? rating : null,
              rewatched: row['rewatched'] === 1,
              writeup: publicWriteupsText(row['writeup']),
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
): Effect.Effect<PublicWriteupsPage, EngineError | SqliteError, DataStore | Environment | Sqlite | Run> =>
  Effect.gen(function* () {
    const limit = input.limit ?? PUBLIC_REVIEWS_PAGE_SIZE
    if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_MAX)
      return yield* engineError('invalid_usage', `o tamanho da página vai de 1 a ${PAGE_MAX}: ${limit}`)
    if (input.viewer === null) return { items: [], next: null }
    const rule = yield* visibilityFor(input.viewer)
    const today = (yield* Run).today
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) => visibleRows(db, rule, today))
    const cursor = input.cursor
    const after = cursor === undefined ? rows : rows.filter((row) => row.key > cursor)
    const page = after.slice(0, limit)
    return {
      items: yield* Effect.forEach(page, (row) => Effect.map(personOf(row.owner), row.build)),
      next: after.length > limit ? (page.at(-1)?.key ?? null) : null,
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
): Effect.Effect<WatchedMarkPage, EngineError | SqliteError, DataStore | Environment | Sqlite | ResultCache | Run> =>
  Effect.gen(function* () {
    const rule = yield* visibilityFor(input.viewer)
    const films = yield* profileWatchedMarks(rule, input.handle)
    const found = films.find((film) => film.film === input.film)
    const target = watchedTarget(input.handle, input.film)
    if (
      found === undefined ||
      !rule.canSee({
        owner: input.handle,
        visibility: 'public',
        hidden: false,
        target,
      })
    )
      return yield* engineError('not_found', `'${input.handle}' não mostra '${input.film}' como visto`)
    const name = yield* readPersonBySlug(input.handle).pipe(
      Effect.map((person) => person.name),
      Effect.orElseSucceed(() => input.handle),
    )
    const counts = yield* (yield* Sqlite).read((db) => countOf(db, rule, target))
    return {
      ...found,
      handle: input.handle,
      name,
      ...counts,
      ...hiddenNotice(rule, target),
    }
  })
