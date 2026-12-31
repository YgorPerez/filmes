import { type TitleNames } from './title-names.ts'
import { cachedWithAiring, stillAiring } from './episode-calendar.ts'
import { animeScoresOf, type AnimeScore } from './anime-scores.ts'
import { watchOrderOf, type WatchStep } from './watch-order.ts'
import type { SourceCache } from '../sources/SourceCache.ts'
import { voiceIndex, animeFacts, type AnimeFacts } from './anime-facts.ts'
import { animeThemesOf, type AnimeTheme } from './anime-themes.ts'
import { stateOf, type StatedShow } from '../episodes/show-state-actions.ts'
import { readShowStates } from '../episodes/show-states.ts'
import { servicePages, type ServicePage } from '../imports/service-list.ts'
import {
  animeOf,
  titleKindOf,
  titleKindSql,
  type TitleKindMark,
} from './title-kind.ts'
import type { PlaybackProfile } from '../people/audio-profile.ts'
import {
  aniListOf,
  type AniListTag,
  type AniListMedia,
} from '../sources/AniList.ts'
import { Effect } from 'effect'
import {
  type EngineError,
  Environment,
  engineError,
  type Weights,
} from '../runtime/EngineError.ts'
import { Owner, Run, cachedRead } from '../runtime/Run.ts'
import { ON_DEMAND_CONCURRENCY } from '../sources/concurrency.ts'
import {
  Tmdb,
  TMDB_ATTRIBUTION,
  firstLines,
  type Biography,
  type TmdbPerson,
  type TmdbPersonEntry,
  type Card,
  type TmdbMovie,
} from '../sources/Tmdb.ts'
import {
  Sqlite,
  type SqliteError,
  type Connection,
  type Row,
} from '../sqlite/Sqlite.ts'
import { isShownSql } from './shown-entry.ts'
import {
  catalogFilm,
  type Candidate,
  predictionConfidence,
} from '../recommendation/candidates.ts'
import { filmHeader } from '../recommendation/header.ts'
import { sessionDuration } from '../sessions/file.ts'
import { imdbRatingLabel, votesText } from '../billboard/billboard.ts'
import { withPictures } from './reason-pictures.ts'
import { cardsWithPosters, titleCard } from './same-work.ts'
import {
  placeholdersIn,
  seasonsIn,
  type PlaceholderServices,
} from './placeholder-seasons.ts'
import {
  searchCatalog,
  seasonsByShow,
  titleSpan,
  type TitleSpan,
} from './search.ts'
import {
  namesFor,
  shownNames,
  namesOfRow,
  type SecondTitle,
  filmTitles,
  titleColumnsSql,
  titlesSql,
  secondOf,
  genreLabels,
  keywordLabels,
  titlesOfRow,
} from './title.ts'
import { text, numOrNull, num, LINK_PREDICATE } from '../sqlite/row.ts'
import {
  detailsAndTmdbSheets,
  filmDetails,
  type FilmDetails,
} from './film-details.ts'
import { belowVoteFloor, type ClassIndRating } from './credits.ts'
import {
  episodeVisibility,
  orderedEpisodes,
  followsEpisode,
  type EpisodeJson,
  type NumberedEpisode,
  withAbsolute,
} from '../episodes/actions.ts'
import {
  type Evidence,
  contribution,
  type RatingScale,
  STRENGTHS,
  type Strength,
} from '../evidence/ruler.ts'
import { compareTuple, pyRound } from '../compat/text.ts'
import { formatRating } from '../data/yaml.ts'
import { LETTERBOXD_KIND } from '../imports/letterboxd.ts'
import {
  readRatingScale,
  reactionFromDb,
  seenElsewhere,
} from '../people/facts.ts'
import type { StatementReaction } from '../people/Person.ts'
import { resolvePanel } from '../recommendation/programs.ts'
import {
  curatedLists,
  filmAwards,
  SIGNALS,
  type PageAward,
  type PageList,
} from '../recommendation/signals/index.ts'
import type { Round } from '../recommendation/preferences.ts'
import { predictRatings } from '../recommendation/similarity.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import {
  criticsScores,
  type Attribution,
  type CriticsScore,
} from '../recommendation/attributions.ts'
import { listText } from '../evidence/wording.ts'
import { groupByLink, type LinkDetail } from '../evidence/link-group.ts'
import {
  reasonsOf,
  type PicturedReason,
  type Reason,
} from '../evidence/reasons.ts'
import { episodeAirDates } from './episode-names.ts'
import { DataStore } from '../data/DataStore.ts'
import {
  catalogTitles,
  creditedName,
  tmdbMatches,
  tmdbNumberOf,
  tmdbNumbersOf,
} from './tmdb-credits.ts'
import { TAKES_PERSON } from '../recommendation/constraints/filters.ts'
import { addedPoster } from './additions.ts'
import { readPersonBySlug } from '../people/people.ts'
import {
  defaultValues,
  foldAdjustments,
  valuesOf,
} from '../recommendation/choice-settings.ts'

// The public card of a film (#275): what anyone may see of it, with no Evidence, Fato or Nota prevista. The Link da
// Sessão shows it to the Presentes, who have no login: the cover, the titles, the year, the duration, the genres,
// the IMDb rating and the synopsis, the same as the Cartaz's card header. Since #573 it carries the Ficha técnica
// and its ClassInd: catalog facts too, nothing about anyone's taste.

