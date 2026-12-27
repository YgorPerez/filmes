import { Effect } from 'effect'
import type { AddedEpisode, KeptAddition } from '../data/catalog-additions.ts'
import { DataStore, ENGINE_AUTHOR } from '../data/DataStore.ts'
import { type EpisodesDue, sendEpisodesToTrakt } from '../episodes/actions.ts'
import {
  afterAnswer,
  type CatalogRow,
  episodeId,
  isProvisional,
  type LeftReason,
  placeEpisodes,
  type PlacedEpisodes,
} from '../episodes/added.ts'
import {
  documentsNaming,
  moveEpisodes,
  provisionalIn,
} from '../episodes/move.ts'
import { AccountAccess, Run } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/Source.ts'
import { Tmdb, type TmdbEpisode } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'

// The Episódios of the added shows in the Catálogo (#4083, ADR 0018): a show joins with TMDB's, the daily read asks
// for the new ones and for the IMDb ids of those that have none, and a rebuild writes them from the list, with no
// network. `settleEpisodes` puts the three in agreement, when the engine starts and after each daily read: the list,
// the Catálogo, and what people marked.

/** What the Catálogo has of an Episódio, with TMDB's name when it was read. */
interface HeldRow extends CatalogRow {
  readonly title: string
  readonly runtime: number | null
  readonly name: string | null
}

const heldRows = (db: Connection, shows: ReadonlyArray<string>) =>
  Effect.map(
    db.all(
      `SELECT e.serie_id, e.id, e.temporada, e.numero, e.ano, e.titulo, e.duracao_min, n.titulo AS nome
       FROM episodios e LEFT JOIN nomes_de_episodios n ON n.episodio_id = e.id
       WHERE e.serie_id IN (SELECT value FROM json_each(?))`,
      JSON.stringify(shows),
    ),
    (rows) =>
      Map.groupBy(
        rows.map((row): HeldRow & { readonly show: string } => ({
          show: text(row, 'serie_id'),
          id: text(row, 'id'),
          season: numOrNull(row, 'temporada'),
          number: numOrNull(row, 'numero'),
          year: numOrNull(row, 'ano'),
          title: text(row, 'titulo'),
          runtime: numOrNull(row, 'duracao_min'),
          name: row['nome'] == null ? null : text(row, 'nome'),
        })),
        (row) => row.show,
      ),
  )

/** The row of an Episódio as IMDb would have it: one with no name is
 * "Episode #1.2" there too, which no screen shows. */
const rowOf = (e: AddedEpisode) => ({
  id: episodeId(e),
  season: e.season,
  number: e.number,
  title: e.title ?? `Episode #${e.season}.${e.number}`,
  year: e.date === null ? null : Number(e.date.slice(0, 4)),
  runtime: e.runtime,
})

interface RowChanges {
  readonly write: ReadonlyArray<AddedEpisode>
  readonly drop: ReadonlyArray<string>
}

/** What the Catálogo's rows of a show lack to be as `placed` says. */
const rowChanges = (
  rows: ReadonlyArray<HeldRow>,
  { fromTmdb }: PlacedEpisodes,
): RowChanges => {
  const held = new Map(rows.map((row) => [row.id, row]))
  const wanted = new Set(fromTmdb.map(episodeId))
  return {
    write: fromTmdb.filter((e) => {
      const row = rowOf(e)
      const has = held.get(row.id)
      return (
        has === undefined ||
        has.season !== row.season ||
        has.number !== row.number ||
        has.title !== row.title ||
        has.year !== row.year ||
        has.runtime !== row.runtime ||
        (e.title !== null && has.name !== e.title)
      )
    }),
    drop: rows
      .map((row) => row.id)
      .filter((id) => isProvisional(id) && !wanted.has(id)),
  }
}

