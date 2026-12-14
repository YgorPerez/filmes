// The film page (#472): everything the Catálogo knows of one film, and,
// for whoever looks, her own Fatos on it and why she would like it. One
// type that the "more data" map (#453) extends with more fields.
//
// The public part is the Catálogo's (titles, year, runtime, IMDb, genres,
// credits, series, awards, curated lists) and TMDB's on demand (poster,
// synopsis, trailer). The viewer's part reads her Nota, Já visto,
// watchlist, Vetos and Declarados on the film, and runs the Pessoa signals
// of the Recomendação over a round with this film alone: the same
// Evidence and Nota prevista a Session would give it, with no Restrição,
// Veto or minimum rating, since the page is about the film, not a list.
//
// The map #453 adds the Ficha técnica (`details`, with the backdrop) and the
// critics' score (#570): OMDb is asked for this one film, through the same
// cache as a Recomendação's top 50.

import { Effect } from 'effect'
import { cachedRead } from '../runtime/ResultCache.ts'
import type { Evidence } from '../evidence/Evidence.ts'
import { contribution } from '../evidence/Evidence.ts'
import type { RatingScale } from '../evidence/ruler.ts'
import type { Strength } from '../evidence/strength.ts'
import { compareTuple } from '../compat/compare.ts'
import { pyRound } from '../compat/number.ts'
import { imdbRatingLabel, votesText } from '../billboard/model.ts'
import { formatRating } from '../data/rating.ts'
import { LETTERBOXD_KIND } from '../imports/letterboxd.ts'
import { readRatingScale } from '../people/rating-scale.ts'
import { reactionFromDb } from '../people/facts.ts'
import type { StatementReaction } from '../people/Person.ts'
import { catalogFilm, type Candidate } from '../recommendation/candidates.ts'
import { filmHeader } from '../recommendation/header.ts'
import { resolvePanel } from '../recommendation/panel.ts'
import { awards } from '../recommendation/signals/awards.ts'
import { curatedLists } from '../recommendation/signals/curated-lists.ts'
import { SIGNALS } from '../recommendation/signals/index.ts'
import type { Round } from '../recommendation/signals/Signal.ts'
import { predictionConfidence } from '../recommendation/prediction-confidence.ts'
import { predictRatings } from '../recommendation/taste-neighbors.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { Environment } from '../runtime/Environment.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import type { Weights } from '../runtime/Weights.ts'
import { sessionDuration } from '../sessions/file.ts'
import { Tmdb, TMDB_ATTRIBUTION } from '../sources/Tmdb.ts'
import { criticsLines } from '../recommendation/critics.ts'
import { filmDetails, type FilmDetails } from './film-details.ts'
import {
  showPageProgress,
  titleKindPart,
  type ShowPageProgress,
  type ShowSeason,
} from './show-page.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { displayTitleSql } from './title.ts'
import { genreLabels } from './genre-label.ts'
import { keywordLabels } from './tag-labels.ts'
import { listText } from '../evidence/wording.ts'
import { groupByLink, type LinkDetail } from '../evidence/link-group.ts'

export interface FilmPageRequest {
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
export interface RelatedFilm {
  readonly id: string
  readonly title: string
  readonly year: number | null
}

/** A film of a film series, in release order. */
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
  readonly films: ReadonlyArray<RelatedFilm>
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
  readonly strength: Strength
  readonly text: string
  readonly source: string | null
  /** It weighs against the film, as a Já visto does. */
  readonly against: boolean
  /** The Evidências of one elo, when the line groups them (#1535): "ver de
   * onde vem". */
  readonly details?: ReadonlyArray<LinkDetail>
}

/** A watch given in the app (#1742): its day, "o que achou", spoiler, "só
 * eu" and "já tinha visto". */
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
  /** Her place in a Série de TV (#529); null on a film. */
  readonly progress: ShowPageProgress | null
}