export interface PublicFilmCard extends TitleSpan, SecondTitle {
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

/** Lightweight tile metadata for poster grids (`/explorar`, `/amigos`) and
 * the title card's view model (#2151): the display title, the w342 poster
 * and the Catálogo's facts a card shows, skipping `filmDetails`. */
export interface FilmTileMeta extends TitleKindMark, SecondTitle {
  readonly runtimeMinutes: number | null
  readonly seasonCount: number | null
  readonly id: string
  /** The Brazilian title, else TMDB's pt-BR one, else the original. */
  readonly title: string
  /** The TMDB poster at w342, or null. */
  readonly poster: string | null
  readonly year: number | null
  /** The IMDb rating, 0 to 10, or null. */
  readonly imdbRating: number | null
}

/** A tile's titles in the Catálogo, and what else the tile says. */
const tileRow = (row: Row) => {
  const kind = titleKindOf(row)
  return {
    names: namesOfRow(row),
    meta: {
      year: numOrNull(row, 'ano'),
      runtimeMinutes:
        kind.kind === 'film' ? numOrNull(row, 'duracao_min') : null,
      ...kind,
      imdbRating: numOrNull(row, 'nota_imdb'),
    },
  }
}

/** Batched lightweight metadata (`title`, `poster`) for `ids`, in that order;
 * ids outside the Catálogo are omitted. Uses 1 batched SQLite title query +
 * batched TMDB `SourceCache`/LRU lookup instead of N+1 `filmDetails`. */
export const filmTileMeta = (
  ids: ReadonlyArray<string>,
): Effect.Effect<
  ReadonlyArray<FilmTileMeta>,
  EngineError | SqliteError,
  Sqlite | PlaceholderServices
> =>
  Effect.gen(function* () {
    if (ids.length === 0) return []
    const unique = [...new Set(ids)]
    const sqlite = yield* Sqlite
    const { rows, chosen } = yield* sqlite.read((db) =>
      Effect.all({
        chosen: db.titleNames,
        rows: db.all(
          `SELECT f.id, f.ano, ${titleKindSql('f')}, f.nota_imdb, f.duracao_min,
                ${titleColumnsSql('f')}
           FROM filmes f
          WHERE f.id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(unique),
        ),
      }),
    )
    const rowsById = new Map(rows.map((row) => [text(row, 'id'), tileRow(row)]))
    if (rowsById.size === 0) return []
    const seasons = yield* sqlite.read((db) =>
      seasonsByShow(
        db,
        [...rowsById].flatMap(([id, { meta }]) =>
          meta.kind === 'show' ? [id] : [],
        ),
      ),
    )
    const cards = yield* cardsWithPosters([...rowsById.keys()])
    const tiles: FilmTileMeta[] = []
    for (const id of ids) {
      const row = rowsById.get(id)
      if (row === undefined) continue
      const card = cards.get(id)
      tiles.push({
        id,
        ...shownNames(filmTitles(row.names, chosen, card?.titlePt)),
        poster: card?.poster?.replace('/w185/', '/w342/') ?? null,
        seasonCount: seasons.get(id) || null,
        ...row.meta,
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
  Sqlite | Environment | PlaceholderServices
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
            ...shownNames(header),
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
            ...(yield* titleSpan(db, id, row)),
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

// The covers of a few films, for a screen that shows them small (the home's latest Sessão, #271): the TMDB poster
// at w185, from the card lookup the Cartaz makes, which answers from the cache. No key, no answer or a failure is a
// film with no cover, never an error: the screen shows the tape's spine instead. The cards are asked side by side
// (`ON_DEMAND_CONCURRENCY`), as a cold cache waits on the network for each (#888).

export interface CoversRequest {
  /** IMDb ids. */
  readonly films: ReadonlyArray<string>
}

/** Each film's poster URL, or null, by IMDb id. */
export const filmCovers = (
  request: CoversRequest,
): Effect.Effect<Record<string, string | null>, never, Sqlite | Tmdb | Run> =>
  Effect.gen(function* () {
    const cards = yield* cardsWithPosters(request.films).pipe(
      Effect.orElseSucceed(
        () => new Map<string, { readonly poster: string | null }>(),
      ),
    )
    return Object.fromEntries(
      request.films.map((id) => [id, cards.get(id)?.poster ?? null]),
    )
  })

export interface PeoplePhotosRequest {
  /** Wikidata ids. */
  readonly people: ReadonlyArray<string>
}

const ACTORS = `SELECT item, min(imdb) AS imdb FROM atores_imdb
  WHERE item IN (SELECT value FROM json_each(?1)) GROUP BY item`

/** Each person's photo URL, or null, by Wikidata id (#3194): looked up as
 * the page of her name does, and never an error. */
export const peoplePhotos = ({
  people,
}: PeoplePhotosRequest): Effect.Effect<
  Record<string, string | null>,
  never,
  Sqlite | Tmdb | Run
> =>
  Effect.gen(function* () {
    const rows = yield* (yield* Sqlite)
      .read((db) => db.all(ACTORS, JSON.stringify(people)))
      .pipe(Effect.orElseSucceed(() => []))
    const imdb = new Map(
      rows.map((row) => [text(row, 'item'), text(row, 'imdb')]),
    )
    const tmdb = yield* Tmdb
    const photos = yield* Effect.forEach(
      people,
      (wikidata) =>
        Effect.map(
          tmdb
            .personPhoto({ imdb: imdb.get(wikidata) ?? null, wikidata })
            .pipe(Effect.orElseSucceed(() => null)),
          (photo) => [wikidata, photo] as const,
        ),
      { concurrency: ON_DEMAND_CONCURRENCY },
    )
    return Object.fromEntries(photos)
  })

// What a screen shows so a Pessoa knows a film before she rates it (#274): the Catalog's year, runtime and
// directors, the titles by the display rule of `title.ts`, and from one TMDB lookup in pt-BR the poster, the
// Portuguese title and the synopsis. Without a key or on a failure those three are null and the source warns once,
// as on the Cartaz's card header.

export interface FilmCardRequest {
  /** The film's Catalog id (tt...). */
  readonly film: string
}

export interface FilmCard extends TitleSpan, SecondTitle {
  readonly id: string
  /** The Brazilian title, else TMDB's pt-BR one, else the original
   * (`catalog/title.ts`). */
  readonly title: string
  /** The original title when it differs from `title`. */
  readonly originalTitle: string | null
  readonly year: number | null
  /** In minutes. */
  readonly runtime: number | null
  /** The directors' labels, in name order. */
  readonly directors: ReadonlyArray<string>
  /** The poster's URL. */
  readonly poster: string | null
  /** TMDB's synopsis, whole: the screen clamps it. */
  readonly synopsis: string | null
  /** TMDB's notice, when anything came from it. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

const catalogCard = (db: Connection, film: string) =>
  Effect.gen(function* () {
    const row = yield* db.get(
      `SELECT id, ano, duracao_min, votos, ${titleColumnsSql('filmes')}, ${titleKindSql('filmes')} FROM filmes WHERE id = ?`,
      film,
    )
    if (row === undefined) return undefined
    const directors = yield* db.all(
      `SELECT e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
       WHERE a.filme_id = ? AND a.predicado = 'diretor' ORDER BY e.rotulo, e.id`,
      film,
    )
    return {
      id: text(row, 'id'),
      belowFloor: belowVoteFloor(num(row, 'votos')),
      names: namesOfRow(row),
      chosen: yield* db.titleNames,
      year: numOrNull(row, 'ano'),
      runtime: numOrNull(row, 'duracao_min'),
      directors: directors.map((d) => text(d, 'rotulo')),
      ...(yield* titleSpan(db, film, titleKindOf(row))),
    }
  })

const cardFromSheet = (
  card: Pick<FilmCard, 'runtime' | 'directors'>,
  movie: TmdbMovie,
) => ({
  runtime: card.runtime ?? movie.runtime,
  directors: card.directors.length ? card.directors : movie.directors,
})

const hasCardData = (card: Card) =>
  card.poster !== null || card.titlePt !== null || card.overview !== null

/** TMDB's poster of the card; a Título acrescentado TMDB does not find keeps
 * the poster it joined with. */
const cardPoster = (card: Card, film: string, belowFloor: boolean) =>
  card.poster !== null || !belowFloor
    ? Effect.succeed(card.poster)
    : addedPoster(film)

/** The film's card. Fails `unknown_target` on an id out of the Catalog. */
export const filmCard = (
  request: FilmCardRequest,
): Effect.Effect<
  FilmCard,
  EngineError | SqliteError,
  Sqlite | Environment | PlaceholderServices
> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const found = yield* sqlite.read((db) => catalogCard(db, request.film))
    if (found === undefined)
      return yield* engineError(
        'unknown_target',
        `${request.film} não está no Catálogo`,
      )
    const tmdb = yield* Tmdb
    const card = yield* titleCard(found.id)
    const { names, chosen, belowFloor, ...rest } = found
    const movie = belowFloor ? yield* tmdb.detailsByImdbId(found.id) : null
    const fromTmdb = movie !== null || hasCardData(card)
    return {
      ...rest,
      ...(movie ? cardFromSheet(rest, movie) : {}),
      ...filmTitles(names, chosen, card.titlePt),
      poster: yield* cardPoster(card, found.id, belowFloor),
      synopsis: card.overview ?? movie?.overviewPt ?? null,
      attributions: fromTmdb ? [TMDB_ATTRIBUTION] : [],
    }
  })

// What the title page (#529) adds for a Série de TV: its seasons with their episodes, in watching order (seasons
// from 1, numbered: the episodes a Pessoa marks up to, #520), and the viewer's place in it. Specials (season 0) and
// unnumbered episodes are left out, as in the Progresso.

/** An episode as the page lists it. */
export interface PageEpisode extends NumberedEpisode {
  readonly ambiguous?: true
  readonly year: number | null
  /** In minutes. */
  readonly runtime: number | null
}

export interface ShowSeason {
  readonly number: number
  readonly episodes: ReadonlyArray<PageEpisode>
}

/** The viewer's place in a show. */
export interface ShowPageProgress {
  readonly caughtUp?: boolean
  /** The episodes she watched, in watching order. */
  readonly skipFiller?: boolean
  readonly watched: ReadonlyArray<string>
  /** "T1E2": the furthest she watched; null before the first. */
  readonly last: string | null
  /** The one after it (T1E1 before the first); null when she finished. */
  readonly next: EpisodeJson | null
}

/** The seasons of show `id`, each with its episodes. */
const seasonsOf = (
  db: Connection,
  id: string,
  anime: boolean,
): Effect.Effect<ShowSeason[], SqliteError> =>
  Effect.gen(function* () {
    const ordered = yield* orderedEpisodes(db, id)
    const episodes = anime ? withAbsolute(ordered) : ordered
    const extra = new Map(
      (yield* db.all(
        `SELECT id, ano, duracao_min, count(*) OVER (PARTITION BY temporada, numero) AS copies
         FROM episodios WHERE serie_id = ?`,
        id,
      )).map((row) => [
        text(row, 'id'),
        {
          ...(row['copies'] !== 1 && { ambiguous: true as const }),
          year: numOrNull(row, 'ano'),
          runtime: numOrNull(row, 'duracao_min'),
        },
      ]),
    )
    const seasons = new Map<number, PageEpisode[]>()
    for (const episode of episodes) {
      const season = episode.season ?? 0
      seasons.set(season, [
        ...(seasons.get(season) ?? []),
        {
          ...episode,
          ...extra.get(episode.episode)!,
        },
      ])
    }
    return [...seasons].map(([number, list]) => ({ number, episodes: list }))
  })

/** Where `person` is in show `id`. */
const showPageProgress = (db: Connection, person: string, id: string) =>
  Effect.gen(function* () {
    const seen = new Set(
      (yield* db.all(
        'SELECT episodio_id FROM episodios_vistos WHERE pessoa = ? AND serie_id = shown_title(?)',
        person,
        id,
      )).flatMap((row) => db.releases().episodeIds(text(row, 'episodio_id'))),
    )
    const episodes = yield* orderedEpisodes(db, id)
    const at = episodes.findLastIndex((e) => seen.has(e.episode))
    const skipFiller = episodes.some((e) => e.episodeKind)
      ? !!(yield* readPersonBySlug(person)).audioProfile?.skipFiller?.includes(
          id,
        )
      : undefined
    const next =
      episodes.find((e, i) => followsEpisode(e, i, at, skipFiller)) ?? null
    const caughtUp = at >= 0 && !next && (yield* stillAiring([id])).has(id)
    return {
      ...(caughtUp && { caughtUp }),
      watched: episodes
        .filter((e) => seen.has(e.episode))
        .map((e) => e.episode),
      last: episodes[at]?.code ?? null,
      ...(skipFiller !== undefined && { skipFiller }),
      next,
    }
  })

/** What the page says of a title's kind: a show's last year and seasons;
 * a film has neither. */
const titleKindPart = (
  db: Connection,
  film: { readonly id: string } & TitleKindMark,
): Effect.Effect<
  {
    kind: 'film' | 'show'
    endYear: number | null
    seasons: ReadonlyArray<ShowSeason>
  },
  SqliteError
> =>
  film.kind === 'film'
    ? Effect.succeed({ kind: 'film', endYear: null, seasons: [] })
    : Effect.gen(function* () {
        const row = yield* db.get(
          'SELECT ano_fim FROM filmes WHERE id = ?',
          film.id,
        )
        return {
          kind: 'show',
          endYear: row === undefined ? null : numOrNull(row, 'ano_fim'),
          seasons: yield* seasonsOf(db, film.id, film.anime === true),
        }
      })

// The film page (#472): everything the Catálogo knows of one film, and, for whoever looks, her own Fatos on it and
// why she would like it. One type that the "more data" map (#453) extends with more fields.
//
// The public part is the Catálogo's (titles, year, runtime, IMDb, genres, credits, series, awards, curated lists)
// and TMDB's on demand (poster, synopsis, trailer). The viewer's part reads her Nota, Já visto, watchlist, Vetos
// and Declarados on the film, and runs the Pessoa signals of the Recomendação over a round with this film alone:
// the same Evidence and Nota prevista a Session would give it, with no Restrição, Veto or minimum rating, since the
// page is about the film, not a list.
//
// The map #453 adds the Ficha técnica (`details`, with the backdrop) and the critics' score (#570): OMDb is asked
// for this one film, through the same cache as a Recomendação's top 50.

export interface FilmPageRequest {
  readonly attendees?: readonly string[]
  /** The film's Catálogo id (tt...). */
  readonly id: string
  /** The logged-in Pessoa's slug; without it, the page has no `viewer`. */
  readonly viewer?: string
}

/** A director, writer or actor: the Wikidata item, for `/nome/<QID>`. */
export interface FilmPerson {
  readonly id: string
  readonly name: string
}

/** A film the page lists: of a film series or of a TMDB collection. */
export interface RelatedFilm extends SecondTitle {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

/** A film of a film series or of a TMDB collection, in release order. */
export interface SeriesFilm extends RelatedFilm {
  /** The page's own film. */
  readonly current: boolean
}

/** A film series (P179) the film is in, with every film of it in the
 * Catálogo, by release date. */
export interface FilmSeries {
  readonly id: string
  readonly name: string
  readonly films: ReadonlyArray<SeriesFilm>
}

interface FilmTmdbCollection {
  readonly name: string
  readonly films: ReadonlyArray<SeriesFilm>
}

/** A Fato of the viewer's on the film: when and from where. */
export interface ViewerFact {
  readonly date: string
  readonly source: string
}

/** A Declarado she wrote, or a tag or a review her Letterboxd brought. */
export type StatementKind = 'said' | 'tag' | 'review'

/** The Letterboxd import writes each tag as the Declarado "tag: <tag>". */
const TAG_PREFIX = 'tag: '

const statementOf = (row: Row) => {
  const said = text(row, 'texto')
  const imported = text(row, 'fato_id').startsWith(`${LETTERBOXD_KIND}:`)
  const kind: StatementKind = !imported
    ? 'said'
    : said.startsWith(TAG_PREFIX)
      ? 'tag'
      : 'review'
  return {
    id: text(row, 'fato_id'),
    text: kind === 'tag' ? said.slice(TAG_PREFIX.length) : said,
    kind,
    reaction: reactionFromDb(row['reacao']),
    date: text(row, 'data'),
    source: text(row, 'fonte'),
  }
}

/** One line of "Por que": an Evidence of the viewer's on the film. */
export interface FilmPageLine {
  readonly text: string
  readonly source: string | null
  /** It weighs against the film, as a Já visto does. */
  readonly against: boolean
  /** The Evidências of one elo, when the line groups them (#1535): "ver de
   * onde vem". */
  readonly details?: ReadonlyArray<LinkDetail>
}

/** A watch given in the app (#1742): its day, "o que achou", spoiler, "só eu" and "já tinha visto". */
export interface FilmPageWatch {
  /** `YYYY-MM-DD`; null when she does not remember. */
  readonly watched: string | null
  readonly text: string | null
  readonly spoiler: boolean
  readonly private: boolean
  readonly rewatch: boolean
}

/** Her app watch of the Nota `fact`, or null for one out of her file. */
const watchOf = (
  db: Connection,
  fact: string,
): Effect.Effect<FilmPageWatch | null, SqliteError> =>
  fact.startsWith('vistos:') || fact.startsWith('diario:')
    ? Effect.map(
        db.get(
          `SELECT n.assistida, w.writeup, w.spoiler, w.visibility, w.rewatched
             FROM notas n LEFT JOIN watch_notes w ON w.fato_id = n.fato_id
            WHERE n.fato_id = ?`,
          fact,
        ),
        (row) =>
          row === undefined
            ? null
            : {
                watched:
                  typeof row.assistida === 'string' ? row.assistida : null,
                text: typeof row.writeup === 'string' ? row.writeup : null,
                spoiler: row.spoiler === 1,
                private: row.visibility === 'private',
                rewatch: row.rewatched === 1,
              },
      )
    : Effect.succeed(null)

/** What the page shows the Pessoa who looks: her own Fatos on the film,
 * her Nota prevista and the Evidence behind it. */
export interface FilmPageViewer {
  /** The web offers episode comments to signed-in adults. */
  readonly episodeComments?: true
  readonly episodePlayback?: {
    interrupted?: string
    households: Record<string, string>
    profile: PlaybackProfile
  }
  readonly playbackFraction?: number
  /** Her Casas exist and none plays: no admin let them (#2610). */
  readonly playbackOff?: true
  /** She has still to accept the Termos de reprodução (#2611), which a play
   * asks for, here or on the TV she sends the title to (#4023). */
  readonly playbackTerms?: true
  readonly playbackPosition?: {
    household: string
    position: number
    profile: PlaybackProfile
  }
  readonly person: string
  /** Her current Nota, on the 1 to 10 scale of the Já vi. */
  readonly rating:
    | (ViewerFact & {
        /** The fato_id, which edits it in place when it is in her file
         * (#473). */
        readonly id: string
        readonly value: number
        readonly text: string
        /** What the watch says (#1742), when the Nota is one she gave in
         * the app; null for an import's, which cannot be edited. */
        readonly watch: FilmPageWatch | null
      })
    | null
  /** Her latest Já visto (a Nota is one too). */
  readonly seen: ViewerFact | null
  /** The Fontes of her Já vistos an import or a Sessão gave (#2029): while one is there, Não vi does not delete the
   * film's Já visto from here, and the page says where it came from. Empty when every Já visto of the film is hers. */
  readonly seenElsewhere: readonly string[]
  /** Her latest watchlist entry. */
  readonly watchlist: ViewerFact | null
  /** Her Vetos that take the film out: on the film itself, or on one of
   * its entities (a director, a genre). */
  readonly vetoes: ReadonlyArray<{
    /** The fato_id, which removes it (#473). */
    readonly id: string
    readonly text: string
    readonly target: string
    /** On the film itself, not on one of its entities. */
    readonly onFilm: boolean
  }>
  /** What she said of the film herself (#930): a Declarado she wrote
   * (`said`), or, from her Letterboxd, a tag she put on the film (`tag`,
   * the tag alone in `text`) or her review (`review`). */
  readonly statements: ReadonlyArray<
    ViewerFact & {
      readonly id: string
      readonly text: string
      readonly kind: StatementKind
      /** For or against the film; null on a Declarado that weighs neither
       * way (the misto of "Quer dizer por quê?", #1542, or the Reveria). */
      readonly reaction: StatementReaction | null
    }
  >
  /** Her Nota prevista, 1 to 10; null when her taste neighbours did not
   * rate the film. */
  readonly predicted: {
    readonly value: number
    readonly text: string
    readonly raters: number
    /** How sure it is, 0 to 1 (#1702). */
    readonly confidence: number
  } | null
  /** Her Evidence on the film, the strongest first, without her Já visto
   * (#930); empty: "sem fato". */
  readonly lines: ReadonlyArray<FilmPageLine>
  /** Of `lines`, the one the player shows (#2052): the first that says most
   * for the title; null when none is for it. */
  readonly topLine: string | null
  /** The same Evidence as she reads it (#3825): her own numbers, for the
   * title and against it, the one that counts most first. */
  readonly reasons: ReadonlyArray<Reason>
  /** Her place in a Série de TV (#529); null on a film. */
  readonly progress: ShowPageProgress | null
  /** Her Pausado or Larguei of a Série de TV, and since when (#4190); null
   * without one, and on a film. */
  readonly showState: Pick<StatedShow, 'state' | 'date'> | null
  /** Its page on each connected service that brought it to her (#4197). */
  readonly services?: ReadonlyArray<ServicePage>
}

/** The page of the same work under its other IMDb id. */
export interface OtherReleaseLink extends RelatedFilm {
  /** Whether the link leads to the entry shown. */
  readonly shown: boolean
}

/** A film or a Série de TV (#529): the page serves both. */
export interface FilmPage extends TitleKindMark, SecondTitle {
  readonly animeFacts?: AnimeFacts
  /** Per outside entry. A season's score is never the show's. */
  readonly animeScores?: readonly AnimeScore[]
  readonly aniList?: ReadonlyArray<AniListMedia>
  readonly id: string
  /** The year a show ended; null for a film or a show still running. */
  readonly endYear: number | null
  /** A show's seasons with their episodes; empty for a film. */
  readonly seasons: ReadonlyArray<ShowSeason>
  /** The seasons to come that are only a placeholder (#4950), out of `seasons`
   * and of every count: for a link to one of their Episódios. */
  readonly placeholders?: ReadonlyArray<ShowSeason>
  /** The Brazilian title (`titulo_br`), else TMDB's pt-BR title, else
   * the original. */
  readonly title: string
  /** The original title when its search key differs from `title`'s. */
  readonly originalTitle: string | null
  readonly year: number | null
  /** In minutes. */
  readonly runtime: number | null
  /** "1h52", or null. */
  readonly duration: string | null
  readonly imdbUrl: string
  readonly imdbRating: number | null
  /** "7,5", or null. */
  readonly imdbRatingText: string | null
  readonly votes: number
  /** "45 mil". */
  readonly votesText: string
  /** The IMDb genres in Portuguese. */
  readonly genres: ReadonlyArray<string>
  readonly directors: ReadonlyArray<FilmPerson>
  readonly writers: ReadonlyArray<FilmPerson>
  /** The top-billed first (the IMDb's 3 first acting credits), then the
   * rest by name. */
  readonly cast: ReadonlyArray<FilmPerson>
  readonly series: ReadonlyArray<FilmSeries>
  readonly tmdbCollection: FilmTmdbCollection | null
  /** The same work under its other IMDb id (#3377): the other release on the page of the entry shown, and the entry
   * shown on the page of the other release. Null for a work the IMDb lists once. */
  readonly otherRelease: OtherReleaseLink | null
  /** Won before nominated, each prize once. */
  readonly awards: ReadonlyArray<PageAward>
  readonly curatedLists: ReadonlyArray<PageList>
  /** The TMDB poster at w500, or null. */
  readonly poster: string | null
  /** TMDB's synopsis, whole, in Portuguese, else in English. */
  readonly synopsis: string | null
  readonly synopsisLanguage: 'pt' | 'en' | null
  /** The official trailer on YouTube, or null. */
  readonly trailer: string | null
  /** It has videos besides the trailer (#3838), which `otherVideos` gives. */
  readonly otherVideos?: true
  readonly watchOrder?: readonly WatchStep[]
  readonly animeThemes?: readonly AnimeTheme[]
  /** The Ficha técnica, with the backdrop (#570). */
  readonly details: FilmDetails
  /** The critics' scores from OMDb; empty without one or without the key. */
  readonly critics: ReadonlyArray<CriticsScore>
  /** TMDB's notice, when anything came from it. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
  readonly viewer: FilmPageViewer | null
}

type PageEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError,
  EngineServices | Run
>

const people = (
  db: Connection,
  id: string,
  predicate: string,
): Effect.Effect<FilmPerson[], SqliteError> =>
  Effect.map(
    db.all(
      `SELECT e.id, e.rotulo FROM arestas a JOIN entidades e ON e.id = a.entidade_id
        WHERE a.filme_id = ? AND a.predicado = ?
        GROUP BY e.id ORDER BY e.rotulo, e.id`,
      id,
      predicate,
    ),
    (rows) => rows.map((r) => ({ id: text(r, 'id'), name: text(r, 'rotulo') })),
  )

/** The top-billed first, in billing order, then the rest by name. */
const cast = (
  db: Connection,
  id: string,
): Effect.Effect<FilmPerson[], SqliteError> =>
  Effect.map(
    db.all(
      `SELECT e.id, e.rotulo, min(c.ordem) AS ordem
         FROM arestas a JOIN entidades e ON e.id = a.entidade_id
         LEFT JOIN atores_imdb i ON i.item = e.id
         LEFT JOIN elenco_principal_imdb c ON c.filme_id = a.filme_id AND c.ator_imdb = i.imdb
        WHERE a.filme_id = ? AND a.predicado = 'elenco'
        GROUP BY e.id
        ORDER BY ordem IS NULL, ordem, e.rotulo, e.id`,
      id,
    ),
    (rows) => rows.map((r) => ({ id: text(r, 'id'), name: text(r, 'rotulo') })),
  )

const relatedFilm = (row: Row): RelatedFilm => ({
  id: text(row, 'id'),
  title: text(row, 'titulo'),
  ...secondOf(row),
  year: numOrNull(row, 'ano'),
})

const tmdbCollectionOf = Effect.fnUntraced(function* (
  db: Connection,
  id: string,
) {
  const rows = yield* db.all(
    `SELECT a.nome, f.id, ${titlesSql('f')}, f.ano
       FROM colecoes_tmdb a
       JOIN colecoes_tmdb b ON b.colecao_id = a.colecao_id
       JOIN filmes f ON f.id = b.filme_id
      WHERE a.filme_id = ? AND ${isShownSql('f.id')}
      ORDER BY coalesce((SELECT min(r.data) FROM estreias r WHERE r.filme_id = f.id), CAST(f.ano AS TEXT)) NULLS LAST,
               f.id`,
    id,
  )
  const own = db.releases().shown(id)
  const films = rows.map((row): SeriesFilm => {
    const film = relatedFilm(row)
    return { ...film, current: film.id === own }
  })
  // Alone in it, the film goes with nothing.
  return films.some(({ current }) => !current)
    ? { name: text(rows[0]!, 'nome'), films }
    : null
})

/** The film series of the film, each with its films by release date. A
 * franchise counts too: the page tells, it does not order a Session. */
const series = (
  db: Connection,
  id: string,
): Effect.Effect<FilmSeries[], SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT s.id AS serie, s.rotulo AS nome, f.id, ${titlesSql('f')}, f.ano
         FROM arestas a
         JOIN entidades s ON s.id = a.entidade_id
         JOIN arestas b ON b.entidade_id = a.entidade_id AND b.predicado = 'serie'
         JOIN filmes f ON f.id = b.filme_id
         LEFT JOIN estreias r ON r.filme_id = f.id
        WHERE a.filme_id = ? AND a.predicado = 'serie'
          AND a.entidade_id IN (SELECT item FROM series_de_filmes)
          AND ${isShownSql('f.id')}
        GROUP BY s.id, f.id
        ORDER BY s.rotulo, s.id, coalesce(r.data, CAST(f.ano AS TEXT)) IS NULL,
                 coalesce(r.data, CAST(f.ano AS TEXT)), f.id`,
      id,
    )
    const out = new Map<string, FilmSeries & { films: SeriesFilm[] }>()
    for (const row of rows) {
      const key = text(row, 'serie')
      const entry = out.get(key) ?? {
        id: key,
        name: text(row, 'nome'),
        films: [],
      }
      entry.films.push({
        ...relatedFilm(row),
        current: text(row, 'id') === db.releases().shown(id),
      })
      out.set(key, entry)
    }
    return [...out.values()]
  })

/** The work's other id in the Catálogo; null when the IMDb lists it once. */
const otherReleaseOf = Effect.fnUntraced(function* (
  db: Connection,
  id: string,
) {
  const other = db
    .releases()
    .idsOf(id)
    .find((one) => one !== id)
  if (other === undefined) return null
  const row = yield* db.get(
    `SELECT f.id, ${titlesSql('f')}, f.ano FROM filmes f
      WHERE f.id = ?`,
    other,
  )
  return row === undefined
    ? null
    : { ...relatedFilm(row), shown: db.releases().shown(other) === other }
})

const strongestFirst = (weights: Weights) => (a: Evidence, b: Evidence) =>
  compareTuple(
    [-Math.abs(contribution(a, weights)), a.factId ?? ''],
    [-Math.abs(contribution(b, weights)), b.factId ?? ''],
  )

/** The round the Recomendação would have with `candidates` and nothing asked. */
export const roundOf = (
  db: Connection,
  candidates: ReadonlyMap<string, Candidate>,
  attendees: ReadonlyArray<string>,
): PageEffect<Round> =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const run = yield* Run
    const scales = new Map<string, RatingScale>()
    for (const p of attendees)
      scales.set(p, yield* readRatingScale(db, p, weights))
    return {
      db,
      weights,
      today: run.today,
      candidates,
      attendees,
      moods: [],
      // The default Painel: the page speaks of the film, not of a request.
      panel: (yield* resolvePanel(undefined)).values,
      tags: [],
      scales,
      // A genre's words as a Session says them (#1086): never in English.
      genreLabel: yield* genreLabels,
      keywordLabel: yield* keywordLabels,
    }
  })

const latest = (
  db: Connection,
  sql: string,
  ...params: string[]
): Effect.Effect<ViewerFact | null, SqliteError> =>
  Effect.map(db.get(sql, ...params), (row) =>
    row === undefined
      ? null
      : { date: text(row, 'data'), source: text(row, 'fonte') },
  )

/** Her part of the page before the titles in the pictures of its reasons have
 * their names. */
type ReadViewer = Omit<FilmPageViewer, 'reasons'> & {
  readonly reasons: ReadonlyArray<PicturedReason>
}

/** What `person` said and did about the film of `round`, with her place in the episodes of `page`. */
const viewerOf = (
  db: Connection,
  round: Round,
  person: string,
  page: string,
): PageEffect<ReadViewer> =>
  Effect.gen(function* () {
    const [film] = round.candidates.keys()
    const id = film!
    const rating = yield* db.get(
      `SELECT fato_id, nota, data, fonte FROM notas_vigentes
        WHERE pessoa = ? AND filme_id = ? AND tipo = 'nota'`,
      person,
      id,
    )
    const seen = yield* latest(
      db,
      `SELECT data, fonte FROM ja_vistos WHERE pessoa = ? AND filme_id = ?
        ORDER BY data DESC, fato_id LIMIT 1`,
      person,
      id,
    )
    const watchlist = yield* latest(
      db,
      `SELECT data, fonte FROM watchlist WHERE pessoa = ? AND filme_id = ?
        ORDER BY data DESC, fato_id LIMIT 1`,
      person,
      id,
    )
    const vetoes = yield* db.all(
      `SELECT fato_id, texto, rotulo, alvo FROM vetos
        WHERE pessoa = ?1 AND (alvo = ?2 OR alvo IN (
          SELECT entidade_id FROM arestas WHERE filme_id = ?2
          UNION SELECT 'tmdb-' || tipo || '-' || tmdb_id
            FROM creditos_tmdb WHERE filme_id = ?2
          UNION SELECT 'tmdb-' || i.tipo || '-' || i.tmdb_id
            FROM arestas a JOIN itens_tmdb i ON i.item = a.entidade_id
           WHERE a.filme_id = ?2))
        ORDER BY data, fato_id`,
      person,
      id,
    )
    const statements = yield* db.all(
      `SELECT fato_id, texto, data, fonte, reacao FROM declarados
        WHERE pessoa = ? AND alvo = ? ORDER BY data, fato_id`,
      person,
      id,
    )
    const evidence: Evidence[] = []
    for (const signal of SIGNALS)
      if (signal.forPerson)
        evidence.push(...(yield* signal.forPerson(round, person)))
    const onFilm = evidence.filter((e) => e.filmId === id)
    const prediction = (yield* predictRatings(round, person)).get(id)
    const ten = rating === undefined ? null : num(rating, 'nota') * 2
    const kind = round.candidates.get(id)?.kind
    const mark =
      kind === 'show'
        ? stateOf(db.releases(), yield* readShowStates(person), id)
        : undefined
    // Her Já visto is in her facts above the lines (#930): as a line, it
    // opened the list as what weighs most against the film.
    const ruled = mergeGenres(
      groupByLink(
        onFilm
          .filter((e) => e.shown && !e.seen)
          .sort(strongestFirst(round.weights))
          .map((e) => ({
            strength: e.strength,
            text: e.text,
            source: e.source,
            against: contribution(e, round.weights) < 0,
          })),
      ),
    )
    return {
      person,
      showState: mark ? { state: mark.state, date: mark.date } : null,
      services: yield* servicePages(db, person, id),
      progress:
        kind === 'show' ? yield* showPageProgress(db, person, page) : null,
      rating:
        rating === undefined || ten === null
          ? null
          : {
              id: text(rating, 'fato_id'),
              value: ten,
              text: formatRating(ten),
              date: text(rating, 'data'),
              source: text(rating, 'fonte'),
              watch: yield* watchOf(db, text(rating, 'fato_id')),
            },
      seen,
      seenElsewhere: yield* seenElsewhere(db, person, id),
      watchlist,
      vetoes: vetoes.map((v) => ({
        id: text(v, 'fato_id'),
        text: text(v, 'texto'),
        target: text(v, 'rotulo'),
        onFilm: text(v, 'alvo') === id,
      })),
      statements: statements.map(statementOf),
      predicted:
        prediction === undefined
          ? null
          : {
              value: pyRound(prediction.value, 2),
              text: imdbRatingLabel(prediction.value),
              raters: prediction.raters,
              confidence: predictionConfidence(
                prediction,
                round.weights.prediction_confidence,
              ).confidence,
            },
      lines: ruled.map(ungraded),
      topLine: topLineOf(ruled),
      reasons: reasonsOf(onFilm, round.weights),
    }
  })

/** A line with its Força, which orders the lines and stays in the engine
 * (#3829). */
type RuledLine = FilmPageLine & { readonly strength: Strength }

const ungraded = (ruled: RuledLine): FilmPageLine => {
  const { strength: _, ...line } = ruled
  return line
}

const topLineOf = (lines: ReadonlyArray<RuledLine>): string | null => {
  const [top] = lines
    .filter((line) => !line.against)
    .sort(
      (a, b) => STRENGTHS.indexOf(b.strength) - STRENGTHS.indexOf(a.strength),
    )
  return top?.text ?? null
}

/** A genre's metadado agregado: "do gênero drama, como 12 filmes a que deu
 * nota alta: A (2001), B (2003) e C (2010)". */
const GENRE_LINE =
  /^do gênero (.+?), como \d+ (filmes?|séries?|títulos?) a que deu nota alta(?:: |, entre eles )(.+)$/u

const PLURAL: Readonly<Record<string, string>> = {
  filme: 'filmes',
  série: 'séries',
  título: 'títulos',
}

/** The genre lines as one, where the strongest of them stood (#1086):
 * "dos gêneros drama, crime e noir, como filmes a que deu nota alta: A
 * (2001), B (2003) e C (2010)", with the strongest one's Força, Fonte and
 * films. A person with many Notas had one line per genre, and they buried
 * the director and the writing. Only the page merges them: the Evidence a
 * Session records stays one per genre. */
const mergeGenres = (
  lines: ReadonlyArray<RuledLine>,
): ReadonlyArray<RuledLine> => {
  const genres = lines.flatMap((line) => {
    const match = line.against ? null : GENRE_LINE.exec(line.text)
    return match
      ? [{ line, label: match[1]!, noun: match[2]!, films: match[3]! }]
      : []
  })
  const [strongest] = genres
  if (strongest === undefined || genres.length < 2) return lines
  const merged: RuledLine = {
    ...strongest.line,
    text: `dos gêneros ${listText(genres.map((g) => g.label))}, como ${PLURAL[strongest.noun] ?? strongest.noun} a que deu nota alta: ${strongest.films}`,
  }
  const absorbed = new Set(genres.map((g) => g.line))
  return lines.flatMap((line) =>
    line === strongest.line ? [merged] : absorbed.has(line) ? [] : [line],
  )
}

const pageFromSheet = (
  page: Pick<FilmPage, 'runtime' | 'genres' | 'synopsisLanguage'>,
  movie: TmdbMovie,
) => ({
  runtime: page.runtime ?? movie.runtime,
  ...(movie.overviewPt && page.synopsisLanguage !== 'pt'
    ? { synopsis: movie.overviewPt, synopsisLanguage: 'pt' as const }
    : {}),
  genres: page.genres.length ? page.genres : movie.genres,
})

/** The page of the Catálogo with its videos, synopsis and Ficha, asked
 * together: each waits only for the id the header already found. */
const withSources = Effect.fnUntraced(function* (
  found: Effect.Success<ReturnType<typeof catalogPage>>,
) {
  const [videos, synopsis, [entry]] = yield* Effect.all(
    [
      videosPart(found.id),
      (yield* Tmdb).synopsis(found.id),
      detailsAndTmdbSheets({ films: [found.id] }),
    ],
    { concurrency: 'unbounded' },
  )
  const page = {
    ...found,
    ...videos,
    synopsis: synopsis?.text ?? null,
    synopsisLanguage: synopsis?.language ?? null,
    attributions:
      synopsis !== null || videos.trailer !== null
        ? [TMDB_ATTRIBUTION]
        : found.attributions,
  }
  return { page, details: entry!.details, movie: entry!.sheet }
})

/** The page of film `id`. Fails `unknown_target` on an id out of the
 * Catálogo. Without a TMDB key, poster, Portuguese title, synopsis and
 * trailer are null and the source warns once. */
const computeFilmPage = (request: FilmPageRequest): PageEffect<FilmPage> =>
  Effect.gen(function* () {
    const { page, details, movie } = yield* withSources(
      yield* catalogPage(request),
    )
    const { animeThemes } = yield* Environment
    const themes =
      page.anime && animeThemes
        ? yield* animeThemesOf(page, request.attendees)
        : {}
    const { viewer } = page
    return {
      ...page,
      ...themes,
      ...(page.anime ? yield* watchOrderOf(page) : {}),
      viewer: viewer && {
        ...viewer,
        reasons: yield* withPictures(viewer.reasons),
      },
      details,
      ...(movie ? pageFromSheet(page, movie) : {}),
      duration: details.runtime,
      // `filmPage` reads them each time: a kept page would keep the lack of one.
      critics: [],
      attributions:
        page.attributions.length > 0 ? page.attributions : details.attributions,
    }
  })

/** The film's year, runtime, rating and votes, as the page says them. */
const numbersOf = (film: Candidate) => ({
  year: film.year,
  runtime: film.runtimeMinutes,
  duration: film.runtimeMinutes ? sessionDuration(film.runtimeMinutes) : null,
  imdbRating: film.imdbRating,
  imdbRatingText:
    film.imdbRating === null ? null : imdbRatingLabel(film.imdbRating),
  votes: film.votes,
  votesText: votesText(film.votes),
})

/** The trailer, and whether TMDB has other videos (#3838). */
const videosPart = (film: string) =>
  Effect.gen(function* () {
    const { trailer, others } = yield* (yield* Tmdb).videos(film)
    return {
      trailer,
      ...(others.length > 0 && { otherVideos: true as const }),
    }
  })

const catalogPage = (
  request: FilmPageRequest,
): PageEffect<
  Omit<
    FilmPage,
    | 'details'
    | 'critics'
    | 'viewer'
    | 'trailer'
    | 'otherVideos'
    | 'synopsis'
    | 'synopsisLanguage'
  > & {
    readonly viewer: ReadViewer | null
  }
> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const film = yield* catalogFilm(db, request.id)
        if (film === undefined)
          return yield* engineError(
            'unknown_target',
            `${request.id} não está no Catálogo`,
          )
        const header = yield* filmHeader(db, film)
        const names = yield* db.titleNames
        // Her marks and what they say of the work are the entry shown's; the episodes are this page's.
        const shown =
          (yield* catalogFilm(db, db.releases().shown(film.id))) ?? film
        const round = yield* roundOf(
          db,
          new Map([[shown.id, shown]]),
          request.viewer === undefined ? [] : [request.viewer],
        )
        const tmdbCollection = yield* tmdbCollectionOf(db, film.id)
        const fromTmdb =
          header.poster !== null ||
          header.title !== namesFor(film, names).title ||
          tmdbCollection !== null
        const kind = yield* titleKindPart(db, film)
        const viewer =
          request.viewer === undefined
            ? null
            : yield* viewerOf(db, round, request.viewer, film.id)
        const visible =
          film.kind === 'show' && viewer
            ? yield* episodeVisibility(
                db,
                [film.id],
                request.attendees ? { attendees: request.attendees } : viewer,
              )
            : undefined
        return {
          id: film.id,
          ...kind,
          seasons: visible
            ? kind.seasons.map((season) => ({
                ...season,
                episodes: season.episodes.map(visible),
              }))
            : kind.seasons,
          ...animeOf(film),
          ...shownNames(header),
          originalTitle: header.originalTitle,
          ...numbersOf(film),
          imdbUrl: header.imdbUrl,
          genres: header.genres,
          directors: yield* people(db, film.id, 'diretor'),
          writers: yield* people(db, film.id, 'roteiro'),
          cast: yield* cast(db, film.id),
          series: yield* series(db, film.id),
          tmdbCollection,
          otherRelease: yield* otherReleaseOf(db, film.id),
          awards: (yield* filmAwards(round)).map(({ award }) => award),
          curatedLists: yield* curatedLists(db, shown.id),
          poster: header.poster?.replace('/w185/', '/w500/') ?? null,
          attributions: fromTmdb ? [TMDB_ATTRIBUTION] : [],
          viewer:
            visible && viewer?.progress?.next
              ? {
                  ...viewer,
                  progress: {
                    ...viewer.progress,
                    next: visible(viewer.progress.next),
                  },
                }
              : viewer,
        }
      }),
    )
  })