const writeRows = (db: Connection, show: string, { write, drop }: RowChanges) =>
  Effect.gen(function* () {
    // First the ones that leave: another takes the place of each.
    for (const table of [
      ['nomes_de_episodios', 'episodio_id'],
      ['episodios', 'id'],
    ])
      yield* db.runMany(
        `DELETE FROM ${table[0]} WHERE ${table[1]} = ?`,
        drop.map((id) => [id]),
      )
    yield* db.runMany(
      `INSERT INTO episodios (id, serie_id, temporada, numero, titulo, ano, duracao_min)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (id) DO UPDATE SET temporada = ?3, numero = ?4, titulo = ?5, ano = ?6, duracao_min = ?7
       WHERE serie_id = ?2`,
      write.map((e) => {
        const row = rowOf(e)
        return [
          row.id,
          show,
          row.season,
          row.number,
          row.title,
          row.year,
          row.runtime,
        ]
      }),
    )
    yield* db.runMany(
      `INSERT INTO nomes_de_episodios (episodio_id, titulo) VALUES (?, ?)
       ON CONFLICT (episodio_id) DO UPDATE SET titulo = excluded.titulo`,
      write.flatMap((e) => (e.title === null ? [] : [[episodeId(e), e.title]])),
    )
  })

type Listed = Pick<KeptAddition, 'tconst' | 'episodes'>

interface ShowPlan {
  readonly show: string
  readonly before: ReadonlyArray<AddedEpisode>
  readonly placed: PlacedEpisodes
  readonly rows: RowChanges
}

/** What each show's Episódios need, against what the Catálogo has now. */
const plansOf = (db: Connection, shows: ReadonlyArray<Listed>) =>
  Effect.gen(function* () {
    const listed = shows.flatMap(({ tconst, episodes }) =>
      episodes === null ? [] : [{ show: tconst, episodes }],
    )
    const rows = yield* heldRows(
      db,
      listed.map(({ show }) => show),
    )
    return listed.map(({ show, episodes }): ShowPlan => {
      const held = rows.get(show) ?? []
      const placed = placeEpisodes(held, episodes)
      return { show, before: episodes, placed, rows: rowChanges(held, placed) }
    })
  })

/** Writes into the Catálogo the Episódios the list has of `shows`: when they
 * join, and in a rebuild, where the dumps' come first. */
export const serveEpisodes = (db: Connection, shows: ReadonlyArray<Listed>) =>
  Effect.gen(function* () {
    for (const { show, rows } of yield* plansOf(db, shows))
      yield* writeRows(db, show, rows)
  })

type Update = (entry: KeptAddition) => ReadonlyArray<AddedEpisode> | null
const asListed: Update = (entry) => entry.episodes

const isDirty = ({ rows }: ShowPlan) =>
  rows.write.length > 0 || rows.drop.length > 0
const changesList = (
  { show, placed }: ShowPlan,
  entries: ReadonlyArray<KeptAddition>,
) =>
  JSON.stringify(placed.episodes) !==
  JSON.stringify(entries.find((e) => e.tconst === show)?.episodes)

/** Everything there is to do, read in one go. */
const planAll = (db: Connection, update: Update) =>
  Effect.gen(function* () {
    const entries = (yield* (yield* DataStore).keptAdditions).filter(
      (entry) => entry.kind === 'show',
    )
    const plans = yield* plansOf(
      db,
      entries.map((entry) => ({
        tconst: entry.tconst,
        episodes: update(entry),
      })),
    )
    const moves = new Map(plans.flatMap(({ placed }) => [...placed.moves]))
    const documents =
      plans.length === 0
        ? new Map<string, string>()
        : yield* documentsNaming((id) => moves.has(id) || isProvisional(id))
    return {
      plans: plans.filter(isDirty),
      lists: plans.filter((plan) => changesList(plan, entries)),
      moves,
      documents,
      left: new Map<string, LeftReason>(
        plans.flatMap(({ placed }) => [...placed.left]),
      ),
      served: new Set(
        plans.flatMap(({ placed }) => placed.fromTmdb.map(episodeId)),
      ),
    }
  })

type Plan = Effect.Success<ReturnType<typeof planAll>>

const namesOld = ({ documents, moves }: Plan) =>
  [...documents.values()].some((body) =>
    [...moves.keys()].some((old) => body.includes(old)),
  )

/** The marks no Episódio of the Catálogo takes: they stay, and the log says
 * why. Only the ids: never whose. */
const logLeft = ({ documents, moves, left, served }: Plan) =>
  Effect.gen(function* () {
    const named = new Set([...documents.values()].flatMap(provisionalIn))
    for (const id of [...named].toSorted((a, b) => a.localeCompare(b)))
      if (!moves.has(id) && !served.has(id))
        yield* Effect.logWarning(
          `Episódios: the marks on ${id} stay on it: ${left.get(id) ?? 'no added show lists it'}`,
        )
  })

