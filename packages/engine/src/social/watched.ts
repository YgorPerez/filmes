import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { displayTitleSql } from '../catalog/title.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  type Environment,
  engineError,
  type EngineError,
} from '../runtime/EngineError.ts'
import { sharedRead, type ResultCache, type Run } from '../runtime/Run.ts'
import { readSession, storedTonight } from '../sessions/file.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'
import {
  historyWithFacts,
  type HistoryItem,
  type HistorySource,
} from './history.ts'
import { importDayId } from './history-day.ts'
import { importDayTarget } from './target-names.ts'

// Everything she watched, on the public side (#1677, map #1676): every Já visto of a Pessoa with a public Perfil and the
// switch on (`profile.showHistory`), from any source (imports, the Cartaz, Dar notas, the film page, a Sessão), with her
// Nota of 1 to 10 when she has one. Two kinds of mark come out of it:
//
// - a Sessão pick: the film a told Sessão chose, or the Hoje é este a Dono
//   confirmed in an open one, on the Sessão's day, for each Presente. It
//   names her and the film only, never the other Presentes nor the Sessão;
//   the Feed shows it on its timeline.
// - an undated mark: every other film she watched, newest recorded first. A
//   film with a Sessão pick is told there and left out here.
//
// A Nota of the Perguntas par a par is no mark, and a "só eu" watch (#1742; a private Diário entry since #1744) is neither a
// mark nor a Nota; the Nota shown is the one of her Escala (Tipo nota, the latest). The switch off, a closed Perfil, a
// Bloqueio, an Oculto Perfil and a Pessoa without her own Conta show nothing, through `visibilityFor`.

/** A film she watched, as the public side shows it. */
export interface WatchedMark {
  readonly film: string
  /** The Catálogo's title, or the id of a film that left it. */
  readonly title: string
  readonly year: number | null
  readonly kind: 'film' | 'show'
  /** Her Nota now, from 1 to 10; `null` without one. */
  readonly rating: number | null
  /** The day her latest mark of it was recorded; `null` for a film she
   * only has as a Sessão pick. */
  readonly recorded: string | null
  /** The days of her Sessão picks of it, newest first. */
  readonly nights: readonly string[]
}

/** Escolha da Sessão [session pick]: the film of a Sessão, for one of its
 * Presentes. */
export interface SessionPick {
  /** Stable, names no one: the order key of the Feed uses it. */
  readonly id: string
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly kind: 'film' | 'show'
  /** The Sessão's day. */
  readonly day: string
  /** Her Nota that night, from 1 to 10; `null` without one. */
  readonly rating: number | null
}

/** Her public marks, as `marksOf` reads them. */
interface PublicMarks {
  /** Newest first. */
  readonly picks: readonly SessionPick[]
  /** The undated marks, newest recorded first. */
  readonly marks: readonly WatchedMark[]
}

interface FilmRow {
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly kind: 'film' | 'show'
}

const filmOf = (row: Record<string, unknown>): FilmRow => ({
  film: String(row['film']),
  title: String(row['title'] ?? row['film']),
  year: typeof row['year'] === 'number' ? row['year'] : null,
  kind: row['kind'] === 'show' ? 'show' : 'film',
})

/** A stored Nota (0,5 to 5) on the scale of 1 to 10. */
const tenOf = (value: unknown) =>
  typeof value === 'number' ? Math.round(value * 20) / 10 : null

/** The Fatos no mark comes from: "só eu" watches (`private_facts`: an app watch's, #1742, a hidden Sessão's, map #1740) and
 * Notas of the Perguntas par a par. */
const HIDDEN_FACTS = `(SELECT fato_id FROM private_facts
                      UNION SELECT fato_id FROM notas WHERE par_a_par = 1)`

/** Her Nota of the film on her Escala, without the hidden Fatos. */
const RATING = `(SELECT n.nota FROM notas n
                  WHERE n.pessoa = v.pessoa AND n.filme_id = v.filme_id
                    AND n.tipo = 'nota' AND n.par_a_par = 0
                    AND n.fato_id NOT IN ${HIDDEN_FACTS}
                  ORDER BY n.data DESC, n.fato_id LIMIT 1)`