/** The page of an anime with what its sources told since. */
const withAnimeFacts = Effect.fnUntraced(function* (page: FilmPage) {
  if (!page.anime) return page
  const facts = yield* animeFacts(page.id)
  const aniList = yield* aniListOf(page.id)
  const scores = yield* animeScoresOf(page, aniList)
  return {
    ...page,
    ...(facts && { animeFacts: facts }),
    ...(aniList.length && { aniList }),
    ...(scores.length ? { animeScores: scores } : {}),
  }
})

/** The seasons with the day each episode airs. */
const datedSeasons = Effect.fnUntraced(function* ({ id, seasons }: FilmPage) {
  const dated = yield* episodeAirDates(
    id,
    seasons.map((s) => s.number),
  )
  return seasons.map((season) => ({
    ...season,
    episodes: season.episodes.map(dated),
  }))
})

/** `page` with the seasons of `hidden` apart. Her next Episódio is none when
 * it would be one of them: they are the last ones, and she is up to date with
 * a show still on the air, as `progressNow` says. */
const withoutPlaceholders = Effect.fnUntraced(function* (
  page: FilmPage,
  hidden: ReadonlySet<string>,
) {
  const isHidden = ({ episodes }: ShowSeason) =>
    episodes.some(({ episode }) => hidden.has(episode))
  const { viewer } = page
  const { progress } = viewer ?? {}
  const none = progress?.next && hidden.has(progress.next.episode)
  const caughtUp =
    none &&
    progress.last !== null &&
    (yield* stillAiring([page.id])).has(page.id)
  return {
    ...page,
    seasons: page.seasons.filter((season) => !isHidden(season)),
    placeholders: page.seasons.filter(isHidden),
    viewer:
      viewer && none
        ? {
            ...viewer,
            progress: {
              ...progress,
              ...(caughtUp && { caughtUp }),
              next: null,
            },
          }
        : viewer,
  } satisfies FilmPage
})

