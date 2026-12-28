import type { EpisodeDetails } from '../sources/tmdb-season.ts'
import { Effect } from 'effect'
import type { Run } from '../runtime/Run.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { type Connection, Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { type Card, Tmdb } from '../sources/Tmdb.ts'
import { searchKey } from './search-key.ts'
import { seasonByPlace } from './season-places.ts'

// The pictures of a title TMDB does not know by its IMDb id (#3368). The IMDb gives some works two ids, as Dragon
// Ball Z (1989) and its American release (1996), and TMDB's /find knows only one of them. The other borrows its
// poster, its backdrop and its episodes' pictures, and nothing else: the synopsis, the cast and where to watch stay
// the title's own.
//
// The title alone does not say it is the same work: The Floor is a show per country, and The Flash of 2014 remakes
// the one of 1990 from the same comics and the same studio. So a match is certain only between the two titles of a
// kind that share a name, when both have the same source work, studio and original language and the years they ran
// meet, or when `config/other_releases.toml` pairs them (#3377). Any doubt is no picture.

const SAME_WORK = `
  SELECT t.id, o.id AS original FROM filmes t
  JOIN filmes o ON o.chave_titulo = t.chave_titulo AND o.kind = t.kind AND o.id <> t.id
  WHERE t.id IN (SELECT value FROM json_each(?))
    AND (SELECT count(*) FROM filmes n
         WHERE n.chave_titulo = t.chave_titulo AND n.kind = t.kind) = 2
    AND t.ano <= COALESCE(o.ano_fim, o.ano)
    AND o.ano <= COALESCE(t.ano_fim, t.ano)
    AND (SELECT count(DISTINCT a.predicado) FROM arestas a
         JOIN arestas b ON b.filme_id = o.id AND b.predicado = a.predicado
                       AND b.entidade_id = a.entidade_id
         WHERE a.filme_id = t.id
           AND a.predicado IN ('baseado_em', 'estudio', 'idioma')) = 3`

/** The other id of the same work, for each of `ids` that surely has one: the pair of one entry (#3377), or the rule. */
const sameWork = (db: Connection, ids: ReadonlyArray<string>) =>
  Effect.map(db.all(SAME_WORK, JSON.stringify(ids)), (rows) => {
    const { idsOf } = db.releases()
    return new Map([
      ...rows.map((row) => [text(row, 'id'), text(row, 'original')] as const),
      ...ids.flatMap((id) => {
        const other = idsOf(id).find((held) => held !== id)
        return other === undefined ? [] : [[id, other] as const]
      }),
    ])
  })

/** `sameWork` on a connection of its own, for a caller that holds none. */
const readSameWork = (ids: ReadonlyArray<string>) =>
  Effect.flatMap(Sqlite, (sqlite) => sqlite.read((db) => sameWork(db, ids)))

const borrowPosters = <R>(
  ids: ReadonlyArray<string>,
  originalsOf: (
    unknown: ReadonlyArray<string>,
  ) => Effect.Effect<ReadonlyMap<string, string>, EngineError | SqliteError, R>,
): Effect.Effect<
  ReadonlyMap<string, Card>,
  EngineError | SqliteError,
  Tmdb | Run | R
> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const cards = yield* tmdb.cards(ids)
    const unknown = [...cards].flatMap(([id, card]) =>
      card.unknown ? [id] : [],
    )
    if (unknown.length === 0) return cards
    const originals = yield* originalsOf(unknown)
    if (originals.size === 0) return cards
    const lent = yield* tmdb.cards([...originals.values()])
    return new Map(
      [...cards].map(([id, card]) => {
        const poster = lent.get(originals.get(id) ?? '')?.poster
        return [id, poster ? { ...card, poster } : card]
      }),
    )
  })

/** TMDB's cards, a title it does not know with the poster of the same work.
 * No connection is held while TMDB answers. */
export const cardsWithPosters = (ids: ReadonlyArray<string>) =>
  borrowPosters(ids, readSameWork)

const NO_CARD: Card = {
  poster: null,
  titlePt: null,
  overview: null,
  unknown: false,
}

/** The card of one title. */
export const titleCard = (id: string) =>
  Effect.map(cardsWithPosters([id]), (cards) => cards.get(id) ?? NO_CARD)

/** `titleCard`, for a caller that already reads from `db`. */
export const cardWithPoster = (db: Connection, id: string) =>
  Effect.map(
    borrowPosters([id], (unknown) => sameWork(db, unknown)),
    (cards) => cards.get(id) ?? NO_CARD,
  )

/** The id TMDB may know the same work by; undefined for a title it knows,
 * with no answer and in doubt. */
export const originalOf = (id: string) =>
  Effect.gen(function* () {
    if (!(yield* (yield* Tmdb).card(id)).unknown) return undefined
    return (yield* readSameWork([id])).get(id)
  })