/** Every film each Pessoa has a mark of, with the latest day and her Nota. */
const markRows = (db: Connection, people: string) =>
  db.all(
    `SELECT v.pessoa AS person, v.filme_id AS film, max(v.data) AS recorded,
            ${RATING} AS rating,
            ${displayTitleSql('f')} AS title, f.ano AS year, f.kind AS kind
       FROM ja_vistos v LEFT JOIN filmes f ON f.id = v.filme_id
      WHERE v.pessoa IN (SELECT value FROM json_each(?))
        AND v.fato_id NOT IN ${HIDDEN_FACTS}
      GROUP BY v.pessoa, v.filme_id`,
    people,
  )

/** The told Sessões' films, for each Presente among `people`. */
const toldPicks = (db: Connection, people: string) =>
  db.all(
    `SELECT s.id AS session, s.data AS day, p.pessoa AS person, s.escolhido AS film,
            (SELECT r.nota FROM reacoes r
              WHERE r.sessao = s.id AND r.pessoa = p.pessoa AND r.tipo = 'nota'
              LIMIT 1) AS rating,
            ${displayTitleSql('f')} AS title, f.ano AS year, f.kind AS kind
       FROM sessoes s
       JOIN sessao_presentes p ON p.sessao = s.id
       LEFT JOIN filmes f ON f.id = s.escolhido
      WHERE s.escolhido IS NOT NULL AND s.feedback_em IS NOT NULL
        AND p.pessoa IN (SELECT value FROM json_each(?))`,
    people,
  )

/** The open Sessões with one of `people` among the Presentes, whose files
 * may hold a confirmed Hoje é este. */
const openSessions = (db: Connection, people: string) =>
  db.all(
    `SELECT DISTINCT s.id AS session, s.data AS day
       FROM sessoes s JOIN sessao_presentes p ON p.sessao = s.id
      WHERE s.feedback_em IS NULL
        AND p.pessoa IN (SELECT value FROM json_each(?))`,
    people,
  )

const filmRow = (db: Connection, film: string) =>
  db.get(
    `SELECT f.id AS film, ${displayTitleSql('f')} AS title, f.ano AS year, f.kind AS kind
       FROM filmes f WHERE f.id = ?`,
    film,
  )

/** The pick's id: a hash of the Sessão and the Pessoa, since the Sessão's
 * id names its Presentes. */
const pickId = (session: string, person: string) =>
  createHash('sha256')
    .update(`${session}\n${person}`)
    .digest('hex')
    .slice(0, 16)

/** A mark and whose it is. */
interface Owned<T> {
  readonly person: string
  readonly item: T
}

/** The key of her film. */
const ownedKey = (person: unknown, film: unknown) =>
  `${String(person)}\n${String(film)}`

/** The confirmed Hoje é este of each open Sessão, for its Presentes among
 * `people`. */
const tonightPicks = (people: ReadonlySet<string>, peopleJson: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const open = yield* sqlite.read((db) => openSessions(db, peopleJson))
    const picks: Owned<SessionPick>[] = []
    for (const row of open) {
      const session = String(row['session'])
      const file = yield* readSession(session).pipe(
        Effect.orElseSucceed(() => null),
      )
      const tonight = file === null ? null : storedTonight(file.frontmatter)
      if (tonight === null || tonight.film === '') continue
      const attendees = yield* sqlite.read((db) =>
        db.all('SELECT pessoa FROM sessao_presentes WHERE sessao = ?', session),
      )
      const film = yield* sqlite.read((db) => filmRow(db, tonight.film))
      const shown =
        film === undefined
          ? {
              film: tonight.film,
              title: tonight.film,
              year: null,
              kind: 'film' as const,
            }
          : filmOf(film)
      for (const attendee of attendees) {
        const person = String(attendee['pessoa'])
        if (!people.has(person)) continue
        picks.push({
          person,
          item: {
            ...shown,
            id: pickId(session, person),
            day: String(row['day']),
            rating: null,
          },
        })
      }
    }
    return picks
  })

/** Whether her switch is on; off for a Pessoa without a file. */
const switchedOn = (slug: string) =>
  Effect.map(
    readPersonBySlug(slug).pipe(Effect.orElseSucceed(() => null)),
    (person) => person?.profile.showHistory ?? false,
  )

/** Whose marks the viewer may see among `people`: a Perfil she sees, with
 * the switch on. */