/** The page of a film, from the cache of results when the data did not
 * change (#890). Fails as `computeFilmPage`; a page that warned (no TMDB
 * key, a source down) is never kept. */
export const filmPage = (request: FilmPageRequest): PageEffect<FilmPage> =>
  Effect.gen(function* () {
    const kept = yield* cachedWithAiring(
      'filmPage',
      request,
      {
        perViewer: true,
        scope: {
          viewer: true,
          social: true,
          sessions: true,
          people: request.attendees,
        },
      },
      computeFilmPage(request),
    )
    const page = {
      ...kept,
      critics: yield* criticsScores(kept.id, request.viewer !== undefined),
    }
    // What the background reads keep may be newer than this page.
    const told = yield* withAnimeFacts(page)
    if (!page.seasons.length) return told
    const hidden = yield* (yield* Sqlite).read((db) =>
      placeholdersIn(
        db,
        new Map([
          [page.id, seasonsIn(page.seasons.flatMap((s) => s.episodes))],
        ]),
        request.viewer === undefined ? [] : [request.viewer],
      ),
    )
    const dated = { ...told, seasons: yield* datedSeasons(page) }
    return hidden.size === 0 ? dated : yield* withoutPlaceholders(dated, hidden)
  })

export const watchOrder = Effect.fnUntraced(function* (id: string) {
  const viewer = yield* Owner
  const page = yield* filmPage({ id, viewer: viewer ?? undefined })
  return { watchOrder: page.watchOrder ?? [] }
})

