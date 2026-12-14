// The public card of a film (#275): what anyone may see of it, with no
// Evidence, Fato or Nota prevista. The Link da Sessão shows it to the
// Presentes, who have no login: the cover, the titles, the year, the
// duration, the genres, the IMDb rating and the synopsis, the same as the
// Cartaz's card header. Since #573 it carries the Ficha técnica and its
// ClassInd: catalog facts too, nothing about anyone's taste.

import { Effect } from 'effect'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Run } from '../runtime/Run.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { Sqlite, type SqliteError } from '../sqlite/Sqlite.ts'
import { catalogFilm } from '../recommendation/candidates.ts'
import { filmHeader } from '../recommendation/header.ts'
import { sessionDuration } from '../sessions/file.ts'
import { imdbRatingLabel, votesText } from '../billboard/model.ts'
import { titleSpan, type TitleSpan } from './shows.ts'
import { filmTitles, titleColumnsSql } from './title.ts'
import { text, textOrNull } from '../sqlite/row.ts'
import type { Environment } from '../runtime/Environment.ts'
import {
  filmDetails,
  type ClassIndRating,
  type FilmDetails,
} from './film-details.ts'

export interface PublicFilmCard extends TitleSpan {
  readonly id: string
  /** The Brazilian title, else TMDB's pt-BR one, else the original. */
  readonly title: string
  /** The original title when it differs from `title`. */
  readonly originalTitle: string | null
  readonly year: number | null
  /** "1h44", or null. */
  readonly duration: string | null
  /** The IMDb genres in Portuguese. */
  readonly genres: ReadonlyArray<string>
  /** The TMDB poster at w342, or null. */
  readonly poster: string | null
  /** "7,5", or null. */
  readonly imdbRating: string | null
  /** The IMDb votes, as the Cartaz's chip says them: "2 mil", "1,2 mi". */
  readonly votesText: string
  /** The first sentence of the TMDB overview, or null. */
  readonly synopsis: string | null
  /** The ClassInd badge's rating, the Ficha's. */
  readonly ageRating: ClassIndRating | null
  /** The Ficha técnica (#558). */
  readonly details: FilmDetails
}

/** Lightweight tile metadata for poster grids (`/explorar`, `/amigos`):
 * only the display title and w342 poster, skipping `filmDetails`. */
export interface FilmTileMeta {
  readonly id: string
  /** The Brazilian title, else TMDB's pt-BR one, else the original. */
  readonly title: string
  /** The TMDB poster at w342, or null. */
  readonly poster: string | null
}

/** Batched lightweight metadata (`title`, `poster`) for `ids`, in that order;
 * ids outside the Catálogo are omitted. Uses 1 batched SQLite title query +
 * batched TMDB `SourceCache`/LRU lookup instead of N+1 `filmDetails`. */
export const filmTileMeta = (
  ids: ReadonlyArray<string>,
): Effect.Effect<
  ReadonlyArray<FilmTileMeta>,
  EngineError | SqliteError,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    if (ids.length === 0) return []
    const unique = [...new Set(ids)]
    const sqlite = yield* Sqlite
    const rows = yield* sqlite.read((db) =>
      db.all(
        `SELECT f.id, ${titleColumnsSql('f')}
           FROM filmes f
          WHERE f.id IN (SELECT value FROM json_each(?))`,
        JSON.stringify(unique),
      ),
    )
    const namesById = new Map(
      rows.map((row) => [
        text(row, 'id'),
        {
          brTitle: textOrNull(row, 'titulo_br'),
          originalTitle: textOrNull(row, 'titulo_original') ?? '',
        },
      ]),
    )
    if (namesById.size === 0) return []
    const tmdb = yield* Tmdb
    const cards = yield* tmdb.cards([...namesById.keys()])
    const tiles: FilmTileMeta[] = []
    for (const id of ids) {
      const names = namesById.get(id)
      if (names === undefined) continue
      const card = cards.get(id)
      const { title } = filmTitles(names, card?.titlePt ?? null)
      tiles.push({
        id,
        title,
        poster: card?.poster?.replace('/w185/', '/w342/') ?? null,
      })
    }
    return tiles
  })

/** The cards of `ids`, in that order; an id out of the Catálogo is left
 * out. Without a TMDB key, poster, Portuguese title and synopsis are null
 * and the source warns once. */
export const filmCards = (
  ids: ReadonlyArray<string>,
): Effect.Effect<
  ReadonlyArray<PublicFilmCard>,
  EngineError | SqliteError,
  Sqlite | Environment | Tmdb | Run
> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const cards = yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const cards: Omit<PublicFilmCard, 'ageRating' | 'details'>[] = []
        for (const id of ids) {
          const row = yield* catalogFilm(db, id)
          if (row === undefined) continue
          const header = yield* filmHeader(db, row)
          cards.push({
            id,
            title: header.title,
            originalTitle: header.originalTitle,
            year: row.year,
            duration: row.runtimeMinutes
              ? sessionDuration(row.runtimeMinutes)
              : null,
            genres: header.genres,
            poster: header.poster?.replace('/w185/', '/w342/') ?? null,
            imdbRating:
              header.imdbRating === null
                ? null
                : imdbRatingLabel(header.imdbRating),
            votesText: votesText(header.imdbVotes),
            synopsis: header.synopsis,
            ...(yield* titleSpan(db, id, row.kind)),
          })
        }
        return cards
      }),
    )
    const details = yield* filmDetails({ films: cards.map((c) => c.id) })
    return cards.flatMap((card, i): PublicFilmCard[] => {
      const ficha = details[i]
      return ficha
        ? [{ ...card, ageRating: ficha.ageRating, details: ficha }]
        : []
    })
  })