const showing = (rule: Visibility, people: readonly string[]) =>
  Effect.filter(people, (slug) =>
    rule.canSeeProfile(slug) ? switchedOn(slug) : Effect.succeed(false),
  )

const computeMarksOfShown = (
  shown: readonly string[],
): Effect.Effect<
  ReadonlyArray<readonly [string, PublicMarks]>,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite
> =>
  Effect.gen(function* () {
    if (shown.length === 0) return []
    const json = JSON.stringify(shown)
    const sqlite = yield* Sqlite
    const [marks, told] = yield* sqlite.read((db) =>
      Effect.all([markRows(db, json), toldPicks(db, json)]),
    )
    const picks: Owned<SessionPick>[] = [
      ...told.map((row) => ({
        person: String(row['person']),
        item: {
          ...filmOf(row),
          id: pickId(String(row['session']), String(row['person'])),
          day: String(row['day']),
          rating: tenOf(row['rating']),
        },
      })),
      ...(yield* tonightPicks(new Set(shown), json)),
    ].toSorted(({ item: a }, { item: b }) =>
      a.day === b.day ? (a.id < b.id ? 1 : -1) : a.day < b.day ? 1 : -1,
    )
    const elsewhere = new Set(
      picks.map(({ person, item }) => ownedKey(person, item.film)),
    )
    const undated = marks
      .filter((row) => !elsewhere.has(ownedKey(row['person'], row['film'])))
      .map((row): Owned<WatchedMark> => ({
        person: String(row['person']),
        item: {
          ...filmOf(row),
          rating: tenOf(row['rating']),
          recorded: String(row['recorded']),
          nights: [],
        },
      }))
      .toSorted((a, b) => byRecorded(a.item, b.item))
    const picksOf = Map.groupBy(picks, (pick) => pick.person)
    const undatedOf = Map.groupBy(undated, (mark) => mark.person)
    const items = <T>(owned: readonly Owned<T>[] | undefined) =>
      (owned ?? []).map((one) => one.item)
    return shown.map((slug): readonly [string, PublicMarks] => [
      slug,
      { picks: items(picksOf.get(slug)), marks: items(undatedOf.get(slug)) },
    ])
  })

/** Public marks for visible Perfis with sharing enabled, cached by the set of Pessoas. */
const marksOfShown = (
  shown: readonly string[],
): Effect.Effect<
  ReadonlyMap<string, PublicMarks>,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> => {
  if (shown.length === 0) return Effect.succeed(new Map<string, PublicMarks>())
  const key = [...new Set(shown)].sort()
  return Effect.map(
    sharedRead('marksOfShown', key, computeMarksOfShown(key), {
      perViewer: false,
      clone: false,
      scope: { people: key, sessions: true, social: true },
    }),
    (entries) => new Map(entries),
  )
}

/** The public marks of each of `people` the viewer may see; the others are
 * left out of the map. */
const marksOf = (
  rule: Visibility,
  people: readonly string[],
): Effect.Effect<
  ReadonlyMap<string, PublicMarks>,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> => Effect.flatMap(showing(rule, people), marksOfShown)

/** Newest recorded first, then by film. */
const byRecorded = (a: WatchedMark, b: WatchedMark) => {
  const x = a.recorded ?? a.nights[0] ?? ''
  const y = b.recorded ?? b.nights[0] ?? ''
  return x === y ? (a.film < b.film ? -1 : 1) : x < y ? 1 : -1
}

/** Her films for the Perfil's "Já viu": the undated marks and the Sessão
 * picks, one per film, with her Nota and the nights; her public Diário is
 * shown on its own. */
const profileFilms = (
  marks: PublicMarks,
  ratings: ReadonlyMap<string, number | null>,
): readonly WatchedMark[] => {
  const picked = Map.groupBy(marks.picks, (pick) => pick.film)
  const fromPicks = [...picked.values()].map((picks): WatchedMark => ({
    film: picks[0]!.film,
    title: picks[0]!.title,
    year: picks[0]!.year,
    kind: picks[0]!.kind,
    rating: ratings.get(picks[0]!.film) ?? null,
    recorded: null,
    nights: picks.map((pick) => pick.day),
  }))
  return [...marks.marks, ...fromPicks].toSorted(byRecorded)
}