/** A warning from any part covers the whole tag, even after a reveal. */
export function animeTagsOf(entries: readonly AniListMedia[]) {
  const tags = new Map<string, AniListTag>()
  for (const entry of entries) {
    for (const tag of entry.tags) {
      const previous = tags.get(tag.tag)
      tags.set(
        tag.tag,
        previous
          ? {
              ...tag,
              rank: Math.max(tag.rank, previous.rank),
              spoiler: previous.spoiler || tag.spoiler,
            }
          : tag,
      )
    }
  }
  return [...tags.values()]
}

/** The ClassInd badge in words: "Livre", "14 anos". */
const ageRatingText = (rating: FilmDetails['ageRating']) =>
  rating === null ? null : rating === 'L' ? 'Livre' : `${rating} anos`

const names = (list: ReadonlyArray<{ readonly name: string }>) =>
  list.map((e) => e.name).join(', ')

/** "Brasil, 2002 · 2h10 · 16 anos · Direção: ... · Elenco: ...", each
 * part only when the Ficha has it. */
const summary = (
  details: Omit<FilmDetails, 'attributions'>,
  year: number | null,
): string => {
  const origin = [names(details.countries), year === null ? '' : `${year}`]
    .filter(Boolean)
    .join(', ')
  const { director } = details.crew
  return [
    origin,
    details.runtime,
    ageRatingText(details.ageRating),
    director.length > 0 && `Direção: ${names(director)}`,
    details.cast.length > 0 && `Elenco: ${names(details.cast.slice(0, 3))}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Each source's notice once, from every Ficha that used it. */
const attributionsOf = (fichas: ReadonlyArray<FilmDetails>) => {
  const bySource = new Map<string, Attribution>()
  for (const ficha of fichas)
    for (const notice of ficha.attributions) bySource.set(notice.source, notice)
  return [...bySource.values()]
}

/** The Catálogo's title and year of a film the Ficha already found. */
const titleOf = (film: string) =>
  Effect.map(
    searchCatalog({ query: film, kinds: ['film'], limit: 1 }),
    ({ films: [found] }) => ({
      title: found?.title ?? null,
      year: found?.year ?? null,
    }),
  )

export const filmDetailsWithFacts = Effect.fnUntraced(function* (
  films: readonly string[],
  spoilers = false,
) {
  const fichas = yield* filmDetails({ films })
  const withText = yield* Effect.forEach(fichas, (ficha) =>
    Effect.gen(function* () {
      const { title, year } = yield* titleOf(ficha.id)
      const facts = yield* animeFacts(ficha.id)
      const tags = facts ? animeTagsOf(yield* aniListOf(ficha.id)) : []
      const { attributions: _, pictures: _pictures, ...details } = ficha
      const hidden = new Set(
        tags.filter((t) => t.spoiler && !spoilers).map((t) => t.tag),
      )
      return {
        ...details,
        title,
        year,
        ...(facts && { animeFacts: facts }),
        ...(tags.length && {
          tags: details.tags.filter((t) => !hidden.has(t.tag)),
          animeTags: tags.filter((t) => !hidden.has(t.tag)),
        }),
        text: summary(details, year),
      }
    }),
  )
  return { films: withText, attributions: attributionsOf(fichas) }
})

// The name page (#474): the films in the Catálogo of anyone a title's page names, one list per role, newest first.
// Wikidata's roles and TMDB's credits together (#3819, ADR 0022): someone only TMDB knows has her page too, by TMDB's
// id, and it is the Catálogo's own page of her once an id says who she is. For whoever looks, her Nota and Já visto on each film, and her elo weight of Como o
// app escolhe on the name's roles (#1300) and what she said of the name, read only. Since #1536, the person's
// photo, birth and first lines of her biography from TMDB, which are not Fatos.

/** The whole biography, as `nameBiography` gives it (#3837). */
export type NameBiography = Biography

/** What TMDB says of the name (#1536), with the first lines of her
 * biography alone. */
export interface NamePerson extends Omit<TmdbPerson, 'biography'> {
  readonly biography: {
    readonly text: string
    readonly language: Biography['language']
    /** Whether `text` leaves some of it out: `nameBiography` has it. */
    readonly more: boolean
  } | null
}

export interface NamePageRequest {
  /** The name's Wikidata id (Q...), or TMDB's (`tmdb-person-7`). */
  readonly id: string
  /** The logged-in Pessoa's slug; without it, the page has no `viewer`. */
  readonly viewer?: string
}

/** The roles a name has on a film, in the page's order. */
export const NAME_ROLES = [
  'director',
  'writer',
  'cast',
  'cinematography',
  'producer',
  'originalAuthor',
  'editor',
  'casting',
  'productionDesigner',
  'costumeDesigner',
  // Any other job of TMDB's crew.
  'crew',
  // The last one (#3913).
  'music',
] as const
export type NameRole = (typeof NAME_ROLES)[number]

/** `predicado` of `arestas` of each role Wikidata has. Those not in `LINK_PREDICATE` are only here: it feeds the Elo and
 * the Recomendação, which do not count composers (#3913). */
const ROLE_PREDICATE: Readonly<Partial<Record<NameRole, string>>> = {
  director: LINK_PREDICATE.director,
  writer: LINK_PREDICATE.writer,
  cast: LINK_PREDICATE.cast,
  cinematography: LINK_PREDICATE.cinematography,
  producer: LINK_PREDICATE.producer,
  editor: 'montador',
  music: 'musica',
  productionDesigner: 'diretor_de_arte',
  costumeDesigner: 'figurinista',
}

/** One film of the name, in one role. */
export interface NameFilm extends TitleKindMark, SecondTitle {
  readonly id: string
  /** The Brazilian title (`titulo_br`), else the original. */
  readonly title: string
  /** The original title when its search key differs from `title`'s. */
  readonly originalTitle: string | null
  readonly year: number | null
  readonly imdbRating: number | null
  /** "7,5", or null. */
  readonly imdbRatingText: string | null
  readonly votes: number
  /** "45 mil". */
  readonly votesText: string
  /** In the cast, her place among the IMDb's 3 first acting credits (1 to
   * 3); null out of them and in any other role. */
  readonly billing: number | null
  /** The viewer's Nota (1 to 10) and Já visto on the film. */
  readonly viewer: {
    readonly rating: number | null
    readonly seen: boolean
  } | null
}

export interface NameRoleFilms {
  readonly role: NameRole
  /** Newest first; films without a year last. */
  readonly films: ReadonlyArray<NameFilm>
}

/** What the viewer set about the name: her elo weight on its roles, as a
 * factor of the default (only those off it; #1300), and her Declarados on
 * it. */
export interface NamePageViewer {
  readonly person: string
  readonly links: ReadonlyArray<{
    readonly role: NameRole
    /** Her weight over the default: 0 is Não conta, 0.5 Menos, 1.5 Mais. */
    readonly factor: number
  }>
  readonly statements: ReadonlyArray<{
    readonly text: string
    readonly date: string
    readonly source: string
  }>
}

export interface NamePage {
  /** The page's own id: the QID of someone the Catálogo has, also when the
   * request came by TMDB's id. */
  readonly id: string
  readonly name: string
  /** Only the roles the name has, in `NAME_ROLES` order. */
  readonly roles: ReadonlyArray<NameRoleFilms>
  /** Whether a Sessão "com fulano" takes this id: she has a role the
   * Restrição reads, or a stored credit of TMDB's (#3820). */
  readonly withPeople: boolean
  readonly viewer: NamePageViewer | null
  /** Her photo, birth and short biography from TMDB (#1536); null when
   * TMDB does not know her, has none of them, or is out. */
  readonly person: NamePerson | null
  /** TMDB's credit when `person` or a film came from it. */
  readonly attributions: ReadonlyArray<typeof TMDB_ATTRIBUTION>
}

/** The films of an entity, of TMDB's numbers (?3) and those read just now
 * (?4, pairs of role and film). */
const FILMS_SQL = `
  WITH credits AS (
    SELECT p.key AS role, a.filme_id AS film FROM arestas a
      JOIN json_each('${JSON.stringify(ROLE_PREDICATE)}') p ON p.value = a.predicado
     WHERE a.entidade_id = ?1
    UNION
    SELECT papel, filme_id FROM creditos_tmdb
     WHERE tipo = 'person' AND tmdb_id IN (SELECT value FROM json_each(?3))
    UNION
    SELECT value ->> 0, value ->> 1 FROM json_each(?4))
  SELECT a.role, f.id, ${titleColumnsSql('f')}, f.ano,
         f.nota_imdb, f.votos, min(c.ordem) AS ordem, ${titleKindSql('f')},
         (SELECT max(n.nota) FROM notas_vigentes n
           WHERE n.pessoa = ?2 AND n.filme_id = f.id AND n.tipo = 'nota') AS nota,
         EXISTS (SELECT 1 FROM ja_vistos v
           WHERE v.pessoa = ?2 AND v.filme_id = f.id) AS visto
    FROM credits a
    JOIN filmes f ON f.id = a.film
    LEFT JOIN atores_imdb i ON a.role = 'cast' AND i.item = ?1
    LEFT JOIN elenco_principal_imdb c ON c.filme_id = f.id AND c.ator_imdb = i.imdb
   WHERE ${isShownSql('f.id')}
   GROUP BY a.role, f.id
   ORDER BY f.ano IS NULL, f.ano DESC, f.votos DESC, f.id`

const filmOf = (row: Row, viewer: boolean, names: TitleNames): NameFilm => {
  const rating = numOrNull(row, 'nota_imdb')
  const nota = numOrNull(row, 'nota')
  return {
    id: text(row, 'id'),
    ...titlesOfRow(row, names),
    ...titleKindOf(row),
    year: numOrNull(row, 'ano'),
    imdbRating: rating,
    imdbRatingText: rating === null ? null : imdbRatingLabel(rating),
    votes: num(row, 'votos'),
    votesText: votesText(num(row, 'votos')),
    billing: numOrNull(row, 'ordem'),
    viewer: viewer
      ? {
          rating: nota === null ? null : nota * 2,
          seen: num(row, 'visto') === 1,
        }
      : null,
  }
}

const rolesOf = (
  rows: ReadonlyArray<Row>,
  viewer: boolean,
  names: TitleNames,
): NameRoleFilms[] =>
  NAME_ROLES.flatMap((role) => {
    const films = rows
      .filter((row) => text(row, 'role') === role)
      .map((row) => filmOf(row, viewer, names))
    return films.length === 0 ? [] : [{ role, films }]
  })

/** Her elo weights over the defaults, by elo: 1 is the default. Nothing
 * when her file is gone. */
const linkFactors = (
  person: string,
): Effect.Effect<ReadonlyMap<string, number>, never, Environment | DataStore> =>
  Effect.gen(function* () {
    const defaults = defaultValues((yield* Environment).weights)
    const found = yield* readPersonBySlug(person).pipe(
      Effect.orElseSucceed(() => null),
    )
    if (found === null) return new Map()
    const values = valuesOf(
      defaults,
      foldAdjustments(defaults, found.settings, found.adjustments),
    )
    return new Map(
      Object.entries(values.links).map(([link, weight]) => {
        const base = defaults.links[link] ?? 0
        return [link, base === 0 ? 1 : Math.round((weight / base) * 100) / 100]
      }),
    )
  })

const namePageViewerOf = (
  db: Connection,
  id: string,
  person: string,
  roles: ReadonlyArray<NameRoleFilms>,
  factors: ReadonlyMap<string, number>,
  tmdbIds: ReadonlyArray<number>,
): Effect.Effect<NamePageViewer, SqliteError> =>
  Effect.gen(function* () {
    const statements = yield* db.all(
      `SELECT texto, data, fonte FROM declarados
        WHERE pessoa = ? AND alvo IN (SELECT value FROM json_each(?))
        ORDER BY data, fato_id`,
      person,
      // What she said under TMDB's id too (#3820).
      JSON.stringify([id, ...tmdbIds.map((n) => `tmdb-person-${n}`)]),
    )
    return {
      person,
      links: roles.flatMap(({ role }) => {
        const factor = factors.get(role) ?? 1
        return factor === 1 ? [] : [{ role, factor }]
      }),
      statements: statements.map((s) => ({
        text: text(s, 'texto'),
        date: text(s, 'data'),
        source: text(s, 'fonte'),
      })),
    }
  })

/** Her nconst in the Catálogo, which TMDB finds her by. */
const nconstOf = (
  db: Connection,
  id: string,
): Effect.Effect<string | null, SqliteError> =>
  Effect.map(
    db.get(
      'SELECT imdb FROM atores_imdb WHERE item = ? ORDER BY imdb LIMIT 1',
      id,
    ),
    (row) => (row === undefined ? null : text(row, 'imdb')),
  )

const outOfCatalog = (id: string) =>
  engineError('unknown_target', `${id} não está no Catálogo`)

/** What the page shows of the person TMDB found; null with nothing. */
const namePersonOf = (found: TmdbPerson | null): NamePerson | null => {
  if (found === null) return null
  const { biography, ...rest } = found
  if (biography === null)
    return Object.values(rest).every((value) => value === null)
      ? null
      : { ...rest, biography }
  const lines = firstLines(biography)
  const more =
    biography.paragraphs.length > 1 || lines !== biography.paragraphs[0]
  return {
    ...rest,
    biography: { text: lines, language: biography.language, more },
  }
}

/** Whom a name's id stands for. */
interface KnownName {
  /** The QID; TMDB's id for someone the Catálogo does not have. */
  readonly id: string
  /** The Catálogo's name for her, else the one TMDB's credits have. */
  readonly name: string | undefined
  readonly imdb: string | null
  /** TMDB's numbers of her that the database has. */
  readonly tmdbIds: ReadonlyArray<number>
  /** `NamePage.withPeople`. */
  readonly withPeople: boolean
}

type Credited = ReadonlyArray<readonly [role: string, film: string]>

const filmsOf = (
  db: Connection,
  { id, tmdbIds }: Pick<KnownName, 'id' | 'tmdbIds'>,
  viewer = '',
  read: Credited = [],
) =>
  db.all(FILMS_SQL, id, viewer, JSON.stringify(tmdbIds), JSON.stringify(read))

/** Someone the Catálogo has: with a film in any of the roles, or whose
 * number on TMDB, which may list one, is known. */
const entityNamed = (db: Connection, id: string) =>
  Effect.gen(function* () {
    const entity = yield* db.get(
      `SELECT e.rotulo, ${TAKES_PERSON} AS com FROM entidades e WHERE e.id = ?`,
      id,
    )
    if (entity === undefined) return undefined
    const tmdbIds = yield* tmdbNumbersOf(db, 'person', id)
    const films = yield* filmsOf(db, { id, tmdbIds })
    if (films.length === 0 && tmdbIds.length === 0) return undefined
    const name: KnownName = {
      id,
      name: text(entity, 'rotulo'),
      imdb: yield* nconstOf(db, id),
      tmdbIds,
      withPeople: num(entity, 'com') === 1,
    }
    return name
  })

/** Whom of the Catálogo TMDB's entry is, by her IMDb id, then by her
 * Wikidata id; never by her name. */
const entityOf = (db: Connection, { imdb, wikidata }: TmdbPersonEntry) =>
  Effect.gen(function* () {
    const byImdb = yield* db.all(
      'SELECT item FROM atores_imdb WHERE imdb = ? ORDER BY item',
      imdb,
    )
    const items = [
      ...byImdb.map((row) => text(row, 'item')),
      ...(wikidata === null ? [] : [wikidata]),
    ]
    for (const item of items) {
      const found = yield* entityNamed(db, item)
      if (found !== undefined) return found
    }
    return undefined
  })

/** `nameOf` for a number of TMDB that Wikidata matches to nobody; `credited`
 * is the name the stored credits have for it. */
const nameOnTmdb = (id: string, tmdbId: number, credited: string | undefined) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const tmdb = yield* Tmdb
    const entry = yield* tmdb.person({
      tmdbId,
      credited: credited !== undefined,
    })
    const match =
      entry === null
        ? undefined
        : yield* sqlite.read((db) => entityOf(db, entry))
    if (match !== undefined) return { known: match, entry }
    if (entry?.adult === true) {
      // A credited one keeps the answer that says why she has no page.
      if (credited === undefined) yield* tmdb.forget('person', tmdbId)
      return yield* outOfCatalog(id)
    }
    return {
      known: {
        id,
        name: entry?.name ?? credited,
        imdb: null,
        tmdbIds: [tmdbId],
        withPeople: credited !== undefined,
      },
      entry,
    }
  })

/** Whom `id` stands for, and TMDB's entry of her, null when TMDB does not
 * know her or is out. Fails `unknown_target` on an id neither has. */
const nameOf = (id: string, voice?: string) =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const tmdb = yield* Tmdb
    const tmdbId = tmdbNumberOf('person', id)
    const { known, credited } = yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const item =
          tmdbId === undefined
            ? id
            : (yield* tmdbMatches(db, 'person', [tmdbId])).get(tmdbId)?.id
        return {
          known: item === undefined ? undefined : yield* entityNamed(db, item),
          credited:
            tmdbId === undefined
              ? undefined
              : yield* creditedName(db, 'person', tmdbId),
        }
      }),
    )
    if (known !== undefined) {
      const { id: wikidata, imdb } = known
      return { known, entry: yield* tmdb.person({ imdb, wikidata }) }
    }
    if (tmdbId === undefined && voice)
      return {
        known: { id, name: voice, imdb: null, tmdbIds: [], withPeople: false },
        entry: null,
      }
    if (tmdbId === undefined) return yield* outOfCatalog(id)
    return yield* nameOnTmdb(id, tmdbId, credited ?? voice)
  })

/** `nameOf` with what her titles are read by: TMDB's numbers of her and the
 * films its entry lists. */
const nameAndFilms = (asked: string) =>
  Effect.gen(function* () {
    const actor = (yield* voiceIndex).get(asked)
    const { known, entry } = yield* nameOf(asked, actor?.name)
    return {
      known,
      entry,
      listed: [
        ...(yield* creditedFilms(entry)),
        ...(actor?.titles ?? []).map((film) => ['cast', film] as const),
      ],
      tmdbIds: [...known.tmdbIds, ...(entry ? [entry.tmdbId] : [])],
    }
  })

/** Refuses `asked`, who has no title in the Catálogo; of someone only TMDB
 * knows, its large answer goes too. */
const withNoTitle = (
  asked: string,
  { known, entry }: { known: KnownName; entry: TmdbPersonEntry | null },
) =>
  Effect.gen(function* () {
    const tmdbId = tmdbNumberOf('person', known.id)
    if (tmdbId !== undefined && entry !== null)
      yield* (yield* Tmdb).forget('person', tmdbId)
    return yield* outOfCatalog(asked)
  })

/** The whole biography of the name `id` (#3837), which her page asks for on
 * "Ler mais"; null when TMDB has none or is out. Fails `unknown_target` on
 * an id with no film in the Catálogo in any of `NAME_ROLES`. */
export const nameBiography = ({
  id,
}: Pick<NamePageRequest, 'id'>): Effect.Effect<
  NameBiography | null,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore | Tmdb | Run | SourceCache
> =>
  Effect.gen(function* () {
    const found = yield* nameAndFilms(id)
    const { known, entry, listed, tmdbIds } = found
    const rows = yield* (yield* Sqlite).read((db) =>
      filmsOf(db, { id: known.id, tmdbIds }, undefined, listed),
    )
    if (!NAME_ROLES.some((role) => rows.some((row) => row['role'] === role)))
      return yield* withNoTitle(id, found)
    return entry?.person.biography ?? null
  })

/** The films TMDB's entry lists that the Catálogo has. */
const creditedFilms = (entry: TmdbPersonEntry | null) =>
  Effect.gen(function* () {
    if (entry === null) return []
    const filmOfTitle = yield* catalogTitles(entry.credits.map((c) => c.title))
    return entry.credits.flatMap(({ role, title }) => {
      const film = filmOfTitle(title)
      return film === undefined ? [] : [[role, film] as const]
    })
  })

/** The titles on the page of name `id` (#4134); none when she has no page, or
 * when it is one of the numbers too many asked TMDB about at once. */
export const nameTitles = (id: string) =>
  Effect.gen(function* () {
    const { known, listed, tmdbIds } = yield* nameAndFilms(id)
    const rows = yield* (yield* Sqlite).read((db) =>
      filmsOf(db, { id: known.id, tmdbIds }, undefined, listed),
    )
    return [...new Set(rows.map((row) => text(row, 'id')))]
  }).pipe(
    // Both only say she has no page to match: the filter goes on with the
    // titles the database has of her.
    Effect.catchIf(
      (error) =>
        error._tag === 'EngineError' &&
        (error.code === 'unknown_target' || error.code === 'rate_limited'),
      () => Effect.succeed<string[]>([]),
    ),
  )

/** The page of name `id`. Fails `unknown_target` on an id out of the
 * Catálogo or one with no film in any of `NAME_ROLES` (a genre). */
const computeNamePage = ({
  id: asked,
  viewer,
}: NamePageRequest): Effect.Effect<
  NamePage,
  EngineError | SqliteError,
  Sqlite | Environment | DataStore | Tmdb | Run | SourceCache
> =>
  Effect.gen(function* () {
    const factors =
      viewer === undefined
        ? new Map<string, number>()
        : yield* linkFactors(viewer)
    const found = yield* nameAndFilms(asked)
    const { known, entry, listed, tmdbIds } = found
    const { id, name = asked } = known
    const page = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const rows = yield* filmsOf(db, { id, tmdbIds }, viewer, listed)
        const roles = rolesOf(rows, viewer !== undefined, yield* db.titleNames)
        if (roles.length === 0) return undefined
        return {
          id,
          name,
          roles,
          withPeople: known.withPeople,
          viewer:
            viewer === undefined
              ? null
              : yield* namePageViewerOf(
                  db,
                  id,
                  viewer,
                  roles,
                  factors,
                  tmdbIds,
                ),
        }
      }),
    )
    if (page === undefined) return yield* withNoTitle(asked, found)
    const person = namePersonOf(entry?.person ?? null)
    return {
      ...page,
      person,
      attributions: tmdbIds.length === 0 ? [] : [TMDB_ATTRIBUTION],
    }
  })

/** The page of a name, from the cache of results when the data did not
 * change (#890). The viewer is in the request. */
export const namePage = (request: NamePageRequest) =>
  cachedRead(
    'namePage',
    request,
    {
      perViewer: false,
      // Her Notas and what she saw show on its films.
      scope: {
        catalog: true,
        people: request.viewer === undefined ? [] : [request.viewer],
      },
    },
    computeNamePage(request),
  )