export interface FilmPage {
  readonly id: string
  /** A film or a Série de TV (#529): the page serves both. */
  readonly kind: 'film' | 'show'
  /** The year a show ended; null for a film or a show still running. */
  readonly endYear: number | null
  /** A show's seasons with their episodes; empty for a film. */
  readonly seasons: ReadonlyArray<ShowSeason>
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
  /** "venceu o Oscar de Melhor Filme". */
  readonly awards: ReadonlyArray<string>
  /** "na Criterion Collection". */
  readonly curatedLists: ReadonlyArray<string>
  /** The TMDB poster at w500, or null. */
  readonly poster: string | null
  /** TMDB's synopsis, whole, in Portuguese, else in English. */
  readonly synopsis: string | null
  readonly synopsisLanguage: 'pt' | 'en' | null
  /** The official trailer on YouTube, or null. */
  readonly trailer: string | null
  /** The Ficha técnica, with the backdrop (#570). */
  readonly details: FilmDetails
  /** The critics' score from OMDb: "93% no Rotten Tomatoes", "nota 81 no
   * Metacritic"; empty without one or without the key. */
  readonly critics: ReadonlyArray<string>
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
  year: numOrNull(row, 'ano'),
})

const tmdbCollectionOf = Effect.fnUntraced(function* (
  db: Connection,
  id: string,
) {
  const rows = yield* db.all(
    `SELECT a.nome, f.id, ${displayTitleSql('f')} AS titulo, f.ano
       FROM colecoes_tmdb a
       JOIN colecoes_tmdb b ON b.colecao_id = a.colecao_id
       JOIN filmes f ON f.id = b.filme_id
      WHERE a.filme_id = ? AND b.filme_id <> a.filme_id
      ORDER BY coalesce((SELECT min(r.data) FROM estreias r WHERE r.filme_id = f.id), CAST(f.ano AS TEXT)) NULLS LAST,
               f.id`,
    id,
  )
  const [first] = rows
  return first === undefined
    ? null
    : { name: text(first, 'nome'), films: rows.map(relatedFilm) }
})

/** The film series of the film, each with its films by release date. A
 * franchise counts too: the page tells, it does not order a Session. */
const series = (
  db: Connection,
  id: string,
): Effect.Effect<FilmSeries[], SqliteError> =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT s.id AS serie, s.rotulo AS nome, f.id, ${displayTitleSql('f')} AS titulo, f.ano
         FROM arestas a
         JOIN entidades s ON s.id = a.entidade_id
         JOIN arestas b ON b.entidade_id = a.entidade_id AND b.predicado = 'serie'
         JOIN filmes f ON f.id = b.filme_id
         LEFT JOIN estreias r ON r.filme_id = f.id
        WHERE a.filme_id = ? AND a.predicado = 'serie'
          AND a.entidade_id IN (SELECT item FROM series_de_filmes)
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
        current: text(row, 'id') === id,
      })
      out.set(key, entry)
    }
    return [...out.values()]
  })

const strongestFirst = (weights: Weights) => (a: Evidence, b: Evidence) =>
  compareTuple(
    [-Math.abs(contribution(a, weights)), a.factId ?? ''],
    [-Math.abs(contribution(b, weights)), b.factId ?? ''],
  )