const sendDue = (due: ReadonlyMap<string, EpisodesDue>) =>
  Effect.gen(function* () {
    if (due.size === 0) return
    const names = yield* (yield* Sqlite).read((db) =>
      db.all('SELECT slug, nome FROM pessoas'),
    )
    const nameOfPerson = new Map(
      names.map((row) => [text(row, 'slug'), text(row, 'nome')]),
    )
    for (const [slug, episodes] of due) {
      const warnings = yield* sendEpisodesToTrakt(
        { slug, name: nameOfPerson.get(slug) ?? slug },
        episodes,
      )
      if (warnings.length > 0)
        yield* Effect.logWarning(
          `Trakt: ${warnings.length} warnings about episodes that got their IMDb id`,
        )
    }
  })

/** Puts the Catálogo and what people marked in agreement with the list of
 * Episódios `update` gives, in one transaction by the engine, or in none when
 * they already are. Gives what is left to send to Trakt: the marks that could
 * not go while their Episódio had no IMDb id. */
const settleEpisodes = (update: Update = asListed) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    // With no added show there may be no database yet: a first rebuild.
    if (!(yield* store.keptAdditions).some(({ kind }) => kind === 'show'))
      return new Map<string, EpisodesDue>()
    const seen = yield* (yield* Sqlite).read((db) => planAll(db, update))
    yield* logLeft(seen)
    if (seen.plans.length + seen.lists.length === 0 && !namesOld(seen))
      return new Map<string, EpisodesDue>()
    return yield* store.transaction(
      { author: ENGINE_AUTHOR, message: 'catalog episodes of the added shows' },
      (db) =>
        Effect.gen(function* () {
          const plan = yield* planAll(db, update)
          for (const { show, rows } of plan.plans)
            yield* writeRows(db, show, rows)
          if (plan.lists.length > 0)
            yield* store.keepEpisodes(
              new Map(
                plan.lists.map(({ show, placed }) => [show, placed.episodes]),
              ),
            )
          return yield* moveEpisodes(db, plan.documents, plan.moves)
        }),
    )
  }).pipe(Effect.provideService(AccountAccess, null))

/** Settles; what fails goes to the log, and the next time tries again. Gives
 * the send to each Trakt of what was waiting, which nobody waits for. */
export const settleOrLog = (update?: Update) =>
  settleEpisodes(update).pipe(
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning('Episódios: the added shows were not settled', error),
        new Map<string, EpisodesDue>(),
      ),
    ),
    Effect.map((due) =>
      sendDue(due).pipe(
        Effect.catch((error) =>
          Effect.logWarning(
            'Trakt: the episodes that got their IMDb id were not sent',
            error,
          ),
        ),
      ),
    ),
  )

// How often TMDB is asked (#4083). Around the day an episode airs, each day; after that, or before, once a week, each
// show and episode on its own day, so the questions spread; and never for the id of one that aired half a year ago:
// the dumps bring it.
const DAY_MS = 86_400_000
const NEAR_DAYS = 30
/** IMDb lists an episode days before it airs. */
const SOON_DAYS = 7
const LATEST_DAYS = 180

/** Days from `date` to `today`; negative for one to come. */
const daysSince = (date: string, today: string) =>
  Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS)
const isItsDay = (tmdbId: number, today: string) =>
  (Date.parse(today) / DAY_MS) % 7 === tmdbId % 7

/** A show TMDB has not listed the Episódios of yet. */
export const lacksEpisodes = ({ kind, episodes }: KeptAddition) =>
  kind === 'show' && episodes === null

const showIsDue = ({ episodes, tmdbId }: KeptAddition, today: string) =>
  episodes === null ||
  episodes.length === 0 ||
  isItsDay(tmdbId, today) ||
  episodes.some(
    ({ date }) =>
      date !== null && Math.abs(daysSince(date, today)) <= NEAR_DAYS,
  )

const idIsDue = (e: AddedEpisode, today: string) => {
  if (e.tconst !== null || e.gone || e.date === null) return false
  const days = daysSince(e.date, today)
  if (days < -SOON_DAYS || days > LATEST_DAYS) return false
  return days <= NEAR_DAYS || isItsDay(e.tmdbId, today)
}

