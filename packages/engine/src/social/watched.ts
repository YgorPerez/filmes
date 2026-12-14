// Everything she watched, on the public side (#1677, map #1676): every Já
// visto of a Pessoa with a public Perfil and the switch on
// (`profile.showWatched`), from any source (imports, the Cartaz, Dar notas,
// the Diário, a Sessão), with her Nota of 1 to 10 when she has one. Two
// kinds of mark come out of it:
//
// - a Sessão pick: the film a told Sessão chose, or the Hoje é este a Dono
//   confirmed in an open one, on the Sessão's day, for each Presente. It
//   names her and the film only, never the other Presentes nor the Sessão;
//   the Feed shows it on its timeline.
// - an undated mark: every other film she watched, newest recorded first. A
//   film with a public Diário entry of hers, or a Sessão pick, is told there
//   and left out here.
//
// A Nota of the Perguntas par a par is no mark, and a private Diário entry
// is neither a mark nor a Nota; the Nota shown is the one of her Escala
// (Tipo nota, the latest). The switch off, a closed Perfil, a Bloqueio, an
// Oculto Perfil and a Pessoa without her own Conta show nothing, through
// `visibilityFor`.

import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { displayTitleSql } from '../catalog/title.ts'
import type { DataStore } from '../data/DataStore.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { sharedRead, type ResultCache } from '../runtime/ResultCache.ts'
import type { Run } from '../runtime/Run.ts'
import { readSession, storedTonight } from '../sessions/file.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import { visibilityFor, type Viewer, type Visibility } from './visibility.ts'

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
export interface PublicMarks {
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

/** The Fatos no mark comes from: private Diário entries and Notas of the
 * Perguntas par a par. */
const HIDDEN_FACTS = `(SELECT fato_id FROM diary_entries WHERE visibility = 'private'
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

/** The films of her public Diário entries, told on the Diário. */
const diaryFilms = (db: Connection, people: string) =>
  db.all(
    `SELECT DISTINCT person, film_id AS film FROM diary_entries
      WHERE visibility = 'public' AND person IN (SELECT value FROM json_each(?))`,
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
    (person) => person?.profile.showWatched ?? false,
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
    const [marks, diary, told] = yield* sqlite.read((db) =>
      Effect.all([
        markRows(db, json),
        diaryFilms(db, json),
        toldPicks(db, json),
      ]),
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
    const elsewhere = new Set([
      ...diary.map((row) => ownedKey(row['person'], row['film'])),
      ...picks.map(({ person, item }) => ownedKey(person, item.film)),
    ])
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

/** The public marks of each of `shown`, whose switch is on and whose
 * Perfil the caller already let through. Shared across `feed` and
 * `feedWatched` via `ResultCache` so concurrent `/amigos` loads compute once. */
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
export const marksOf = (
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