/** A round of the Recomendação with this film alone and `attendees`. */
const roundOf = (
  db: Connection,
  film: Candidate,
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
      candidates: new Map([[film.id, film]]),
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

const viewerOf = (
  db: Connection,
  round: Round,
  person: string,
): PageEffect<FilmPageViewer> =>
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
        WHERE pessoa = ? AND (alvo = ? OR alvo IN (
          SELECT entidade_id FROM arestas WHERE filme_id = ?))
        ORDER BY data, fato_id`,
      person,
      id,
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
    const prediction = (yield* predictRatings(round, person)).get(id)
    const ten = rating === undefined ? null : num(rating, 'nota') * 2
    const kind = round.candidates.get(id)?.kind
    return {
      person,
      progress:
        kind === 'show' ? yield* showPageProgress(db, person, id) : null,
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
      // Her Já visto is in her facts above the lines (#930): as a line, it
      // opened the list as what weighs most against the film.
      lines: mergeGenres(
        groupByLink(
          evidence
            .filter((e) => e.shown && !e.seen && e.filmId === id)
            .sort(strongestFirst(round.weights))
            .map((e) => ({
              strength: e.strength,
              text: e.text,
              source: e.source,
              against: contribution(e, round.weights) < 0,
            })),
        ),
      ),
    }
  })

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
  lines: ReadonlyArray<FilmPageLine>,
): ReadonlyArray<FilmPageLine> => {
  const genres = lines.flatMap((line) => {
    const match = line.against ? null : GENRE_LINE.exec(line.text)
    return match
      ? [{ line, label: match[1]!, noun: match[2]!, films: match[3]! }]
      : []
  })
  const [strongest] = genres
  if (strongest === undefined || genres.length < 2) return lines
  const merged: FilmPageLine = {
    ...strongest.line,
    text: `dos gêneros ${listText(genres.map((g) => g.label))}, como ${PLURAL[strongest.noun] ?? strongest.noun} a que deu nota alta: ${strongest.films}`,
  }
  const absorbed = new Set(genres.map((g) => g.line))
  return lines.flatMap((line) =>
    line === strongest.line ? [merged] : absorbed.has(line) ? [] : [line],
  )
}

/** The page of film `id`. Fails `unknown_target` on an id out of the
 * Catálogo. Without a TMDB key, poster, Portuguese title, synopsis and
 * trailer are null and the source warns once. */
const computeFilmPage = (request: FilmPageRequest): PageEffect<FilmPage> =>
  Effect.gen(function* () {
    const page = yield* catalogPage(request)
    const [details] = yield* filmDetails({ films: [page.id] })
    const { weights } = yield* Environment
    const critics = yield* criticsLines(page.id, weights.critics.weight)
    return {
      ...page,
      details: details!,
      critics: critics.map((line) => line.text),
      attributions:
        page.attributions.length > 0
          ? page.attributions
          : details!.attributions,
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

/** The lines a film signal (the awards, the curated lists) gives the
 * film, each once. */
const linesOf = (signal: typeof awards, round: Round) =>
  Effect.map(signal.forFilm!(round), (lines) => [
    ...new Set(lines.map((e) => e.text)),
  ])

const catalogPage = (
  request: FilmPageRequest,
): PageEffect<Omit<FilmPage, 'details' | 'critics'>> =>
  Effect.gen(function* () {
    const sqlite = yield* Sqlite
    const tmdb = yield* Tmdb
    return yield* sqlite.read((db) =>
      Effect.gen(function* () {
        const film = yield* catalogFilm(db, request.id)
        if (film === undefined)
          return yield* engineError(
            'unknown_target',
            `${request.id} não está no Catálogo`,
          )
        const header = yield* filmHeader(db, film)
        const trailer = yield* tmdb.trailer(film.id)
        const synopsis = yield* tmdb.synopsis(film.id)
        const round = yield* roundOf(
          db,
          film,
          request.viewer === undefined ? [] : [request.viewer],
        )
        const tmdbCollection = yield* tmdbCollectionOf(db, film.id)
        const fromTmdb =
          header.poster !== null ||
          header.title !== film.title ||
          synopsis !== null ||
          trailer !== null ||
          tmdbCollection !== null
        return {
          id: film.id,
          ...(yield* titleKindPart(db, film)),
          title: header.title,
          originalTitle: header.originalTitle,
          ...numbersOf(film),
          imdbUrl: header.imdbUrl,
          genres: header.genres,
          directors: yield* people(db, film.id, 'diretor'),
          writers: yield* people(db, film.id, 'roteiro'),
          cast: yield* cast(db, film.id),
          series: yield* series(db, film.id),
          tmdbCollection,
          awards: yield* linesOf(awards, round),
          curatedLists: yield* linesOf(curatedLists, round),
          poster: header.poster?.replace('/w185/', '/w500/') ?? null,
          synopsis: synopsis?.text ?? null,
          synopsisLanguage: synopsis?.language ?? null,
          trailer,
          attributions: fromTmdb ? [TMDB_ATTRIBUTION] : [],
          viewer:
            request.viewer === undefined
              ? null
              : yield* viewerOf(db, round, request.viewer),
        }
      }),
    )
  })

/** The page of a film, from the cache of results when the data did not
 * change (#890). Fails as `computeFilmPage`; a page that warned (no TMDB
 * key, a source down) is never kept. */
export const filmPage = (request: FilmPageRequest): PageEffect<FilmPage> =>
  cachedRead('filmPage', request, { perViewer: true }, computeFilmPage(request))