/** The answers about `shows`, by tconst; none for one TMDB did not answer
 * about. */
const listsOf = (shows: ReadonlyArray<KeptAddition>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const pairs = yield* Effect.forEach(
      shows,
      ({ tconst, tmdbId }) =>
        Effect.map(
          tmdb.showEpisodes(tmdbId),
          (listed) => [tconst, listed] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return new Map(
      pairs.flatMap(([show, listed]) =>
        listed === undefined ? [] : [[show, listed] as const],
      ),
    )
  })

/** The IMDb ids that say which Episódio they are: not two of them, nor one
 * the Catálogo has as a Título or in another show. */
const soundIds = (
  found: ReadonlyArray<{
    readonly show: string
    readonly tmdbId: number
    readonly imdbId: string
  }>,
  shows: ReadonlyArray<KeptAddition>,
) =>
  Effect.gen(function* () {
    if (found.length === 0) return new Map<number, string>()
    const asked = JSON.stringify(found.map(({ imdbId }) => imdbId))
    const owners = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT id, serie_id AS show FROM episodios WHERE id IN (SELECT value FROM json_each(?1))
         UNION ALL SELECT id, '' FROM filmes WHERE id IN (SELECT value FROM json_each(?1))`,
        asked,
      ),
    )
    const ownerOf = new Map(
      owners.map((row) => [text(row, 'id'), text(row, 'show')]),
    )
    const uses = Map.groupBy(
      [
        ...found.map(({ imdbId }) => imdbId),
        ...shows.flatMap(({ episodes }) =>
          (episodes ?? []).flatMap(({ tconst }) => tconst ?? []),
        ),
      ],
      (id) => id,
    )
    const sound = found.filter(
      ({ show, imdbId }) =>
        !isProvisional(imdbId) &&
        uses.get(imdbId)?.length === 1 &&
        (ownerOf.get(imdbId) ?? show) === show,
    )
    if (sound.length < found.length)
      yield* Effect.logWarning(
        `Episódios: ${found.length - sound.length} IMDb ids of TMDB are of another title, and were left out`,
      )
    return new Map(sound.map(({ tmdbId, imdbId }) => [tmdbId, imdbId]))
  })

/** Asks TMDB for the Episódios of the added shows, and for the IMDb ids of
 * the ones with none, then settles them. With `missing`, only the shows that
 * have no Episódio listed yet. False when TMDB did not answer all of it. */
export const refreshAddedEpisodes = ({
  missing = false,
}: { readonly missing?: boolean } = {}) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const tmdb = yield* Tmdb
    const shows = (yield* (yield* DataStore).keptAdditions).filter(
      (entry) =>
        lacksEpisodes(entry) ||
        (!missing && entry.kind === 'show' && showIsDue(entry, today)),
    )
    const lists = yield* listsOf(shows)
    const episodesNow = (
      entry: KeptAddition,
      imdbIds?: ReadonlyMap<number, string>,
    ) => {
      const answer: ReadonlyArray<TmdbEpisode> | undefined = lists.get(
        entry.tconst,
      )
      return answer === undefined
        ? entry.episodes
        : afterAnswer(entry.episodes ?? [], answer, imdbIds)
    }
    const found = yield* Effect.forEach(
      shows.flatMap((entry) =>
        (episodesNow(entry) ?? [])
          .filter((e) => idIsDue(e, today))
          .map((episode) => ({ entry, episode })),
      ),
      ({ entry, episode }) =>
        Effect.map(tmdb.episodeImdbId(entry.tmdbId, episode), (imdbId) =>
          imdbId === undefined
            ? []
            : [{ show: entry.tconst, tmdbId: episode.tmdbId, imdbId }],
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    const imdbIds = yield* soundIds(found.flat(), shows)
    yield* yield* settleOrLog((entry) => episodesNow(entry, imdbIds))
    const failure = yield* (yield* Run).failure
    if (failure !== undefined)
      yield* Effect.logWarning(
        `Episódios: TMDB did not answer about all the added shows (${failure})`,
      )
    return failure === undefined
  }).pipe(
    // Its own: what fails here leaves the rest of TMDB on.
    Effect.provide(Run.layer, { local: true }),
    Effect.catch((error) =>
      Effect.as(
        Effect.logWarning('Episódios: the added shows were not read', error),
        false,
      ),
    ),
  )