/** The backdrop of the same work, for a title TMDB does not know. */
export const borrowedBackdrop = (id: string) =>
  Effect.gen(function* () {
    const original = yield* originalOf(id)
    if (original === undefined) return null
    const tmdb = yield* Tmdb
    const extras =
      (yield* tmdb.showExtras(original)) ?? (yield* tmdb.extras(original))
    return extras?.backdrop ?? null
  })

/** The pictures of shows whose extras are cached, a show TMDB does not know
 * with the backdrop of the same work, whose logo may say another title; never
 * asks TMDB. */
export const cachedArt = (ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    const own = yield* tmdb.cachedShowArt(ids)
    const unknown = yield* tmdb.cachedUnknown(ids.filter((id) => !own.has(id)))
    if (unknown.length === 0) return own
    const originals = yield* readSameWork(unknown)
    const lent = yield* tmdb.cachedShowArt([...originals.values()])
    return new Map([
      ...own,
      ...[...originals].flatMap(([id, original]) => {
        const backdrop = lent.get(original)?.backdrop
        return backdrop ? [[id, { backdrop, logo: null }] as const] : []
      }),
    ])
  })

interface SeasonEpisode {
  readonly episode: string
  readonly number: number | null
  readonly title: string
}

type Pictures = ReadonlyMap<number, EpisodeDetails>

/** Where each episode of the season is in the other id of the work, by its number here, as the episodes matched by hand say
 * (#3377); null for a show without them. */
const matchedPlaces = (show: string, episodes: ReadonlyArray<SeasonEpisode>) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.gen(function* () {
        const { episodeIds, matched } = db.releases()
        if (!matched(show)) return null
        const numbers = new Map(
          episodes.flatMap(({ episode, number }) => {
            const other = episodeIds(episode).find((id) => id !== episode)
            return other === undefined || number === null
              ? []
              : [[other, number] as const]
          }),
        )
        const rows = yield* db.all(
          `SELECT id, temporada, numero FROM episodios
           WHERE id IN (SELECT value FROM json_each(?))`,
          JSON.stringify([...numbers.keys()]),
        )
        return rows.flatMap((row) => {
          const season = numOrNull(row, 'temporada')
          const number = numOrNull(row, 'numero')
          return season === null || number === null
            ? []
            : [{ season, number, here: numbers.get(text(row, 'id'))! }]
        })
      }),
    ),
  )

/** The pictures of the episodes matched by hand: only TMDB's seasons they are in are asked for. */
const matchedPictures = (
  original: string,
  places: ReadonlyArray<{
    readonly season: number
    readonly number: number
    readonly here: number
  }>,
): Effect.Effect<Pictures, EngineError | SqliteError, Sqlite | Tmdb | Run> =>
  Effect.gen(function* () {
    const pictures = new Map<number, EpisodeDetails>()
    for (const [season, lent] of Map.groupBy(places, (p) => p.season)) {
      const details = yield* seasonByPlace(
        original,
        season,
        new Set(lent.map(({ number }) => number)),
      )
      for (const { number, here } of lent) {
        const still = details.get(number)?.still
        if (still) pictures.set(here, { still })
      }
    }
    return pictures
  })

/** The pictures of the episodes of the same number and the same name. Neither is enough alone: the fifth episode of a
 * release may join the seventh and the eighth of the original, and have the name of another one. */
const namedPictures = (
  original: string,
  season: number,
  episodes: ReadonlyArray<SeasonEpisode>,
): Effect.Effect<Pictures, EngineError | SqliteError, Tmdb | Run> =>
  Effect.gen(function* () {
    const tmdb = yield* Tmdb
    // The Catálogo's names are the IMDb's, most of them English.
    const [pt, en] = yield* Effect.all([
      tmdb.season(original, season),
      tmdb.season(original, season, 'en-US'),
    ])
    const pictures = new Map<number, EpisodeDetails>()
    for (const { number, title } of episodes) {
      if (number === null) continue
      const name = searchKey(title)
      const same = [pt.get(number), en.get(number)].find(
        (lent) => lent?.title !== undefined && searchKey(lent.title) === name,
      )
      if (name !== '' && same?.still)
        pictures.set(number, { still: same.still })
    }
    return pictures
  })

/** What TMDB says of a season's episodes, by number. A show it does not know
 * has only the pictures of the same work: of the episodes matched by hand, when it has them, else of the ones with the
 * same number and name. */
export const seasonDetails = (
  show: string,
  season: number,
  episodes: ReadonlyArray<SeasonEpisode>,
  language: 'pt-BR' | 'en-US' = 'pt-BR',
): Effect.Effect<Pictures, EngineError | SqliteError, Sqlite | Tmdb | Run> =>
  Effect.gen(function* () {
    const original = yield* originalOf(show)
    if (original === undefined)
      return yield* seasonByPlace(
        show,
        season,
        new Set(episodes.flatMap(({ number }) => number ?? [])),
        language,
      )
    const places = yield* matchedPlaces(show, episodes)
    return yield* places === null
      ? namedPictures(original, season, episodes)
      : matchedPictures(original, places)
  })