/** Her Escala Notas of the films, on the scale of 1 to 10. */
const ratingsOf = (person: string, films: readonly string[]) =>
  Effect.gen(function* () {
    if (films.length === 0) return new Map<string, number | null>()
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT v.filme_id AS film, ${RATING} AS rating
           FROM (SELECT DISTINCT ? AS pessoa, value AS filme_id
                   FROM json_each(?)) v`,
        person,
        JSON.stringify(films),
      ),
    )
    return new Map(
      rows.map((row) => [String(row['film']), tenOf(row['rating'])]),
    )
  })

/** Every film of her "Já viu" the viewer may see; none with the switch off
 * or a Perfil the viewer does not see. */
export const profileWatchedMarks = (
  rule: Visibility,
  person: string,
): Effect.Effect<
  readonly WatchedMark[],
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const marks = (yield* marksOf(rule, [person])).get(person)
    if (marks === undefined) return []
    const ratings = yield* ratingsOf(person, [
      ...new Set(marks.picks.map((pick) => pick.film)),
    ])
    return profileFilms(marks, ratings)
  })

/** The films of each Pessoa's "Já viu", whoever looks: her undated marks
 * and her Sessão picks, with the switch on; a Pessoa with it off, or
 * without a file, has none. Her Perfil's own visibility is left to the
 * caller (`targets.ts` passes it through `visibilityFor`). */
export const watchedFilms = (
  people: readonly string[],
): Effect.Effect<
  ReadonlyMap<string, ReadonlySet<string>>,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const shown = yield* Effect.filter([...new Set(people)], switchedOn)
    const marks = yield* marksOfShown(shown)
    return new Map(
      [...marks].map(([slug, { picks, marks: undated }]) => [
        slug,
        new Set([...undated, ...picks].map((mark) => mark.film)),
      ]),
    )
  })

/** Films in a page of "Já viu" when the request names no size. */
export const WATCHED_PAGE_SIZE = 48

/** The most a page may ask for. */
const WATCHED_PAGE_MAX = 200

const checkLimit = (limit: number, max: number) =>
  Number.isInteger(limit) && limit >= 1 && limit <= max
    ? Effect.void
    : engineError(
        'invalid_usage',
        `o tamanho da página vai de 1 a ${max}: ${limit}`,
      )

const notFound = (handle: string) =>
  engineError('not_found', `nenhum Perfil se chama '${handle}'`)

export interface ProfileWatchedInput {
  /** Her slug. */
  readonly handle: string
  readonly viewer: Viewer
  /** The `next` of the page before; the first page without it. */
  readonly after?: string
  /** From 1 to 200. */
  readonly limit?: number
}

export interface ProfileWatchedPage {
  readonly films: readonly WatchedMark[]
  /** How many films the section has. */
  readonly total: number
  /** The `after` of the next page; `null` on the last. */
  readonly next: string | null
}

/** The order key of a film of "Já viu". */
const filmKey = (film: WatchedMark) =>
  `${film.recorded ?? film.nights[0] ?? ''} ${film.film}`

/** A page of her Perfil's "Já viu" (#1677): what she watched outside her
 * public Diário, newest first. A Perfil the viewer does not see is
 * `not_found`; the switch off is an empty section. */
export const profileWatched = (
  input: ProfileWatchedInput,
): Effect.Effect<
  ProfileWatchedPage,
  EngineError | SqliteError,
  DataStore | Environment | Sqlite | ResultCache | Run
> =>
  Effect.gen(function* () {
    const limit = input.limit ?? WATCHED_PAGE_SIZE
    yield* checkLimit(limit, WATCHED_PAGE_MAX)
    const rule = yield* visibilityFor(input.viewer)
    if (!rule.canSeeProfile(input.handle)) return yield* notFound(input.handle)
    const films = yield* profileWatchedMarks(rule, input.handle)
    const start =
      input.after === undefined
        ? 0
        : films.findIndex((film) => filmKey(film) === input.after) + 1
    const page = films.slice(start, start + limit)
    return {
      films: page,
      total: films.length,
      next:
        start + limit < films.length && page.length > 0
          ? filmKey(page.at(-1)!)
          : null,
    }
  })

// The Feed (#598, map #459, ADR 0012; from the Histórico since #1746, map #1740): what the Pessoas she follows did on the
// public side, newest first, a page at a time. Two things enter its timeline:
//
// - every watch of their Histórico (`history`, #1741) the viewer sees, on
//   the day watched ("não lembro" on the day it entered): a Já vi or a Nota
//   given in the app (a former Diário entry among them, #1744), one item
//   each; the watches of one
//   import (Letterboxd, Trakt, a CSV...) on one day, one item per Pessoa,
//   source and day ("Ana viu 3 filmes em 12 mar 2023"); a Sessão's chosen
//   film, for each Presente she follows, with who watched with her: the
//   Presentes whose Perfil the viewer sees by name, the others counted, and
//   one who hid it ("só eu") neither shown nor named;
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

/** Item do Feed [feed item]. */
export type FeedItem =
  | {
      /** One watch from the app (a Já vi, a Nota), or the only one of an import on its day. Its place on the timeline
       * (`at`): the day watched, or the day it entered. */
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
      /** The import day's id (`historyDay`), what its page names. */
      readonly id: string
      /** What a Curtida or a comment names (`imports:...`). */
      readonly target: string
      readonly source: HistorySource
      /** The day watched; `null` for the ones without ("não lembro"), gathered by the day they entered. */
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

const feedFilmOf = (row: Record<string, unknown>): FeedFilm => ({
  film: String(row['film']),
  title: String(row['title'] ?? row['film']),
  year: typeof row['year'] === 'number' ? row['year'] : null,
})

/** The order of the Feed, one string per item, newest first: its day, then on the same day the watches, the Listas and the
 * import days, each by a stable id. */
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

/** Where a watch sits on the timeline. */
const atOf = (item: HistoryItem) => item.day ?? item.recorded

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

/** One import day of hers as a row: a lone watch stays a watch; several are one item, unless an admin hid the day. */
const importDayRow = (
  rule: Visibility,
  owner: string,
  id: string,
  watches: readonly HistoryItem[],
): Row | null => {
  const first = watches[0]!
  const at = atOf(first)
  const target = importDayTarget(owner, id)
  if (
    watches.length > 1 &&
    !rule.canSee({ owner, visibility: 'public', hidden: false, target })
  )
    return null
  return {
    key:
      watches.length === 1
        ? keyOf(at, 'w', tieOf(owner, first))
        : keyOf(at, 'i', `${owner} ${id}`),
    owner,
    build: (person) =>
      Effect.succeed(
        watches.length === 1
          ? { kind: 'watch', at, person, watch: watchOf(first) }
          : {
              kind: 'imports',
              at,
              person,
              id,
              target,
              source: sourceOf(first.source),
              day: first.day,
              watches: watches.map(watchOf),
            },
      ),
  }
}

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
          Effect.map(companyOf(rule, owner, session, item.film), (company) => ({
            kind: 'session' as const,
            at,
            person,
            watch: watchOf(item),
            with: company,
          })),
      })
    else if (importDayId(item) !== null) {
      const day = importDayId(item) ?? ''
      days.set(day, [...(days.get(day) ?? []), item])
    } else
      rows.push({
        key,
        owner,
        build: (person) =>
          Effect.succeed({ kind: 'watch', at, person, watch: watchOf(item) }),
      })
  }
  for (const [id, watches] of days) {
    const row = importDayRow(rule, owner, id, watches)
    if (row !== null) rows.push(row)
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
      Effect.map(historyWithFacts(owner, rule), (items) =>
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

/** Her name. */
const personOf = (
  handle: string,
): Effect.Effect<FeedPerson, EngineError, DataStore | Environment> =>
  Effect.map(readPersonBySlug(handle), (person) => ({
    handle,
    name: person.name,
  }))

/** Her name, for each unique Pessoa of the page. */
const peopleBySlug = (handles: readonly string[]) =>
  Effect.map(
    Effect.forEach([...new Set(handles)], (handle) =>
      Effect.map(personOf(handle), (person): [string, FeedPerson] => [
        handle,
        person,
      ]),
    ),
    (entries) => new Map(entries),
  )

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
    const people = yield* peopleBySlug(page.map((row) => row.owner))
    return {
      items: yield* Effect.forEach(page, (row) =>
        row.build(
          people.get(row.owner) ?? { handle: row.owner, name: row.owner },
        ),
      ),
      next: after.length > limit ? (page.at(-1)?.key ?? null) : null,
    }
  })
