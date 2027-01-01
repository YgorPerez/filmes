import {
  PageSeason,
  RefreshSeasons,
  type EpisodeDetails,
} from './tmdb-season.ts'
import { ON_DEMAND_CONCURRENCY } from './concurrency.ts'
import { pyStrip, letterboxdSlug } from '../compat/text.ts'
import { field, jsonText, list, truthy } from './json.ts'
import {
  getJson,
  KeptAnswersOnly,
  makeObtain,
  type Obtain,
  type SourceProfile,
  type Transport,
} from './Source.ts'
import {
  streamingServicesOf,
  watchProvidersOf,
  type StreamingService,
  type WatchProviders,
} from './watch-providers.ts'
import { createHash } from 'node:crypto'
import {
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
} from 'effect'
import { classIndBadge, type ClassIndRating } from '../catalog/credits.ts'
import {
  type EngineError,
  engineError,
  Environment,
} from '../runtime/EngineError.ts'
import { addDays } from '../compat/days.ts'
import { Run } from '../runtime/Run.ts'
import type { SqliteError } from '../sqlite/Sqlite.ts'
import { SourceCache, type CachedAnswer } from './SourceCache.ts'
import { fullCrewOf, type TmdbCrewMember } from './tmdb-crew.ts'

// A name's photo and short summary from TMDB (#1536): the person found by her IMDb id (nm...) or her Wikidata id
// through /find, then /person/<id>. Nothing here is a Fato nor touches the Recomendação; TMDB is credited on
// `/creditos` and in the page's `attributions`.

const PHOTOS = 'https://image.tmdb.org/t/p/w185'

/** The longest summary the page shows, in letters. */
const SUMMARY_MAX = 400

export interface TmdbPerson {
  /** The profile photo at w185; null with none. */
  readonly photo: string | null
  /** "1960-03-12"; null when TMDB does not know it. */
  readonly birthday: string | null
  /** "Lisboa, Portugal", as TMDB writes it; null with none. */
  readonly placeOfBirth: string | null
  /** The whole biography, in pt-BR when TMDB has one, otherwise in
   * English; null with neither. */
  readonly biography: Biography | null
}

/** A biography's paragraphs, never none, and the language they are in. */
export interface Biography {
  readonly paragraphs: ReadonlyArray<string>
  readonly language: 'pt' | 'en'
}

/** The TMDB id of the first person a /find answered; undefined with none. */
const foundPersonId = (body: unknown): string | undefined => {
  const [person] = list(field(body, 'person_results'))
  const id = field(person, 'id')
  return truthy(id) && /^[0-9]+$/.test(String(id)) ? String(id) : undefined
}

/** The photo of the first person a /find answered. */
const foundPhoto = (body: unknown): string | null => {
  const photo = field(list(field(body, 'person_results'))[0], 'profile_path')
  return truthy(photo) ? `${PHOTOS}${String(photo)}` : null
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The biography's first paragraph, cut at a sentence (or a word) when it
 * runs past `SUMMARY_MAX`. */
export const firstLines = ({ paragraphs }: Biography): string => {
  const paragraph = paragraphs[0]!
  if (paragraph.length <= SUMMARY_MAX) return paragraph
  const head = paragraph.slice(0, SUMMARY_MAX)
  const sentence = head.lastIndexOf('. ')
  if (sentence > SUMMARY_MAX / 3) return head.slice(0, sentence + 1)
  const word = head.lastIndexOf(' ')
  return `${head.slice(0, word > 0 ? word : SUMMARY_MAX)}…`
}

/** The biography of a /person answer; null when it is empty. */
const biographyOf = (
  body: unknown,
  language: Biography['language'],
): Biography | null => {
  const paragraphs = jsonText(field(body, 'biography'))
    .split(/\n+/)
    .map((p) => pyStrip(p))
    .filter((p) => p !== '')
  return paragraphs.length === 0 ? null : { paragraphs, language }
}

/** The person of a /person answer in pt-BR, with the English biography
 * when the pt-BR one is empty. */
const personOf = (pt: unknown, en: unknown): TmdbPerson => {
  const birthday = jsonText(field(pt, 'birthday'))
  const place = pyStrip(jsonText(field(pt, 'place_of_birth')))
  const photo = field(pt, 'profile_path')
  return {
    photo: truthy(photo) ? `${PHOTOS}${String(photo)}` : null,
    birthday: DATE.test(birthday) ? birthday : null,
    placeOfBirth: place === '' ? null : place,
    biography: biographyOf(pt, 'pt') ?? biographyOf(en, 'en'),
  }
}

// TMDB (`filmes/sob_demanda/tmdb.py`): the film search by title and year, for what Wikidata did not resolve in the
// Letterboxd import, and the card (poster, Portuguese title, synopsis) of the Recommendation's films, and the
// trailer (#289), the synopsis (#385) and where to watch it in Brazil (#478) of the Cartaz's. Cached for 6 months,
// where to watch for 7 days (availability changes); the key is FILMES_TMDB_CHAVE (the v3 key, sent as `api_key`, or
// the v4 read token, sent in the header).
//
// Requests, each one cache entry and one recording file:
//
//     filme-<slug>-<year>-<hash>   GET /search/movie?query=<title>&primary_release_year=<year>
//     serie-<slug>-<year>-<hash>   GET /search/tv?query=<title>&first_air_date_year=<year>
//     externos-<id>                GET /movie/<id>/external_ids, for the imdb_id
//     detalhes-<id>                GET /movie/<id>, for the runtime of candidates with few votes
//     find-<tconst>-pt-BR          GET /find/<tconst>?external_source=imdb_id&language=pt-BR,
//                                  for the poster, the Portuguese title and the synopsis
//     videos-<id>                  GET /movie/<id>/videos?language=pt-BR&include_video_language=pt,en,
//                                  for the trailer and the other videos (#3838), with
//                                  the TMDB id the /find gave
//     sinopse-<id>-en-US           GET /movie/<id>?language=en-US, for the English synopsis
//                                  of a film with no pt-BR one, with the same id
//     lancamentos-<list>-BR        GET /movie/<now_playing|upcoming>?region=BR&language=pt-BR,
//                                  every page into one entry, cached a day, for the
//                                  Lançamentos (#640)
//     estreia-<id>-BR              GET /movie/<id>/release_dates, the Brazilian theatrical
//                                  date of a popular Lançamento (#1971) and the dates of a film
//                                  about to open or just out, cached a day, a week or 6
//                                  months by how near they are (`datesKeptFor`, #4133)
//     ficha-<id>                   GET /movie/<id>?language=pt-BR&append_to_response=credits,
//                                  for what tells two films of the same title apart,
//                                  and the row a rebuild gives a Título acrescentado the
//                                  dumps lack (#2460)
//     extras-<id>                  GET /movie/<id>?language=pt-BR&append_to_response=credits,
//                                  release_dates,images,alternative_titles,keywords,
//                                  recommendations&include_image_language=pt,null,en, for
//                                  the Ficha técnica's cast photos, BR certification,
//                                  backdrop (#563) and logo (#3959), the dates of every
//                                  country (#3812) and the similarity data of recent
//                                  films (#1403: keywords, recommendations, collection),
//                                  with the id the /find gave; an entry cached before
//                                  #1403, with no `keywords`, is asked again
//     colecao-<id>                 GET /collection/<id>?language=pt-BR, the films of a
//                                  Candidato's collection (#1408), asked once per collection
//     provedores-<id>-BR           GET /movie/<id>/watch/providers, where to watch it,
//                                  with the same id (`WatchProviders.ts`)
//     provedores-filme-BR          GET /watch/providers/movie?watch_region=BR&language=pt-BR,
//                                  the streaming services of Brazil a Casa picks from (#494)
//
// A Série de TV [show] (#510) has the same /find, which answers it in `tv_results` instead of `movie_results`; its
// trailer and English synopsis come from /tv/<id> under their own keys (a TMDB tv id and a movie id may be the same
// number), and so does its age rating:
//
//     videos-tv-<id>               GET /tv/<id>/videos?language=pt-BR&include_video_language=pt,en
//     sinopse-tv-<id>-pt-BR        GET /tv/<id>?language=pt-BR, when the /find
//                                  gave no pt-BR overview for the show (#934)
//     sinopse-tv-<id>-en-US        GET /tv/<id>?language=en-US
//     episodios-tv-<id>-<season>   GET /tv/<id>?append_to_response=season/<season>,...: the Episódios of an
//                                  added show (#4083), five seasons from that one on, for a day
//     externos-episodio-<id>       GET .../episode/<number>/external_ids: an Episódio's IMDb id, for a day
//     temporada-<id>-<season>-pt-BR GET /tv/<id>/season/<season>?language=pt-BR
//     temporada-<id>-<season>-en-US the same in English, whose names place a borrowed
//                                  episode picture (#3368) and prove the order of a show
//                                  TMDB splits in other seasons (#3397)
//     classificacao-tv-<id>        GET /tv/<id>/content_ratings, for the `child` Restrição
//     extras-tv-<id>               GET /tv/<id>?language=pt-BR&append_to_response=credits,images,
//                                  aggregate_credits&include_image_language=pt,null,en, for the
//                                  Ficha técnica's cast photos, backdrop (#3178) and logo
//                                  (#3959), crew and studios (#3813); `credits` is the cast of
//                                  the latest season, `aggregate_credits` the crew of them all;
//                                  its `seasons` say how TMDB splits the show (#3397); the Ficha
//                                  asks again an entry cached before #3813, with no
//                                  `aggregate_credits`, and its dates are read again each day for
//                                  a show someone follows (#3961)
//     temporadas-tv-<id>           GET /tv/<id>?language=pt-BR&append_to_response=external_ids, a
//                                  week, for the new seasons of the Lançamentos (#4085)
//     temporadas-novas-*           GET /discover/tv by `air_date`, the shows that may have one
//
// A TV Time backup names a show by its TheTVDB id (#517); when Wikidata's P4835 does not place it, the import asks
// the same SEARCH profile:
//
//     find-tvdb-<id>               GET /find/<id>?external_source=tvdb_id, for the TMDB tv id
//     adulto-tv-<id>               GET /tv/<id>, for its `adult` (#4197)
//     externos-tv-<id>             GET /tv/<id>/external_ids, for the show's imdb_id
//
// A name's page (#1536) asks for the person, by her IMDb id when the Catálogo has one, else by her Wikidata id:
//
//     find-<nm...>-pt-BR           GET /find/<nm>?external_source=imdb_id&language=pt-BR
//     find-<Q...>-pt-BR            GET /find/<Q>?external_source=wikidata_id&language=pt-BR
//     pessoa-<id>-pt-BR            GET /person/<id>?language=pt-BR&append_to_response=
//                                  combined_credits,external_ids, the photo, the birth, the
//                                  biography and, for the page of someone Wikidata does not
//                                  have, her other ids and her titles (#3819); an entry
//                                  cached before #3819, with no `combined_credits`, is asked
//                                  again
//     pessoa-<id>-en-US            GET /person/<id>?language=en-US, the English biography
//                                  when the pt-BR one is empty
//
// A studio Wikidata does not have (#3819) asks, by the TMDB id a title's extras gave:
//
//     estudio-<id>                 GET /company/<id>, its name
//     estudio-<id>-<movie|tv>      GET /discover/<movie|tv>?with_companies=<id>&language=pt-BR,
//                                  its most voted titles, 3 pages of each into one entry
//
// Wikidata's TMDB tv id (P4983) is not asked: the /find the card needs anyway gives the same id.
//
// The search takes the title as the export gave it; the hash tells apart titles with the same slug. The import and
// the card are two profiles of the one API, as in the Python (`TMDB` and `CapasTMDB`): each is switched off on its
// own and warns with its own consequence; the trailer, the synopsis, where to watch and the extras belong to the
// card. The trailer is the official one on YouTube, in pt-BR if there is one, else in English: a link, never a
// player. The synopsis is the pt-BR overview, else the English one. TMDB's terms ask for `TMDB_ATTRIBUTION`
// wherever its data shows.

export const TMDB_NAME = 'TMDB'
export const TMDB_ATTRIBUTION = {
  source: TMDB_NAME,
  text: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
} as const

const URL = 'https://api.themoviedb.org/3'
const IMAGES = 'https://image.tmdb.org/t/p/w185'
const BACKDROPS = 'https://image.tmdb.org/t/p/w1280'
const LOGOS = 'https://image.tmdb.org/t/p/w500'
const STUDIO_LOGOS = 'https://image.tmdb.org/t/p/w300'
const YOUTUBE = 'https://www.youtube.com/watch?v='

const SEARCH: SourceProfile = {
  name: TMDB_NAME,
  folder: 'tmdb',
  id: 'tmdb',
  keyVariable: 'FILMES_TMDB_CHAVE',
  validityDays: 182,
  withoutIt:
    'o que o Wikidata não resolveu fica na fila; Procurar de novo, no fim dela, pergunta ao TMDB outra vez',
  notFound: { results: [] },
}

const POSTERS: SourceProfile = {
  ...SEARCH,
  id: 'tmdb-posters',
  withoutIt: 'os filmes saem sem capa, sem título em português e sem sinopse',
}

/** How long "nothing found" is kept for the pages of TMDB's numbers (#3808). */
const NOTHING_DAYS = 1

const PEOPLE: SourceProfile = {
  ...SEARCH,
  id: 'tmdb-people',
  notFoundDays: NOTHING_DAYS,
  withoutIt: 'a página do nome sai sem foto e sem resumo',
}

const COMPANIES: SourceProfile = {
  ...SEARCH,
  id: 'tmdb-companies',
  notFoundDays: NOTHING_DAYS,
  withoutIt: 'a página do estúdio sai só com os títulos que já estão gravados',
}

const RELEASES: SourceProfile = {
  ...SEARCH,
  id: 'tmdb-releases',
  validityDays: 1,
  withoutIt: 'a lista de Lançamentos sai vazia',
}

/** A film's dates: the extras' 6 months at most (`datesKeptFor` says when
 * less), and the Lançamentos' warning. */
const RELEASE_DATES: SourceProfile = { ...RELEASES, validityDays: 182 }

/** The shows about to open (#4082), apart from the films' lists: a failure
 * of one leaves the other on. */
const PREMIERES: SourceProfile = {
  ...RELEASES,
  id: 'tmdb-premieres',
  withoutIt: 'nenhuma série nova entra no Catálogo',
}
const PREMIERE_IDS: SourceProfile = { ...PREMIERES, validityDays: 182 }

/** The Episódios of an added show (#4083), and their IMDb ids: a new show
 * gets them day by day. */
const ADDED_EPISODES: SourceProfile = {
  ...PREMIERES,
  id: 'tmdb-added-episodes',
  withoutIt: 'as séries novas ficam com os episódios que já tinham',
}
/** The seasons one question takes beside the show: TMDB's limit is 20. */
const SEASONS_ASKED = 5

/** The seasons of a show (#4085), asked for once a week whoever follows it. */
const SHOW_SEASONS: SourceProfile = {
  ...PREMIERES,
  id: 'tmdb-seasons',
  validityDays: 7,
  withoutIt: 'nenhuma temporada nova entra nos Lançamentos',
}

/** The days, `YYYY-MM-DD`, a list is asked for: both ends are in it. */
export interface Window {
  readonly from: string
  readonly to: string
}

/** The offers of a service in Brazil that put a show on its list. */
const ANY_OFFER = 'flatrate|free|ads|rent|buy'

/** How many titles a page of TMDB's lists has. */
const PAGE_SIZE = 20

/** The pages a release list reads at most: TMDB's Brazil lists have a few. */
const RELEASE_PAGES = 10

/** TMDB's two lists of films in Brazil's cinemas: now and soon. */
export type ReleaseList = 'now_playing' | 'upcoming'
/** Where to watch changes more often than the rest of the card. */
const PROVIDERS: SourceProfile = { ...POSTERS, validityDays: 7 }
/** The same answers for the show premieres, which fail as their own. */
const PREMIERE_PROVIDERS: SourceProfile = {
  ...PREMIERES,
  validityDays: PROVIDERS.validityDays,
}

/** The cache key of a search. */
const searchKey = (kind: 'filme' | 'serie', title: string, year: number) => {
  const hash = createHash('sha256').update(title, 'utf8').digest('hex')
  return `${kind}-${letterboxdSlug(title).slice(0, 80)}-${year}-${hash.slice(0, 12)}`
}

const TMDB_ID = /^[0-9]+$/
const TCONST = /^tt[0-9]+$/
const NCONST = /^nm[0-9]+$/
const QID = /^Q[0-9]+$/
const YOUTUBE_KEY = /^[\w-]+$/

/** What the card shows of a film; each one `null` with no answer, no film
 * or no value. */
export interface Card {
  /** The poster's URL, at w185. */
  readonly poster: string | null
  readonly titlePt: string | null
  readonly overview: string | null
  /** TMDB answered, and has no title by this IMDb id (#3368). */
  readonly unknown: boolean
}

type SourceError = EngineError | SqliteError

/** A title in what TMDB lists of a person or a studio (#3819). */
export interface TmdbTitle {
  readonly tmdbId: number
  readonly kind: 'film' | 'show'
  readonly title: string
  readonly originalTitle: string
  readonly year: number | null
}

/** What TMDB says of a title when its tconst is asked (#4185). */
interface FoundTitle extends TmdbTitle {
  /** The poster's URL, at w185. */
  readonly poster: string | null
  /** TMDB's own flag. */
  readonly adult: boolean
}

/** A title of a person's, in one role. */
export interface TmdbTitleCredit {
  readonly title: TmdbTitle
  /** `cast`, one of the ten of the main crew, or `crew` for any other
   * job. */
  readonly role: CrewRole | 'cast' | 'crew'
}

/** Someone's entry on TMDB (#3819). */
export interface TmdbPersonEntry {
  readonly tmdbId: number
  readonly name: string
  /** Her other ids, which say whom of the Catálogo she is. */
  readonly imdb: string | null
  readonly wikidata: string | null
  /** TMDB has her as a performer of adult films. */
  readonly adult: boolean
  readonly person: TmdbPerson
  readonly credits: ReadonlyArray<TmdbTitleCredit>
}

/** Who to look for: someone of the Catálogo, or TMDB's own number. */
type TmdbPersonRef =
  | { readonly imdb: string | null; readonly wikidata: string }
  | TmdbNumber

/** TMDB's number of a person or a studio, and whether a stored title credits
 * it: only one that none does counts for `UNKNOWN_PER_MINUTE`. */
interface TmdbNumber {
  readonly tmdbId: number
  readonly credited: boolean
}

/** A studio's entry on TMDB (#3819), with its most voted titles. */
interface TmdbCompany {
  readonly name: string
  readonly titles: ReadonlyArray<TmdbTitle>
}

/** The pages of films and of series a studio's page reads at most. */
const COMPANY_PAGES = 3

/** The people and studios no title credits that the process asks TMDB about in
 * a minute, over everyone: their pages are open, and any number is an address
 * (#3808). */
const UNKNOWN_PER_MINUTE = 20
const MINUTE_MS = 60_000

/** The cache's keys of a person's or a studio's own answers. */
const personKeys = (id: string | number) =>
  [`pessoa-${id}-pt-BR`, `pessoa-${id}-en-US`] as const
const companyKeys = (id: number) =>
  [`estudio-${id}`, `estudio-${id}-movie`, `estudio-${id}-tv`] as const

const titleOf = (entry: unknown, kind: TmdbTitle['kind']): TmdbTitle | null => {
  const film = kind === 'film'
  const tmdbId = Number(field(entry, 'id'))
  const date = jsonText(field(entry, film ? 'release_date' : 'first_air_date'))
  const year = Number(date.slice(0, 4))
  return Number.isInteger(tmdbId) && tmdbId > 0
    ? {
        tmdbId,
        kind,
        title: jsonText(field(entry, film ? 'title' : 'name')),
        originalTitle: jsonText(
          field(entry, film ? 'original_title' : 'original_name'),
        ),
        year: year > 0 ? year : null,
      }
    : null
}

/** A guest of a talk show or an award's night, as TMDB writes it. */
const AS_HERSELF = /^(self|himself|herself|themsel(f|ves))\b/i

/** The titles of a /person answer, each once a role. */
const creditsOf = (body: unknown): TmdbTitleCredit[] => {
  const credits = field(body, 'combined_credits')
  const held = (
    entry: unknown,
    role: TmdbTitleCredit['role'],
  ): TmdbTitleCredit[] => {
    const kind = field(entry, 'media_type') === 'tv' ? 'show' : 'film'
    const title = titleOf(entry, kind)
    return title === null ? [] : [{ title, role }]
  }
  return [
    ...list(field(credits, 'cast'))
      .filter(
        (entry) =>
          field(entry, 'media_type') !== 'tv' ||
          !AS_HERSELF.test(jsonText(field(entry, 'character'))),
      )
      .flatMap((entry) => held(entry, 'cast')),
    ...list(field(credits, 'crew')).flatMap((entry) =>
      held(entry, ROLE_OF_JOB.get(jsonText(field(entry, 'job'))) ?? 'crew'),
    ),
  ]
}

/** Someone's entry, from the answers in Portuguese and in English. */
const personEntryOf = (
  tmdbId: number,
  pt: unknown,
  en: unknown,
): TmdbPersonEntry => {
  const imdb = jsonText(field(pt, 'imdb_id'))
  const wikidata = jsonText(field(field(pt, 'external_ids'), 'wikidata_id'))
  return {
    tmdbId,
    name: jsonText(field(pt, 'name')),
    imdb: NCONST.test(imdb) ? imdb : null,
    wikidata: QID.test(wikidata) ? wikidata : null,
    adult: field(pt, 'adult') === true,
    person: personOf(pt, en),
    credits: creditsOf(pt),
  }
}

/** Whether a cached `pessoa-<id>-pt-BR` answer has the titles #3819 asks. */
const isCurrentPerson = ({ body }: CachedAnswer) =>
  jsonText(field(body, 'name')) === '' ||
  field(body, 'combined_credits') !== undefined

/** One request: the first page, and up to `maxPages` of them into the
 * same entry. */
const live =
  (path: string, params: Readonly<Record<string, string>>, maxPages: number) =>
  (apiKey: string) =>
    Effect.gen(function* () {
      const query = new URLSearchParams(params)
      const headers: Record<string, string> = {}
      if (apiKey.length > 40) headers['Authorization'] = `Bearer ${apiKey}`
      else query.append('api_key', apiKey)
      const body = yield* getJson(`${URL}${path}?${query}`, headers)
      if (body === null) return SEARCH.notFound
      if (maxPages === 1) return body
      const results = [...list(field(body, 'results'))]
      const pages = Math.min(Number(field(body, 'total_pages') ?? 1), maxPages)
      for (let page = 2; page <= pages; page++) {
        const next = new URLSearchParams(query)
        next.append('page', String(page))
        const answer = yield* getJson(`${URL}${path}?${next}`, headers)
        if (truthy(answer)) results.push(...list(field(answer, 'results')))
      }
      return { ...(body as object), results }
    })

const results = (answer: CachedAnswer | undefined) =>
  answer === undefined ? undefined : list(field(answer.body, 'results'))

/** One request through the cache, the recordings or TMDB. */
const askWith =
  (obtain: Obtain) =>
  (
    profile: SourceProfile,
    key: string,
    path: string,
    params: Readonly<Record<string, string>> = {},
    maxPages = 1,
    current?: (cached: CachedAnswer) => boolean,
    accepts?: (body: unknown) => boolean,
  ) =>
    obtain(profile, key, live(path, params, maxPages), current, accepts)

/** A search by title and year, of films or of series. */
const searchWith =
  (ask: ReturnType<typeof askWith>) =>
  (kind: 'filme' | 'serie', path: string, yearParam: string) =>
  (title: string, year: number) =>
    Effect.map(
      ask(
        SEARCH,
        searchKey(kind, title, year),
        path,
        {
          query: title,
          [yearParam]: String(year),
          include_adult: 'false',
        },
        Infinity,
      ),
      results,
    )

const searchDisabled = Effect.gen(function* () {
  return yield* (yield* Run).isSourceDisabled(SEARCH.id)
})

/** The film's tconst from its TMDB id, asked under `profile`. */
const imdbIdWith =
  (ask: ReturnType<typeof askWith>, profile: SourceProfile) =>
  (tmdbId: string | number) => {
    const id = String(tmdbId)
    if (!TMDB_ID.test(id)) return Effect.undefined
    return Effect.map(
      ask(profile, `externos-${id}`, `/movie/${id}/external_ids`),
      imdbIdOf,
    )
  }

/** The Brazilian offers of an answer; null with none. */
const offersIn = (answer: CachedAnswer | undefined) =>
  answer === undefined ? null : watchProvidersOf(answer.body, answer.fetchedOn)

const imdbIdOf = (answer: CachedAnswer | undefined) => {
  const imdb = jsonText(field(answer?.body, 'imdb_id'))
  return TCONST.test(imdb) ? imdb : undefined
}

const runtimeOf = (answer: CachedAnswer | undefined) => {
  const minutes = field(answer?.body, 'runtime')
  return truthy(minutes) ? Number(minutes) : undefined
}

/** TMDB's sheet of a film (`ficha-<id>`): what tells two films of the
 * same title apart (#274), the directors, the runtime, the production
 * countries (ISO 3166-1), the original language (ISO 639-1) and the pt-BR
 * synopsis, when TMDB has one; and what a Título acrescentado's page and
 * row take from it (#2460, #2461): the pt-BR genres, the pt-BR and original
 * titles and the year of its release date. Of a Série de TV (#4082), its
 * first season's date and an episode's runtime. */
export interface TmdbMovie {
  readonly directors: ReadonlyArray<string>
  readonly runtime: number | null
  readonly countries: ReadonlyArray<string>
  readonly language: string | null
  readonly overviewPt: string | null
  readonly genres: ReadonlyArray<string>
  /** The pt-BR title; null with none. */
  readonly title: string | null
  /** The original title, else the pt-BR one; null with neither. */
  readonly originalTitle: string | null
  readonly year: number | null
}

const detailsOf = (
  answer: CachedAnswer | undefined,
  kind: TmdbTitle['kind'] = 'film',
): TmdbMovie | null => {
  const body = answer?.body
  if (!truthy(body)) return null
  const minutes =
    kind === 'film'
      ? field(body, 'runtime')
      : list(field(body, 'episode_run_time'))[0]
  const language = field(body, 'original_language')
  return {
    directors: list(field(field(body, 'credits'), 'crew'))
      .filter((person) => field(person, 'job') === 'Director')
      .map((person) => jsonText(field(person, 'name')))
      .filter((name) => name !== ''),
    runtime: truthy(minutes) ? Number(minutes) : null,
    countries: list(field(body, 'production_countries'))
      .map((country) => jsonText(field(country, 'iso_3166_1')))
      .filter((code) => /^[A-Z]{2}$/.test(code)),
    language:
      typeof language === 'string' && /^[a-z]{2}$/.test(language)
        ? language
        : null,
    overviewPt: pyStrip(jsonText(field(body, 'overview'))) || null,
    ...sheetTitlesOf(body, kind),
  }
}

/** The genres, titles and year of TMDB's sheet. */
const sheetTitlesOf = (body: unknown, kind: TmdbTitle['kind']) => {
  const [name, original, date] =
    kind === 'film'
      ? ['title', 'original_title', 'release_date']
      : ['name', 'original_name', 'first_air_date']
  const title = jsonText(field(body, name!)) || null
  const year = /^(\d{4})-/.exec(jsonText(field(body, date!)))
  return {
    genres: list(field(body, 'genres'))
      .map((genre) => jsonText(field(genre, 'name')))
      .filter(Boolean),
    title,
    originalTitle: jsonText(field(body, original!)) || title,
    year: year === null ? null : Number(year[1]),
  }
}

/** What a /find answered: a film's entry, else a show's. */
interface Found {
  /** The path's prefix of its endpoints. */
  readonly path: '/movie' | '/tv'
  /** The prefix of its keys besides the /find's. */
  readonly prefix: '' | 'tv-'
  readonly entry: unknown
}

const foundOf = (answer: CachedAnswer | undefined): Found | undefined => {
  const [film] = list(field(answer?.body, 'movie_results'))
  if (film !== undefined) return { path: '/movie', prefix: '', entry: film }
  const [show] = list(field(answer?.body, 'tv_results'))
  return show === undefined
    ? undefined
    : { path: '/tv', prefix: 'tv-', entry: show }
}

function matchesSeries(entry: unknown, film: string) {
  const media = field(entry, 'media_type')
  const ids = [
    field(entry, 'imdb_id'),
    field(field(entry, 'external_ids'), 'imdb_id'),
  ]
  return (
    (media === undefined || media === 'tv') &&
    ids.every((id) => id === undefined || id === film)
  )
}

/** The series found by its exact IMDb key, without fetching on playback. */
export const cachedShowLanguage = Effect.fnUntraced(function* (film: string) {
  const cache = yield* SourceCache
  const { today } = yield* Run
  const answer = yield* cache.peek(POSTERS.folder, `find-${film}-pt-BR`, today)
  const shows = list(field(answer?.body, 'tv_results'))
  if (shows.length !== 1 || list(field(answer?.body, 'movie_results')).length)
    return
  const [entry] = shows
  const id = field(entry, 'id')
  if (!positive(id) || !matchesSeries(entry, film)) return
  const language = field(entry, 'original_language')
  if (typeof language === 'string' && /^[a-z]{2}$/.test(language))
    return language
  const details = yield* cache.peek(POSTERS.folder, `extras-tv-${id}`, today)
  if (field(details?.body, 'id') !== id || !matchesSeries(details?.body, film))
    return
  return detailsOf(details, 'show')?.language ?? undefined
})

/** A language as TMDB writes it: `cn` is Cantonese, and `xx` a title without
 * words. */
const spokenCode = (code: unknown) => {
  if (code === 'cn') return 'zh'
  return typeof code === 'string' && code !== 'xx' && /^[a-z]{2}$/.test(code)
    ? code
    : undefined
}

/** The original language of the one title a /find answered. */
const languageFound = (answer: CachedAnswer | undefined, tconst: string) => {
  const films = list(field(answer?.body, 'movie_results'))
  const shows = list(field(answer?.body, 'tv_results'))
  const [entry, ...others] = [...films, ...shows]
  if (others.length || (shows.length && !matchesSeries(entry, tconst))) return
  return spokenCode(field(entry, 'original_language'))
}

/** The TMDB id of what a /find answered. */
const idOf = (found: Found | undefined) => {
  const id = field(found?.entry, 'id')
  return Number.isSafeInteger(id) ? String(id) : undefined
}

/** The title a /find answered; `null` with none, or with no name. */
const foundTitleOf = (answer: CachedAnswer | undefined): FoundTitle | null => {
  const found = foundOf(answer)
  if (found === undefined) return null
  const title = titleOf(found.entry, found.path === '/movie' ? 'film' : 'show')
  const name = title?.title || title?.originalTitle
  if (title === null || !name) return null
  return {
    ...title,
    title: name,
    originalTitle: title.originalTitle || name,
    poster: posterUrl(field(found.entry, 'poster_path')),
    adult: field(found.entry, 'adult') === true,
  }
}

/** The trailer's languages, the first preferred: pt-BR, then English. */
const isPtBr = (video: unknown) =>
  field(video, 'iso_639_1') === 'pt' && field(video, 'iso_3166_1') === 'BR'
const isEnglish = (video: unknown) => field(video, 'iso_639_1') === 'en'

/** The types of video, in the order they are listed; `other` is one TMDB
 * made up since. */
const VIDEO_TYPES = [
  'trailer',
  'teaser',
  'clip',
  'featurette',
  'behindTheScenes',
  'bloopers',
  'openingCredits',
  'recap',
  'other',
] as const
export type VideoType = (typeof VIDEO_TYPES)[number]

const TMDB_VIDEO_TYPES: ReadonlyMap<string, VideoType> = new Map([
  ['Trailer', 'trailer'],
  ['Teaser', 'teaser'],
  ['Clip', 'clip'],
  ['Featurette', 'featurette'],
  ['Behind the Scenes', 'behindTheScenes'],
  ['Bloopers', 'bloopers'],
  ['Opening Credits', 'openingCredits'],
  ['Recap', 'recap'],
])

/** A video of a title besides its trailer (#3838). */
export interface TitleVideo {
  /** Its YouTube link, as the trailer's. */
  readonly link: string
  readonly name: string
  readonly type: VideoType
  readonly language: 'pt' | 'en'
}

/** What TMDB's one answer of videos gives a title. */
interface TitleVideos {
  /** The trailer's link, pt-BR first, then English, in TMDB's order;
   * `null` with none. */
  readonly trailer: string | null
  /** The rest, each once: Portuguese, then English, by type. */
  readonly others: ReadonlyArray<TitleVideo>
}

const youtubeLink = (video: unknown) =>
  `${YOUTUBE}${jsonText(field(video, 'key'))}`

/** Only the official ones on YouTube count. */
const videosOf = (answer: CachedAnswer | undefined): TitleVideos => {
  const videos = list(field(answer?.body, 'results')).filter(
    (video) =>
      field(video, 'site') === 'YouTube' &&
      field(video, 'official') === true &&
      YOUTUBE_KEY.test(jsonText(field(video, 'key'))),
  )
  const trailers = videos.filter((video) => field(video, 'type') === 'Trailer')
  const chosen = trailers.find(isPtBr) ?? trailers.find(isEnglish)
  const trailer = chosen === undefined ? null : youtubeLink(chosen)
  return { trailer, others: otherVideosOf(videos, trailer) }
}

const otherVideosOf = (
  videos: ReadonlyArray<unknown>,
  trailer: string | null,
): TitleVideo[] => {
  const byLink = new Map<string, TitleVideo>()
  for (const video of videos) {
    const link = youtubeLink(video)
    const name = pyStrip(jsonText(field(video, 'name')))
    const language = field(video, 'iso_639_1')
    if (link === trailer || name === '') continue
    if (language !== 'pt' && language !== 'en') continue
    const type = TMDB_VIDEO_TYPES.get(jsonText(field(video, 'type')))
    byLink.set(link, { link, name, type: type ?? 'other', language })
  }
  return [...byLink.values()].toSorted(
    (a, b) =>
      Number(a.language === 'en') - Number(b.language === 'en') ||
      VIDEO_TYPES.indexOf(a.type) - VIDEO_TYPES.indexOf(b.type),
  )
}

/** The titles of a film in TMDB's pt-BR lookup. */
interface FoundTitles {
  readonly title: string
  readonly originalTitle: string
}

/** A film's synopsis and the language it is in: TMDB's pt-BR overview,
 * else its English one. */
export interface Synopsis {
  readonly text: string
  readonly language: 'pt' | 'en'
}

const overviewOf = (body: unknown) =>
  pyStrip(jsonText(field(body, 'overview'))) || null

/** A TMDB `poster_path` as its URL at w185; `null` with none. */
export const posterUrl = (path: unknown): string | null =>
  truthy(path) ? `${IMAGES}${String(path)}` : null
/** The pt-BR title of a /find answer and the original one beside it;
 * `null` with no film or no title. */
const titlesOf = (answer: CachedAnswer | undefined): FoundTitles | null => {
  const [film] = list(field(answer?.body, 'movie_results'))
  const title = pyStrip(jsonText(field(film, 'title')))
  if (title === '') return null
  return {
    title,
    originalTitle: pyStrip(jsonText(field(film, 'original_title'))),
  }
}

const cardOf = (answer: CachedAnswer | undefined): Card => {
  const found = foundOf(answer)
  const entry = found?.entry
  const title = field(entry, found?.path === '/tv' ? 'name' : 'title')
  return {
    poster: posterUrl(field(entry, 'poster_path')),
    titlePt: truthy(title) ? String(title) : null,
    overview: overviewOf(entry),
    unknown: answer !== undefined && found === undefined,
  }
}

/** A show's age rating as TMDB gives it, for one country. */
interface TmdbAgeRating {
  /** ISO 3166-1: BR or US. */
  readonly country: 'BR' | 'US'
  /** "16", "TV-14". */
  readonly label: string
  /** The day it was fetched. */
  readonly date: string
  readonly factId: string
}

/** The BR rating of a /tv/<id>/content_ratings answer, else the US one. */
const contentRatingOf = (
  answer: CachedAnswer | undefined,
  factId: string,
): TmdbAgeRating | undefined => {
  const ratings = list(field(answer?.body, 'results'))
  for (const country of ['BR', 'US'] as const) {
    const rated = ratings.find((r) => field(r, 'iso_3166_1') === country)
    const label = pyStrip(jsonText(field(rated, 'rating')))
    if (label !== '')
      return { country, label, date: answer?.fetchedOn ?? '', factId }
  }
  return undefined
}

/** The rating as the ClassInd badge; null when it is not a Brazilian one. */
const brBadgeOf = (rating: TmdbAgeRating | undefined) =>
  rating?.country === 'BR' ? classIndBadge(rating.label) : null

/** One actor of TMDB's cast. */
interface ExtrasCastMember {
  readonly tmdbId: number
  readonly name: string
  readonly character: string | null
  /** The photo's URL, at w185. */
  readonly photo: string | null
}

/** What the Ficha técnica takes from TMDB (#563), and the similarity data
 * of recent films (#1403). */
export interface Extras {
  /** The film's TMDB id, the one the /find gave. */
  readonly tmdbId: number
  /** The first `EXTRAS_CAST` by billing order. */
  readonly cast: ReadonlyArray<ExtrasCastMember>
  /** The main crew (#3813), only the roles TMDB has someone for. */
  readonly crew: TmdbCrew
  /** The production companies, in TMDB's order. */
  readonly studios: ReadonlyArray<TmdbCredit>
  /** The photos of the main crew and the studios' logos (#4524). */
  readonly photos: TmdbPictures
  readonly logos: TmdbPictures
  readonly certificationBr: ClassIndRating | null
  /** When it opens in each country (#3812). */
  readonly releases: ReadonlyArray<CountryRelease>
  /** The backdrop's URL, at w1280. */
  readonly backdrop: string | null
  /** The URL of its title as the film draws it, at w500 (#3959). */
  readonly logo: string | null
  readonly alternativeTitlesBr: ReadonlyArray<string>
  readonly keywords: ReadonlyArray<TmdbKeyword>
  /** The recommended films' TMDB ids, in TMDB's order. */
  readonly recommendations: ReadonlyArray<number>
  /** `belongs_to_collection`. */
  readonly collection: TmdbCollection | null
}

/** A title's wide pictures. */
type TitleArt = Pick<Extras, 'backdrop' | 'logo'>

/** One dated release of a film in a country. */
export interface CountryRelease {
  /** ISO 3166-1. */
  readonly country: string
  /** TMDB's: 1 premiere, 2 limited, 3 theatrical, 4 digital, 5 physical,
   * 6 TV. */
  readonly type: number
  /** `YYYY-MM-DD`. */
  readonly date: string
  /** The country's own label ("PG-13"), or empty. */
  readonly certification: string
}

/** Pictures' URLs by the TMDB id of whose they are; only who has one. */
export type TmdbPictures = Readonly<Record<string, string>>

/** A person or a company, by TMDB's id. */
export interface TmdbCredit {
  readonly id: number
  readonly name: string
}

/** TMDB's jobs of each role of the main crew, the roles in the Ficha
 * técnica's order (#3813). */
const CREW_JOBS = {
  director: ['Director', 'Co-Director', 'Series Director'],
  writer: ['Screenplay', 'Writer', 'Co-Writer', 'Teleplay'],
  originalAuthor: [
    'Novel',
    'Book',
    'Short Story',
    'Original Story',
    'Author',
    'Comic Book',
    'Graphic Novel',
    'Theatre Play',
    'Musical',
    'Opera',
    'Poem',
  ],
  cinematography: ['Director of Photography'],
  editor: ['Editor'],
  music: ['Original Music Composer'],
  producer: ['Producer'],
  casting: ['Casting'],
  productionDesigner: ['Production Design'],
  costumeDesigner: ['Costume Design'],
} as const

export type CrewRole = keyof typeof CREW_JOBS
export const CREW_ROLES = Object.keys(CREW_JOBS) as ReadonlyArray<CrewRole>
export type TmdbCrew = Readonly<
  Partial<Record<CrewRole, ReadonlyArray<TmdbCredit>>>
>

/** A TMDB keyword. */
export interface TmdbKeyword {
  readonly id: number
  readonly name: string
}

/** A TMDB collection, the films TMDB groups as one franchise. */
export interface TmdbCollection {
  readonly id: number
  readonly name: string
}

/** Whether a cached `extras-<id>` answer has what #1403 asks: an entry
 * from before it has no `keywords` and counts as missing. */
const isCurrentExtras = (answer: CachedAnswer) =>
  !truthy(answer.body) || field(answer.body, 'keywords') !== undefined

/** Whether a cached `extras-tv-<id>` answer has the crew of every season:
 * an entry from before #3813 does not and counts as missing. */
const isCurrentShowExtras = (answer: CachedAnswer) =>
  !truthy(answer.body) || field(answer.body, 'aggregate_credits') !== undefined

const idAndName = (entry: unknown): TmdbCredit | null => {
  const id = Number(field(entry, 'id'))
  const name = jsonText(field(entry, 'name'))
  return Number.isInteger(id) && id > 0 && name !== '' ? { id, name } : null
}

const EXTRAS_CAST = 10
/** The release types whose certification counts, the first preferred:
 * theatrical, digital, physical, premiere, limited, TV. */
export const RELEASE_TYPES: ReadonlyArray<number> = [3, 4, 5, 1, 2, 6]
/** The backdrop's languages, the first preferred. */
const BACKDROP_LANGUAGES = [null, 'pt', 'en']
/** The logo's; one in no language may be in any. */
const LOGO_LANGUAGES = ['pt', 'en']

const isBr = (entry: unknown) => field(entry, 'iso_3166_1') === 'BR'
const orNull = (value: unknown) => (truthy(value) ? String(value) : null)

const castOf = (body: unknown): ReadonlyArray<ExtrasCastMember> =>
  list(field(field(body, 'credits'), 'cast'))
    .filter((person) => jsonText(field(person, 'name')) !== '')
    .toSorted((a, b) => Number(field(a, 'order')) - Number(field(b, 'order')))
    .slice(0, EXTRAS_CAST)
    .map((person) => {
      const photo = orNull(field(person, 'profile_path'))
      return {
        tmdbId: Number(field(person, 'id')),
        name: jsonText(field(person, 'name')),
        character: orNull(field(person, 'character')),
        photo: photo === null ? null : `${IMAGES}${photo}`,
      }
    })

/** The dated releases of TMDB's `results`, one entry per country. */
const countryReleases = (countries: unknown): CountryRelease[] =>
  list(countries).flatMap((entry) => {
    const country = jsonText(field(entry, 'iso_3166_1'))
    if (!/^[A-Z]{2}$/.test(country)) return []
    return list(field(entry, 'release_dates')).flatMap((release) => {
      const date = jsonText(field(release, 'release_date')).slice(0, 10)
      const type = Number(field(release, 'type'))
      return /^\d{4}-\d{2}-\d{2}$/.test(date) && RELEASE_TYPES.includes(type)
        ? [
            {
              country,
              type,
              date,
              certification: pyStrip(jsonText(field(release, 'certification'))),
            },
          ]
        : []
    })
  })

/** The most people a role takes from TMDB: a series credits everyone who
 * directed or wrote an episode. */
const EXTRAS_ROLE = 10

/** The role of the ten a job of TMDB's is. */
export const ROLE_OF_JOB: ReadonlyMap<string, CrewRole> = new Map(
  CREW_ROLES.flatMap((role) => CREW_JOBS[role].map((job) => [job, role])),
)

/** A person in one role, and in how many episodes. */
type Held = TmdbCredit & { readonly role: CrewRole; readonly times: number }

/** The roles of the ten one entry of TMDB's crew gives its person:
 * `aggregate_credits` has a list of jobs, `credits` one job an entry. */
const heldBy = (entry: unknown): Held[] => {
  const person = idAndName(entry)
  if (person === null) return []
  const jobs = list(field(entry, 'jobs'))
  return (jobs.length > 0 ? jobs : [entry]).flatMap((job) => {
    const role = ROLE_OF_JOB.get(jsonText(field(job, 'job')))
    const times = Number(field(job, 'episode_count') ?? 0)
    return role === undefined ? [] : [{ ...person, role, times }]
  })
}

/** Who held a role, each person once: a film's in TMDB's order, a series'
 * by how many episodes she did it in. */
const peopleOf = (held: ReadonlyArray<Held>): TmdbCredit[] =>
  [...Map.groupBy(held, ({ id }) => id).values()]
    .map((own) => ({
      person: own[0]!,
      times: own.reduce((sum, { times }) => sum + times, 0),
    }))
    .toSorted((a, b) => b.times - a.times)
    .slice(0, EXTRAS_ROLE)
    .map(({ person: { id, name } }) => ({ id, name }))

/** Everyone TMDB credits behind the camera: a series' of every season, a
 * film's. */
const crewEntries = (body: unknown) =>
  list(
    field(field(body, 'aggregate_credits') ?? field(body, 'credits'), 'crew'),
  )

/** The URL of each entry's picture, by its id. */
const picturesOf = (
  entries: ReadonlyArray<unknown>,
  path: string,
  url: (path: string) => string,
): TmdbPictures =>
  Object.fromEntries(
    entries.flatMap((entry) => {
      const picture = orNull(field(entry, path))
      return picture === null
        ? []
        : [[String(field(entry, 'id')), url(picture)]]
    }),
  )

/** An SVG as the PNG TMDB draws of it: Android reads no SVG. */
const asPng = (path: string) => path.replace(/\.svg$/, '.png')

/** The main crew. */
const crewOf = (body: unknown): TmdbCrew => {
  const held = crewEntries(body).flatMap(heldBy)
  return Object.fromEntries(
    [...Map.groupBy(held, ({ role }) => role)].map(([role, own]) => [
      role,
      peopleOf(own),
    ]),
  )
}

const certificationOf = (body: unknown): ClassIndRating | null => {
  const releases = list(field(field(body, 'release_dates'), 'results'))
    .filter(isBr)
    .flatMap((country) => list(field(country, 'release_dates')))
  for (const type of RELEASE_TYPES)
    for (const release of releases) {
      if (field(release, 'type') !== type) continue
      const label = jsonText(field(release, 'certification'))
      const badge = label === '' ? null : classIndBadge(label)
      if (badge !== null) return badge
    }
  return null
}

/** The path of the best voted image, in the first of `languages` that has
 * one. */
const bestImage = (
  images: ReadonlyArray<unknown>,
  languages: ReadonlyArray<string | null>,
): string | null => {
  for (const language of languages) {
    let best: unknown
    for (const image of images)
      if (
        (field(image, 'iso_639_1') ?? null) === language &&
        truthy(field(image, 'file_path')) &&
        (best === undefined ||
          Number(field(image, 'vote_average')) >
            Number(field(best, 'vote_average')))
      )
        best = image
    if (best !== undefined) return String(field(best, 'file_path'))
  }
  return null
}

const backdropOf = (body: unknown): string | null => {
  const path = bestImage(
    list(field(field(body, 'images'), 'backdrops')),
    BACKDROP_LANGUAGES,
  )
  return path === null ? null : `${BACKDROPS}${path}`
}

/** `null` too for an answer kept without the list. Portugal's is left out:
 * a film often has another title there. */
const logoOf = (body: unknown): string | null => {
  const path = bestImage(
    list(field(field(body, 'images'), 'logos')).filter(
      (logo) => field(logo, 'iso_3166_1') !== 'PT',
    ),
    LOGO_LANGUAGES,
  )
  return path === null ? null : `${LOGOS}${asPng(path)}`
}

const extrasOf = (
  tmdbId: number,
  answer: CachedAnswer | undefined,
): Extras | null => {
  const body = answer?.body
  if (!truthy(body)) return null
  return {
    tmdbId,
    cast: castOf(body),
    crew: crewOf(body),
    studios: list(field(body, 'production_companies'))
      .map(idAndName)
      .filter((studio) => studio !== null),
    photos: picturesOf(
      crewEntries(body).filter((entry) => heldBy(entry).length > 0),
      'profile_path',
      (path) => `${IMAGES}${path}`,
    ),
    logos: picturesOf(
      list(field(body, 'production_companies')),
      'logo_path',
      (path) => `${STUDIO_LOGOS}${asPng(path)}`,
    ),
    certificationBr: certificationOf(body),
    releases: countryReleases(field(field(body, 'release_dates'), 'results')),
    backdrop: backdropOf(body),
    logo: logoOf(body),
    alternativeTitlesBr: list(
      field(field(body, 'alternative_titles'), 'titles'),
    )
      .filter(isBr)
      .map((title) => jsonText(field(title, 'title')))
      .filter((title) => title !== ''),
    keywords: list(field(field(body, 'keywords'), 'keywords'))
      .map(idAndName)
      .filter((keyword) => keyword !== null),
    recommendations: list(field(field(body, 'recommendations'), 'results'))
      .map((film) => Number(field(film, 'id')))
      .filter((id) => Number.isInteger(id) && id > 0),
    collection: idAndName(field(body, 'belongs_to_collection')),
  }
}

/** The BR theatrical date (type 3), else the earliest premiere, limited
 * or theatrical one (#1971); `null` with neither. */
export const brCinemaDate = (
  releases: ReadonlyArray<CountryRelease>,
): string | null => {
  const dates = releases
    .filter(({ country, type }) => country === 'BR' && type <= 3)
    .toSorted((a, b) => a.date.localeCompare(b.date))
  return (dates.find((d) => d.type === 3) ?? dates[0])?.date ?? null
}

/** Brazil's first digital date (type 4); `null` without one. */
export const brDigitalDate = (
  releases: ReadonlyArray<CountryRelease>,
): string | null =>
  releases
    .filter(({ country, type }) => country === 'BR' && type === 4)
    .map(({ date }) => date)
    .toSorted()[0] ?? null

/** A film's dates and the day TMDB gave them. */
export interface DatedReleases {
  readonly releases: ReadonlyArray<CountryRelease>
  /** `YYYY-MM-DD`. */
  readonly fetchedOn: string
}

const datedReleases = (answer: CachedAnswer): DatedReleases => ({
  releases: countryReleases(field(answer.body, 'results')),
  fetchedOn: answer.fetchedOn,
})

/** The TMDB id a film's /find gave; `null` when TMDB has no such film. */
const movieIdOf = (answer: CachedAnswer): string | null => {
  const found = foundOf(answer)
  const id = idOf(found)
  return found?.path === '/movie' && id !== undefined ? String(id) : null
}

/** How long the Estreou trusts that TMDB does not have a film: it may learn
 * of one about to open (#3834). */
const UNKNOWN_DAYS = 3

/** Whether a /find still says which film it is, or that TMDB has none. */
const isKnownStill = (answer: CachedAnswer, today: string) =>
  movieIdOf(answer) !== null || today < addDays(answer.fetchedOn, UNKNOWN_DAYS)

/** A film's /find: its key, path and parameters. */
const findRequest = (tconst: string) =>
  [
    `find-${tconst}-pt-BR`,
    `/find/${tconst}`,
    { external_source: 'imdb_id', language: 'pt-BR' },
  ] as const

/** `cachedReleaseDates`, in two reads of the cache. */
const cachedReleaseDatesIn =
  (cache: SourceCache['Service']) => (tconsts: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const { today } = yield* Run
      const read = (keys: ReadonlyArray<string>) =>
        cache.readMany(SEARCH.folder, keys, today)
      const findKey = (tconst: string) => `find-${tconst}-pt-BR`
      const found = yield* read(tconsts.map(findKey))
      const ids = new Map(
        tconsts.flatMap((tconst) => {
          const answer = found.get(findKey(tconst))
          return answer === undefined || !isKnownStill(answer, today)
            ? []
            : [[tconst, movieIdOf(answer)]]
        }),
      )
      const dates = yield* read(
        [...ids.values()].flatMap((id) => (id ? [`estreia-${id}-BR`] : [])),
      )
      const out = new Map<string, DatedReleases | null>()
      for (const [tconst, id] of ids) {
        const answer = id === null ? null : dates.get(`estreia-${id}-BR`)
        if (answer !== undefined)
          out.set(tconst, answer && datedReleases(answer))
      }
      return out
    })

/** TMDB gave no answer about a film; `failed` is how (`failureKind`). */
interface Unanswered {
  readonly failed: string
}

/** `todaysReleases`: a cached answer of another day is asked again. */
const todaysReleasesWith =
  (ask: ReturnType<typeof askWith>) =>
  (
    tconst: string,
  ): Effect.Effect<DatedReleases | null | Unanswered, SourceError, Run> =>
    Effect.gen(function* () {
      const run = yield* Run
      // On and off by itself: TMDB may refuse one film and answer the next.
      const own = `${RELEASE_DATES.id}-${tconst}`
      const unanswered = Effect.map(
        run.failureOf(own),
        (failed): Unanswered => ({ failed: failed ?? 'failed' }),
      )
      const found = yield* ask(
        { ...POSTERS, id: own },
        ...findRequest(tconst),
        1,
        (cached) => isKnownStill(cached, run.today),
      )
      if (found === undefined || !isKnownStill(found, run.today))
        return yield* unanswered
      const id = movieIdOf(found)
      if (id === null) return null
      const answer = yield* ask(
        { ...RELEASE_DATES, id: own },
        `estreia-${id}-BR`,
        `/movie/${id}/release_dates`,
        {},
        1,
        ({ fetchedOn }) => fetchedOn === run.today,
      )
      // TMDB did not answer: `ask` gives the old one back.
      return answer?.fetchedOn === run.today
        ? datedReleases(answer)
        : yield* unanswered
    })

/** Days from today, either way, in which a date is kept for one day. */
const NEAR_DAYS = 14
/** Days after a date in which it is kept for a week: the digital release
 * comes after the cinemas. */
const JUST_OUT_DAYS = 90

/** For how many days `releases` are good on `today` (#4133): Brazil's dates
 * decide or, with none, every country's. One near today may still move, so
 * it is kept for a day; one further ahead or just past, for a week. */
export const datesKeptFor = (
  releases: ReadonlyArray<CountryRelease>,
  today: string,
): number => {
  const brazil = releases.filter(({ country }) => country === 'BR')
  const dates = (brazil.length > 0 ? brazil : releases).map(({ date }) => date)
  const since = (days: number) => {
    const first = addDays(today, -days)
    return dates.filter((date) => date >= first)
  }
  const lastNear = addDays(today, NEAR_DAYS)
  if (since(NEAR_DAYS).some((date) => date <= lastNear)) return 1
  return since(JUST_OUT_DAYS).length > 0 ? 7 : RELEASE_DATES.validityDays
}

const datesOf = (answer: CachedAnswer | undefined) =>
  countryReleases(field(answer?.body, 'results'))

/** The `estreia-<id>-BR` request, asked again when its dates are due. */
const datesRequest = (id: string, today: string) =>
  [
    RELEASE_DATES,
    `estreia-${id}-BR`,
    `/movie/${id}/release_dates`,
    {},
    1,
    (cached: CachedAnswer) =>
      today < addDays(cached.fetchedOn, datesKeptFor(datesOf(cached), today)),
  ] as const

/** How long a page waits for newer dates than those it has. */
const DATES_WAIT = '1 second'

/** The `extras-<id>` request (#563, #1403): one page, asked again when
 * the cached answer is from before #1403. */
const extrasRequest = (id: string) =>
  [
    POSTERS,
    `extras-${id}`,
    `/movie/${id}`,
    {
      language: 'pt-BR',
      append_to_response:
        'credits,release_dates,images,alternative_titles,keywords,recommendations',
      include_image_language: 'pt,null,en',
    },
    1,
    isCurrentExtras,
  ] as const

/** The `extras-tv-<id>` request (#3178, #3813). */
const showExtrasRequest = (id: string) =>
  [
    POSTERS,
    `extras-tv-${id}`,
    `/tv/${id}`,
    {
      language: 'pt-BR',
      append_to_response: 'credits,images,aggregate_credits',
      include_image_language: 'pt,null,en',
    },
  ] as const

const showSeasonsKey = (tmdbId: number) => `temporadas-tv-${tmdbId}`
const offersKey = (tmdbId: number) => `provedores-tv-${tmdbId}-BR`

/** The TMDB id of the show a /find answered; undefined for a film or none. */
const showIdOf = (answer: CachedAnswer | undefined) => {
  const found = foundOf(answer)
  return found?.path === '/tv' ? Number(idOf(found)) || undefined : undefined
}

/** How long a page waits for a show's extras (#3178). */
const SHOW_EXTRAS_WAIT = '1 second'

/** The TMDB ids of a collection's films (`parts`), in TMDB's order. */
const partsOf = (answer: CachedAnswer | undefined) =>
  answer === undefined || !truthy(answer.body)
    ? null
    : list(field(answer.body, 'parts'))
        .map((film) => Number(field(film, 'id')))
        .filter((part) => Number.isInteger(part) && part > 0)

/** Whether the cache holds the film's extras from before #1403; never asks
 * TMDB nor creates the cache. */
const staleExtrasIn = (cache: SourceCache['Service'], tconst: string) =>
  Effect.gen(function* () {
    if (!TCONST.test(tconst)) return false
    const { today } = yield* Run
    const found = foundOf(
      yield* cache.peek(POSTERS.folder, `find-${tconst}-pt-BR`, today),
    )
    const id = idOf(found)
    if (found?.path !== '/movie' || id === undefined) return false
    const cached = yield* cache.peek(POSTERS.folder, `extras-${id}`, today)
    return cached !== undefined && !isCurrentExtras(cached)
  })

/** The kept extras of each show among `tconsts`; never asks TMDB. */
const showExtrasIn = (
  cache: SourceCache['Service'],
  tconsts: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const read = (keys: ReadonlyArray<string>) =>
      cache.readMany(POSTERS.folder, keys, today)
    const finds = yield* read(tconsts.map((id) => `find-${id}-pt-BR`))
    const shows = tconsts.flatMap((tconst) => {
      const found = foundOf(finds.get(`find-${tconst}-pt-BR`))
      const id = idOf(found)
      return found?.path === '/tv' && id !== undefined
        ? [{ tconst, key: `extras-tv-${id}` }]
        : []
    })
    const extras = yield* read(shows.map((show) => show.key))
    return shows.flatMap(({ tconst, key }) => {
      const answer = extras.get(key)
      return answer === undefined ? [] : [[tconst, answer] as const]
    })
  })

/** The pictures of each show whose extras the cache holds (#3178). */
const showArtIn = (
  cache: SourceCache['Service'],
  tconsts: ReadonlyArray<string>,
) =>
  Effect.map(
    showExtrasIn(cache, tconsts),
    (kept) =>
      new Map(
        kept.flatMap(([tconst, { body }]) => {
          const art = { backdrop: backdropOf(body), logo: logoOf(body) }
          return art.backdrop === null && art.logo === null
            ? []
            : [[tconst, art] as const]
        }),
      ),
  )

/** An episode in TMDB's list of a season. */
export interface ListedEpisode extends EpisodeDetails {
  /** TMDB's own season and number. */
  readonly place: { readonly season: number; readonly number: number }
}

/** How many episodes each regular season has, in order. */
export type SeasonSizes = ReadonlyMap<number, number>

/** `undefined` with no answer or no season. */
const seasonSizesOf = (
  answer: CachedAnswer | undefined,
): SeasonSizes | undefined => {
  const sizes = list(field(answer?.body, 'seasons'))
    .map(
      (row) =>
        [
          Number(field(row, 'season_number')),
          Number(field(row, 'episode_count')),
        ] as const,
    )
    .filter(([season, size]) => season > 0 && size > 0)
    .toSorted(([a], [b]) => a - b)
  return sizes.length === 0 ? undefined : new Map(sizes)
}

const seasonNamesOf = (
  answer: CachedAnswer | undefined,
): ReadonlyMap<number, string> =>
  new Map(
    list(field(answer?.body, 'seasons')).flatMap((row) => {
      const name = pyStrip(jsonText(field(row, 'name')))
      return name === ''
        ? []
        : [[Number(field(row, 'season_number')), name] as const]
    }),
  )
/** What TMDB last said of a show, as kept here. */
interface KeptShow {
  readonly sizes: SeasonSizes
  readonly ended: boolean
  /** The day of the answer. */
  readonly fetchedOn: string
}

const showEnded = ({ body }: CachedAnswer) =>
  ['Ended', 'Canceled'].includes(jsonText(field(body, 'status')))

/** An episode with the day it airs, as TMDB dates it. */
interface AiringEpisode {
  readonly season: number
  readonly number: number
  readonly day: string
}

/** The dates of a Série de TV (#3961), without the specials. */
export interface Airings {
  /** The day TMDB gave them. */
  readonly fetchedOn: string
  readonly premieres: ReadonlyArray<{
    readonly season: number
    readonly day: string
  }>
  /** The last one to air and the next, where TMDB dates them. */
  readonly episodes: ReadonlyArray<AiringEpisode>
}

const airingsOf = ({ body, fetchedOn }: CachedAnswer): Airings => {
  const datedRow = (row: unknown) => {
    const season = Number(field(row, 'season_number'))
    const day = jsonText(field(row, 'air_date'))
    return season > 0 && DATE.test(day) ? [{ season, day }] : []
  }
  return {
    fetchedOn,
    premieres: list(field(body, 'seasons')).flatMap(datedRow),
    episodes: [
      field(body, 'last_episode_to_air'),
      field(body, 'next_episode_to_air'),
    ].flatMap((row) =>
      datedRow(row).map((at) => ({
        ...at,
        number: Number(field(row, 'episode_number')),
      })),
    ),
  }
}

/** How many days the dates of a show serve before they are read again: one
 * that is over may still come back. */
const airingDays = (answer: CachedAnswer) => (showEnded(answer) ? 7 : 1)

/** An Episódio as TMDB lists it for an added show, by TMDB's number. */
export interface TmdbEpisode {
  readonly tmdbId: number
  readonly season: number
  readonly number: number
  /** Empty with none. */
  readonly title: string
  readonly date: string | null
  readonly runtime: number | null
}

const positive = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) > 0

const DAY = /^\d{4}-\d{2}-\d{2}$/

const exactDay = (date: string) =>
  DAY.test(date) &&
  Number.isFinite(Date.parse(date)) &&
  addDays(date, 0) === date

/** The numbered episodes of a season in TMDB's answer, each place once. */
const seasonEpisodes = (body: unknown, season: number): TmdbEpisode[] => {
  const byNumber = new Map<number, TmdbEpisode>()
  for (const row of list(field(body, 'episodes'))) {
    const tmdbId = field(row, 'id')
    const number = field(row, 'episode_number')
    if (field(row, 'season_number') !== season) continue
    if (!positive(tmdbId) || !positive(number) || byNumber.has(number)) continue
    const date = jsonText(field(row, 'air_date'))
    const runtime = field(row, 'runtime')
    byNumber.set(number, {
      tmdbId,
      season,
      number,
      title: jsonText(field(row, 'name')).trim(),
      date: exactDay(date) ? date : null,
      runtime: positive(runtime) ? runtime : null,
    })
  }
  return [...byNumber.values()]
}

function seasonFresh(
  fetchedOn: string,
  today: string,
  rows: ReadonlyMap<number, EpisodeDetails>,
  expected: number,
) {
  if (fetchedOn === today) return true
  if (rows.size < expected || addDays(fetchedOn, POSTERS.validityDays) <= today)
    return false
  return [...rows.values()].every(
    (episode) => episode.airDate && episode.airDate < fetchedOn,
  )
}

function episodeCredits(row: unknown) {
  const names = (people: readonly unknown[]) => [
    ...new Set(
      people
        .map((person) => jsonText(field(person, 'name')).trim())
        .filter(Boolean),
    ),
  ]
  const crew = list(field(row, 'crew'))
  const byJob = (...jobs: string[]) =>
    names(
      crew.filter((person) => jobs.includes(jsonText(field(person, 'job')))),
    )
  const directors = byJob('Director')
  const writers = byJob('Writer', 'Screenplay', 'Teleplay', 'Story')
  const guests = names(list(field(row, 'guest_stars')))
  return {
    ...(directors.length && { directors }),
    ...(writers.length && { writers }),
    ...(guests.length && { guests }),
  }
}

function listedEpisodes(body: unknown, season: number) {
  const details = new Map<number, ListedEpisode>()
  for (const row of list(field(body, 'episodes'))) {
    const number = field(row, 'episode_number')
    if (field(row, 'season_number') !== season || typeof number !== 'number')
      continue
    const title = jsonText(field(row, 'name')).trim()
    const synopsis = jsonText(field(row, 'overview')).trim()
    const still = jsonText(field(row, 'still_path'))
    const date = jsonText(field(row, 'air_date'))
    const year = Number(date.slice(0, 4))
    details.set(number, {
      place: { season, number },
      ...episodeCredits(row),
      ...(exactDay(date) && { airDate: date }),
      ...(title && { title }),
      ...(synopsis && { synopsis }),
      ...(still.startsWith('/') && {
        // As wide as the episode's card, which leads with it (#2976).
        still: 'https://image.tmdb.org/t/p/w780' + still,
      }),
      ...(year > 0 && { year }),
    })
  }
  return details
}

export class Tmdb extends Context.Service<
  Tmdb,
  {
    readonly season: (
      show: string,
      season: number,
      language?: 'pt-BR' | 'en-US',
      expected?: number,
    ) => Effect.Effect<ReadonlyMap<number, ListedEpisode>, SourceError, Run>
    /** A Série de TV's TMDB id; `undefined` with no answer. */
    readonly tvId: (
      show: string,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** How TMDB splits a Série de TV; `undefined` with no answer. The
     * answer is the one the extras come from. */
    readonly seasonSizes: (
      show: string,
    ) => Effect.Effect<SeasonSizes | undefined, SourceError, Run>
    /** What TMDB calls each season in pt-BR, from the same answer; many only count, as "Temporada 2". */
    readonly seasonNames: (
      show: string,
    ) => Effect.Effect<ReadonlyMap<number, string>, SourceError, Run>
    /** `seasonSizes` when an earlier request cached it; never asks TMDB nor
     * creates the cache. */
    readonly cachedSeasonSizes: (
      show: string,
    ) => Effect.Effect<SeasonSizes | undefined, SourceError, Run>
    /** What an earlier request kept of a show; `undefined` when TMDB never
     * answered with its seasons. Never asks TMDB. */
    readonly keptShow: (
      show: string,
    ) => Effect.Effect<KeptShow | undefined, SourceError, Run>
    /** The film search's results; `undefined` when TMDB is out. */
    readonly movies: (
      title: string,
      year: number,
    ) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>
    readonly series: (
      title: string,
      year: number,
    ) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>
    /** The film search's results if an earlier request cached them; never
     * asks TMDB nor creates the cache. */
    readonly cachedMovies: (
      title: string,
      year: number,
    ) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>
    /** The film's tconst, from its TMDB id. */
    readonly imdbId: (
      tmdbId: string | number,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** A Série de TV's tconst, from its TMDB id. */
    readonly tvImdbId: (
      tmdbId: number,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** A Série de TV's tconst from its TheTVDB id (#517), digits only: the
     * /find's first show, then its external ids; `undefined` with no
     * answer. */
    readonly showImdbId: (
      tvdbId: string,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** Whether TMDB has the title as an adult one (#4197), by the first of
     * its numbers it knows; `null` when it knows none, or is out. */
    readonly adult: (title: {
      readonly kind: 'film' | 'show'
      readonly imdb?: string | undefined
      readonly tvdb?: string | undefined
      readonly tmdb?: string | undefined
    }) => Effect.Effect<boolean | null, SourceError, Run>
    /** A list of TMDB's films in Brazil, every page, in pt-BR; `undefined`
     * when TMDB is out. */
    readonly releases: (
      list: ReleaseList,
    ) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>
    /** The Séries de TV whose first season opens from `from` to `to`
     * (#4082), in pt-BR, the most popular first: those a service offers in
     * Brazil, or the first `popular` of all; `undefined` when TMDB is out. */
    readonly showPremieres: (
      window: Window,
      which: 'on-service' | { readonly popular: number },
    ) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>
    /** The Séries de TV with an episode airing from `from` to `to` (#4085),
     * as `showPremieres` gives the ones that open. */
    readonly airingShows: (
      window: Window,
      which: 'on-service' | { readonly popular: number },
    ) => Effect.Effect<ReadonlyArray<unknown> | undefined, SourceError, Run>
    /** TMDB's sheet of a show with its `seasons` and its IMDb id (#4085), in
     * pt-BR, kept a week; `undefined` with no answer. */
    readonly showSeasons: (
      tmdbId: number,
    ) => Effect.Effect<unknown, SourceError, Run>
    /** `showSeasons` of a show by its tconst; `null` when TMDB has no such
     * show, `undefined` with no answer. */
    readonly showSeasonsOf: (
      tconst: string,
    ) => Effect.Effect<unknown, SourceError, Run>
    /** What `showSeasonsOf` would say of each show without asking TMDB; one
     * it would ask about is not in the map. */
    readonly cachedShowSeasons: (
      tconsts: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, unknown>, SourceError, Run>
    /** The TMDB ids whose `premiereWatchProviders` the cache holds. */
    readonly cachedOffers: (
      tmdbIds: ReadonlyArray<number>,
    ) => Effect.Effect<ReadonlySet<number>, SourceError, Run>
    /** `tvImdbId` for the show premieres, which warn as their own. */
    readonly premiereImdbId: (
      tmdbId: number,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** Every regular Episódio of a Série de TV (#4083), in pt-BR; `undefined`
     * when TMDB is out or leaves out a season it says there is. One question
     * brings the first five seasons. */
    readonly showEpisodes: (
      tmdbId: number,
    ) => Effect.Effect<ReadonlyArray<TmdbEpisode> | undefined, SourceError, Run>
    /** The IMDb id of an Episódio of the show `tmdbId`; `undefined` with none,
     * no answer, or an answer about another one. */
    readonly episodeImdbId: (
      tmdbId: number,
      episode: Pick<TmdbEpisode, 'tmdbId' | 'season' | 'number'>,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** Where to watch a show premiere in Brazil (#4084), the same entry as
     * `watchProviders`; null with no answer. */
    readonly premiereWatchProviders: (
      tmdbId: number,
    ) => Effect.Effect<WatchProviders | null, SourceError, Run>
    /** A Lançamento's Brazilian theatrical date (#1971), `YYYY-MM-DD`;
     * `null` with no answer or no BR date. */
    readonly releaseDateBr: (
      tmdbId: number,
    ) => Effect.Effect<string | null, SourceError, Run>
    /** `known`, a film's dates, or what TMDB says now when they are near
     * today and due (#4133). They stay with no answer, or a slow one. */
    readonly currentReleases: (
      tconst: string,
      known: ReadonlyArray<CountryRelease>,
    ) => Effect.Effect<ReadonlyArray<CountryRelease>, SourceError, Run>
    /** The dates of every country the Lançamentos read for the film, when
     * the cache has them (#3812); never asks TMDB nor creates the cache. */
    readonly cachedReleases: (
      tconst: string,
    ) => Effect.Effect<
      ReadonlyArray<CountryRelease> | undefined,
      SourceError,
      Run
    >
    /** What the cache has of the films' dates, for the Estreou (#3834): null
     * for a film TMDB does not have, absent for one to ask about. Never asks
     * TMDB nor creates the cache. */
    readonly cachedReleaseDates: (
      tconsts: ReadonlyArray<string>,
    ) => Effect.Effect<
      ReadonlyMap<string, DatedReleases | null>,
      SourceError,
      Run
    >
    /** The film's dates as TMDB gives them today, whatever the cache's
     * validity; null when TMDB does not have the film. One film it does not
     * answer for leaves the others to be asked. */
    readonly todaysReleases: (
      tconst: string,
    ) => Effect.Effect<DatedReleases | null | Unanswered, SourceError, Run>
    /** `imdbId` for the Lançamentos, which warn as their own. */
    readonly releaseImdbId: (
      tmdbId: string | number,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** The runtime in minutes; `undefined` with no answer or no value. */
    readonly runtime: (
      tmdbId: string | number,
    ) => Effect.Effect<number | undefined, SourceError, Run>
    /** Directors, runtime, countries, original language and the pt-BR
     * synopsis of a TMDB film; null with no answer. */
    readonly details: (
      tmdbId: string | number,
    ) => Effect.Effect<TmdbMovie | null, SourceError, Run>
    /** The same sheet, of a Série de TV; the answer is the one its extras
     * come from. */
    readonly showDetails: (
      tmdbId: number,
    ) => Effect.Effect<TmdbMovie | null, SourceError, Run>
    /** The sheet of a film or of a Série de TV, by IMDb id. */
    readonly detailsByImdbId: (
      tconst: string,
    ) => Effect.Effect<TmdbMovie | null, SourceError, Run>
    /** Whether the search went off in this request (the import tells "no
     * answer" from "not found" by it). */
    readonly searchDisabled: Effect.Effect<boolean, never, Run>
    /** Poster, Portuguese title and overview, from one pt-BR lookup. */
    readonly card: (tconst: string) => Effect.Effect<Card, SourceError, Run>
    /** Batched `card` lookup: reads cached `/find/<id>` entries in one
     * `SourceCache` query (or in-memory LRU) and only fetches misses. */
    readonly cards: (
      tconsts: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, Card>, SourceError, Run>
    /** What the title is, from the card's lookup; `null` with no answer or
     * a tconst that is neither a film's nor a Série de TV's there. */
    readonly found: (
      tconst: string,
    ) => Effect.Effect<FoundTitle | null, SourceError, Run>
    /** The title's original language, from the card's lookup; undefined with
     * no answer, or one of more than one title (#6130). */
    readonly originalLanguage: (
      tconst: string,
    ) => Effect.Effect<string | undefined, SourceError, Run>
    /** The pt-BR title and the original one, from the card's lookup;
     * `null` with no answer or no title. */
    readonly titles: (
      tconst: string,
    ) => Effect.Effect<FoundTitles | null, SourceError, Run>
    /** The official YouTube trailer's link, from the card's lookup and the
     * film's videos; `null` with no answer or no trailer. */
    readonly trailer: (
      tconst: string,
    ) => Effect.Effect<string | null, SourceError, Run>
    /** That trailer and the title's other videos, from the same answer
     * (#3838); neither with no answer. */
    readonly videos: (
      tconst: string,
    ) => Effect.Effect<TitleVideos, SourceError, Run>
    /** A show's content rating, BR first, then US; `undefined` for a
     * film, with no answer or with neither. */
    readonly contentRating: (
      tconst: string,
    ) => Effect.Effect<TmdbAgeRating | undefined, SourceError, Run>
    /** The pt-BR overview of the card's lookup, else the English one of
     * the film it gave; `null` with no answer or no overview. */
    readonly synopsis: (
      tconst: string,
    ) => Effect.Effect<Synopsis | null, SourceError, Run>
    /** Where to watch the film in Brazil, from the card's lookup and the
     * film it gave; null with no answer or a film TMDB does not know, all
     * kinds empty when TMDB has no entry for Brazil. */
    readonly watchProviders: (
      tconst: string,
    ) => Effect.Effect<WatchProviders | null, SourceError, Run>
    /** Where to watch a Lançamento in Brazil, by its TMDB movie id
     * (#1543), the same entry as `watchProviders`; null with no answer. */
    readonly releaseWatchProviders: (
      tmdbId: number,
    ) => Effect.Effect<WatchProviders | null, SourceError, Run>
    /** The streaming services of Brazil, the most common first; null with
     * no answer. Cached 7 days, as where to watch. */
    readonly streamingServices: Effect.Effect<
      ReadonlyArray<StreamingService> | null,
      SourceError,
      Run
    >
    /** A name's photo, birth and biography (#1536) and her titles (#3819),
     * found by her IMDb id (nm...), else by her Wikidata id, or by TMDB's
     * own; `null` when TMDB does not know her or is out. Fails
     * `rate_limited` past `UNKNOWN_PER_MINUTE`, as `company` does. */
    readonly person: (
      who: TmdbPersonRef,
    ) => Effect.Effect<TmdbPersonEntry | null, SourceError, Run>
    /** A studio by TMDB's number (#3819); `null` when TMDB does not know it
     * or is out. */
    readonly company: (
      number: TmdbNumber,
    ) => Effect.Effect<TmdbCompany | null, SourceError, Run>
    /** Keeps "nothing found" for a day in the place of TMDB's answer about
     * someone with no title in the Catálogo: any number has one, and it is
     * large. */
    readonly forget: (
      kind: 'person' | 'company',
      tmdbId: number,
    ) => Effect.Effect<void, SourceError, Run>
    /** The same person's photo alone, from the one lookup that finds her:
     * a list of names asks for many (#3194). */
    readonly personPhoto: (ids: {
      readonly imdb: string | null
      readonly wikidata: string
    }) => Effect.Effect<string | null, SourceError, Run>
    /** Cast, main crew, studios, BR certification, backdrop and BR titles, from the card's
     * lookup and the film's extras; `null` with no answer. */
    readonly extras: (
      tconst: string,
    ) => Effect.Effect<Extras | null, SourceError, Run>
    /** Cast, main crew, studios and backdrop of a Série de TV (#3178); `null` for a film and
     * with no answer. A slow answer is `null` too, with a warning, and goes
     * to the cache when it comes. */
    readonly showExtras: (
      tconst: string,
    ) => Effect.Effect<Extras | null, SourceError, Run>
    /** The dated answer for all voice roles and original names, before the page's cast limit. */
    readonly animeCredits: (
      tconst: string,
    ) => Effect.Effect<CachedAnswer | undefined, SourceError, Run>
    /** A Série de TV's Brazilian rating; `null` for a film and with none. */
    readonly showCertificationBr: (
      tconst: string,
    ) => Effect.Effect<ClassIndRating | null, SourceError, Run>
    /** What a film joins the Catálogo with: `extras`, asked again when the
     * answer kept is of another day and has no Brazilian rating. */
    readonly joiningFilmExtras: (
      tconst: string,
    ) => Effect.Effect<Extras | null, SourceError, Run>
    /** What a Série de TV joins the Catálogo with (#4082): its extras, waited
     * for, and its Brazilian rating, asked again as a film's; `null` when
     * either was not answered. */
    readonly joiningShowExtras: (
      tmdbId: number,
    ) => Effect.Effect<Extras | null, SourceError, Run>
    /** Everyone behind the camera (#3814), from the same answer the extras
     * and `showExtras` read; nobody with no answer. */
    readonly fullCrew: (
      tconst: string,
    ) => Effect.Effect<ReadonlyArray<TmdbCrewMember>, SourceError, Run>
    /** TMDB's id of a person, from the lookup of her page; `undefined` when
     * it does not know her or is out. */
    readonly personId: (ids: {
      readonly imdb: string | null
      readonly wikidata: string
    }) => Effect.Effect<number | undefined, SourceError, Run>
    /** The pictures of each Série de TV whose extras are cached; never asks
     * TMDB nor creates the cache. */
    readonly cachedShowArt: (
      tconsts: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, TitleArt>, SourceError, Run>
    /** Reads the show's extras again when their dates are not of today
     * (#3961). The kept ones stay when TMDB does not answer. */
    readonly refreshAirings: (
      tconst: string,
    ) => Effect.Effect<void, SourceError, Run>
    /** The dates of each Série de TV whose extras are cached; never asks
     * TMDB nor creates the cache. */
    readonly cachedAirings: (
      tconsts: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyMap<string, Airings>, SourceError, Run>
    /** Of `tconsts`, the ones a cached answer says TMDB does not know; never
     * asks TMDB nor creates the cache. */
    readonly cachedUnknown: (
      tconsts: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyArray<string>, SourceError, Run>
    /** Whether the cache holds the film's extras from before #1403, which
     * `extras` asks again; never asks TMDB nor creates the cache. */
    readonly staleExtras: (
      tconst: string,
    ) => Effect.Effect<boolean, SourceError, Run>
    /** The TMDB ids of a collection's films (`parts`), in TMDB's order;
     * `null` with no answer. */
    readonly collectionParts: (
      id: number,
    ) => Effect.Effect<ReadonlyArray<number> | null, SourceError, Run>
  }
>()('@filmes/engine/sources/Tmdb') {
  static readonly layer: Layer.Layer<
    Tmdb,
    never,
    Environment | SourceCache | Transport
  > = Layer.effect(
    Tmdb,
    Effect.gen(function* () {
      const obtain = yield* makeObtain
      const cache = yield* SourceCache
      const scope = yield* Effect.scope

      const { sourceKeys } = yield* Environment
      let unknown = { since: 0, asked: 0 }
      /** Counts a question about `number`, unless a title credits it or the
       * cache answers it. */
      const admit = (
        profile: SourceProfile,
        key: string,
        { credited }: TmdbNumber,
      ) =>
        Effect.gen(function* () {
          const run = yield* Run
          if (
            credited ||
            sourceKeys[profile.keyVariable] === undefined ||
            (yield* run.isSourceDisabled(profile.id)) ||
            (yield* cache.read(profile.folder, key, run.today)) !== undefined
          )
            return
          const now = yield* Clock.currentTimeMillis
          if (now - unknown.since >= MINUTE_MS)
            unknown = { since: now, asked: 0 }
          if (unknown.asked >= UNKNOWN_PER_MINUTE)
            return yield* engineError(
              'rate_limited',
              'O TMDB já recebeu perguntas demais sobre quem não está no Catálogo; tente de novo em um minuto',
            )
          unknown.asked += 1
        })

      const ask = askWith(obtain)
      const readingSeasons = new Map<
        string,
        Fiber.Fiber<CachedAnswer | undefined, SourceError>
      >()
      /** A season in flight is shared by page reads and the daily refresh. An
       * answer that lists nothing never replaces one that `had` episodes. */
      const keptShow = Effect.fnUntraced(function* (show: string) {
        const { today } = yield* Run
        const peek = (key: string) => cache.peek(POSTERS.folder, key, today)
        const found = foundOf(yield* peek(`find-${show}-pt-BR`))
        const id = idOf(found)
        if (found?.path !== '/tv' || id === undefined) return undefined
        const answer = yield* peek(`extras-tv-${id}`)
        const sizes = seasonSizesOf(answer)
        if (!answer || !sizes) return undefined
        return { sizes, ended: showEnded(answer), fetchedOn: answer.fetchedOn }
      })
      const refreshSeason = Effect.fnUntraced(function* (
        key: string,
        path: string,
        language: 'pt-BR' | 'en-US',
        had: boolean,
      ) {
        const run = yield* Run
        let reading = readingSeasons.get(key)
        if (!reading) {
          let emptied = false
          const refresh = ask(
            POSTERS,
            key,
            path,
            { language },
            1,
            (cached) => cached.fetchedOn === run.today,
            (body) => {
              emptied = had && !list(field(body, 'episodes')).length
              return !emptied
            },
          ).pipe(
            Effect.tap(() =>
              Effect.flatMap(run.failure, (failed) => {
                const failure = failed ?? (emptied ? 'empty' : undefined)
                return failure
                  ? Effect.logWarning(`season refresh: ${failure}`)
                  : Effect.void
              }),
            ),
            Effect.tapError((error) =>
              Effect.logWarning(`season refresh: ${error._tag}`),
            ),
          )
          reading = yield* Effect.forkIn(refresh, scope)
          readingSeasons.set(key, reading)
          reading.addObserver(() => readingSeasons.delete(key))
        }
        return reading
      })
      /** Whether a read with no answer kept goes on without one: her page
       * never waits for the English of a season it has in Portuguese. */
      const answeredLater = Effect.fnUntraced(function* (
        key: string,
        brazilian: string,
      ) {
        const page = yield* PageSeason
        if (!page) return false
        const asked = page.asked.has(brazilian)
        page.asked.add(key)
        if (asked || key === brazilian) return false
        const kept = yield* cache.peek(POSTERS.folder, brazilian, '0001-01-01')
        page.englishLater = kept !== undefined
        return page.englishLater
      })
      const search = searchWith(ask)
      const finding = new Map<string, Deferred.Deferred<void>>()
      /** Which title it is on TMDB, asked once by the reads that need it at
       * the same time: the others wait and find the answer in the cache, or
       * ask for themselves when the first got none. */
      const find = Effect.fnUntraced(function* (tconst: string) {
        if (!TCONST.test(tconst)) return undefined
        const asked = ask(POSTERS, ...findRequest(tconst))
        if (yield* KeptAnswersOnly) return yield* asked
        return yield* Effect.uninterruptibleMask((restore) => {
          const running = finding.get(tconst)
          if (running)
            return restore(Effect.andThen(Deferred.await(running), asked))
          const done = Deferred.makeUnsafe<void>()
          finding.set(tconst, done)
          return Effect.ensuring(
            restore(asked),
            Effect.sync(() => {
              finding.delete(tconst)
              Deferred.doneUnsafe(done, Exit.void)
            }),
          )
        })
      })

      const findTvdb = (tvdbId: string) =>
        ask(SEARCH, `find-tvdb-${tvdbId}`, `/find/${tvdbId}`, {
          external_source: 'tvdb_id',
        })

      const sheet = (tmdbId: string | number) => {
        const id = String(tmdbId)
        if (!TMDB_ID.test(id)) return Effect.undefined
        return ask(SEARCH, `ficha-${id}`, `/movie/${id}`, {
          language: 'pt-BR',
          append_to_response: 'credits',
        })
      }

      /** The /find that knows the person: by her IMDb id, else by her
       * Wikidata id; `undefined` when neither does. */
      const findPerson = ({
        imdb,
        wikidata,
      }: {
        readonly imdb: string | null
        readonly wikidata: string
      }) =>
        Effect.gen(function* () {
          const ids: ReadonlyArray<readonly [string, string]> = [
            ...(imdb !== null && NCONST.test(imdb)
              ? [[imdb, 'imdb_id'] as const]
              : []),
            ...(QID.test(wikidata) ? [[wikidata, 'wikidata_id'] as const] : []),
          ]
          for (const [id, source] of ids) {
            const answer = yield* ask(
              PEOPLE,
              `find-${id}-pt-BR`,
              `/find/${id}`,
              { external_source: source, language: 'pt-BR' },
            )
            if (foundPersonId(answer?.body) !== undefined) return answer?.body
          }
          return undefined
        })

      /** TMDB's number of who is asked about; her own, once `admit` lets it. */
      const personIdOf = (who: TmdbPersonRef) =>
        'tmdbId' in who
          ? Effect.as(
              admit(PEOPLE, personKeys(who.tmdbId)[0], who),
              String(who.tmdbId),
            )
          : Effect.map(findPerson(who), foundPersonId)

      /** The page of a Série de TV on TMDB, with its seasons. */
      const showExtras = (show: string) =>
        Effect.gen(function* () {
          const found = foundOf(yield* find(show))
          const id = idOf(found)
          if (found?.path !== '/tv' || id === undefined) return undefined
          return yield* ask(...showExtrasRequest(id))
        })

      const videos = (tconst: string) =>
        Effect.gen(function* () {
          const found = foundOf(yield* find(tconst))
          const id = idOf(found)
          if (found === undefined || id === undefined)
            return videosOf(undefined)
          return videosOf(
            yield* ask(
              POSTERS,
              `videos-${found.prefix}${id}`,
              `${found.path}/${id}/videos`,
              {
                language: 'pt-BR',
                include_video_language: 'pt,en',
              },
            ),
          )
        })

      /** One TMDB has no IMDb id of yet is asked about again each day: a new
       * show gets it after TMDB lists it. */
      const tvImdbId = (id: string | number, profile = SEARCH) =>
        Effect.gen(function* () {
          const { today } = yield* Run
          const answer = yield* ask(
            profile,
            `externos-tv-${id}`,
            `/tv/${id}/external_ids`,
            {},
            1,
            (cached) =>
              imdbIdOf(cached) !== undefined || cached.fetchedOn === today,
          )
          return imdbIdOf(answer)
        })

      const showSheet = (tmdbId: string | number) =>
        ask(...showExtrasRequest(String(tmdbId)), 1, isCurrentShowExtras)

      const contentRatings = (
        id: string | number,
        current?: (cached: CachedAnswer) => boolean,
      ) => {
        const key = `classificacao-tv-${id}`
        return Effect.map(
          ask(POSTERS, key, `/tv/${id}/content_ratings`, {}, 1, current),
          (answer) => ({ answer, factId: `${POSTERS.folder}:${key}` }),
        )
      }

      const contentRating = (tconst: string) =>
        Effect.gen(function* () {
          const found = foundOf(yield* find(tconst))
          const id = idOf(found)
          if (found?.path !== '/tv' || id === undefined) return undefined
          const { answer, factId } = yield* contentRatings(id)
          return contentRatingOf(answer, factId)
        })

      /** The most voted titles of a studio. */
      const companyTitles = (id: number, kind: TmdbTitle['kind']) => {
        const path = kind === 'film' ? 'movie' : 'tv'
        return Effect.map(
          ask(
            COMPANIES,
            `estudio-${id}-${path}`,
            `/discover/${path}`,
            {
              with_companies: String(id),
              sort_by: 'vote_count.desc',
              include_adult: 'false',
              language: 'pt-BR',
            },
            COMPANY_PAGES,
          ),
          (answer) =>
            list(field(answer?.body, 'results'))
              .map((entry) => titleOf(entry, kind))
              .filter((title) => title !== null),
        )
      }

      const credits = Effect.fnUntraced(function* (tconst: string) {
        const found = foundOf(yield* find(tconst))
        const id = idOf(found)
        if (found === undefined || id === undefined) return undefined
        return yield* found.path === '/tv'
          ? ask(...showExtrasRequest(id), 1, isCurrentShowExtras)
          : ask(...extrasRequest(id))
      })
      /** Shows of `/discover/tv` with `date` in a window, the most popular
       * first: those on a service in Brazil, or the first of all. */
      const discoverShows =
        (key: string, date: 'first_air_date' | 'air_date') =>
        (
          { from, to }: Window,
          which: 'on-service' | { readonly popular: number },
        ) =>
          Effect.map(
            ask(
              PREMIERES,
              which === 'on-service'
                ? `${key}-servicos-BR`
                : `${key}-populares`,
              '/discover/tv',
              {
                [`${date}.gte`]: from,
                [`${date}.lte`]: to,
                sort_by: 'popularity.desc',
                include_adult: 'false',
                language: 'pt-BR',
                ...(which === 'on-service' && {
                  watch_region: 'BR',
                  with_watch_monetization_types: ANY_OFFER,
                }),
              },
              which === 'on-service'
                ? RELEASE_PAGES
                : Math.ceil(which.popular / PAGE_SIZE),
            ),
            (answer) =>
              which === 'on-service'
                ? results(answer)
                : results(answer)?.slice(0, which.popular),
          )

      const showSeasons = (tmdbId: number) =>
        Effect.map(
          ask(SHOW_SEASONS, showSeasonsKey(tmdbId), `/tv/${tmdbId}`, {
            language: 'pt-BR',
            append_to_response: 'external_ids',
          }),
          (answer) => answer?.body,
        )

      return Tmdb.of({
        movies: search('filme', '/search/movie', 'primary_release_year'),
        series: search('serie', '/search/tv', 'first_air_date_year'),
        cachedMovies: (title, year) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const key = searchKey('filme', title, year)
            return results(yield* cache.peek(SEARCH.folder, key, today))
          }),
        imdbId: imdbIdWith(ask, SEARCH),
        tvImdbId: (tmdbId) => tvImdbId(tmdbId),
        showImdbId: (tvdbId) =>
          Effect.gen(function* () {
            const found = foundOf(yield* findTvdb(tvdbId))
            const id = found?.path === '/tv' ? idOf(found) : undefined
            return id === undefined ? undefined : yield* tvImdbId(id)
          }),
        adult: ({ kind, imdb, tvdb, tmdb }) =>
          Effect.gen(function* () {
            const said = (entry: unknown) => {
              const adult = field(entry, 'adult')
              return typeof adult === 'boolean' ? adult : null
            }
            const byImdb =
              imdb === undefined
                ? null
                : said(foundOf(yield* find(imdb))?.entry)
            if (byImdb !== null) return byImdb
            const byTvdb =
              tvdb === undefined || kind === 'film'
                ? null
                : said(foundOf(yield* findTvdb(tvdb))?.entry)
            if (byTvdb !== null || tmdb === undefined || !TMDB_ID.test(tmdb))
              return byTvdb
            return said(
              (kind === 'film'
                ? yield* sheet(tmdb)
                : yield* ask(SEARCH, `adulto-tv-${tmdb}`, `/tv/${tmdb}`)
              )?.body,
            )
          }),
        releases: (which) =>
          Effect.map(
            ask(
              RELEASES,
              `lancamentos-${which}-BR`,
              `/movie/${which}`,
              {
                region: 'BR',
                language: 'pt-BR',
              },
              RELEASE_PAGES,
            ),
            results,
          ),
        showPremieres: discoverShows('estreias-tv', 'first_air_date'),
        airingShows: discoverShows('temporadas-novas', 'air_date'),
        showSeasons,
        showSeasonsOf: (tconst) =>
          Effect.gen(function* () {
            const answer = yield* find(tconst)
            const show = showIdOf(answer)
            if (show !== undefined) return yield* showSeasons(show)
            return answer === undefined ? undefined : null
          }),
        cachedShowSeasons: (tconsts) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const keyOf = (tconst: string) => `find-${tconst}-pt-BR`
            const finds = yield* cache.readMany(
              POSTERS.folder,
              tconsts.map(keyOf),
              today,
            )
            const known = tconsts.flatMap((tconst) => {
              const answer = finds.get(keyOf(tconst))
              return answer === undefined
                ? []
                : [[tconst, showIdOf(answer)] as const]
            })
            const sheets = yield* cache.readMany(
              SHOW_SEASONS.folder,
              known.flatMap(([, id]) =>
                id === undefined ? [] : [showSeasonsKey(id)],
              ),
              today,
            )
            return new Map(
              known.flatMap(([tconst, id]): Array<[string, unknown]> => {
                if (id === undefined) return [[tconst, null]]
                const sheet = sheets.get(showSeasonsKey(id))
                return sheet === undefined ? [] : [[tconst, sheet.body]]
              }),
            )
          }),
        cachedOffers: (tmdbIds) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const kept = yield* cache.readMany(
              PREMIERE_PROVIDERS.folder,
              tmdbIds.map(offersKey),
              today,
            )
            return new Set(tmdbIds.filter((id) => kept.has(offersKey(id))))
          }),
        premiereImdbId: (tmdbId) => tvImdbId(tmdbId, PREMIERE_IDS),
        showEpisodes: (tmdbId) =>
          Effect.gen(function* () {
            const askFrom = (first: number) => {
              const seasons = Array.from(
                { length: SEASONS_ASKED },
                (_, n) => first + n,
              )
              return ask(
                ADDED_EPISODES,
                `episodios-tv-${tmdbId}-${first}`,
                `/tv/${tmdbId}`,
                {
                  language: 'pt-BR',
                  append_to_response: seasons
                    .map((season) => `season/${season}`)
                    .join(','),
                },
              )
            }
            const answer = yield* askFrom(1)
            if (answer === undefined) return undefined
            const sizes = seasonSizesOf(answer) ?? new Map<number, number>()
            const parts = new Map([[1, answer.body]])
            const episodes: TmdbEpisode[] = []
            for (const season of sizes.keys()) {
              const first = season - ((season - 1) % SEASONS_ASKED)
              if (!parts.has(first))
                parts.set(first, (yield* askFrom(first))?.body)
              const listed = field(parts.get(first), `season/${season}`)
              if (list(field(listed, 'episodes')).length === 0) return undefined
              episodes.push(...seasonEpisodes(listed, season))
            }
            return episodes
          }),
        episodeImdbId: (tmdbId, { tmdbId: episode, season, number }) =>
          Effect.map(
            ask(
              ADDED_EPISODES,
              `externos-episodio-${episode}`,
              `/tv/${tmdbId}/season/${season}/episode/${number}/external_ids`,
            ),
            (answer) =>
              field(answer?.body, 'id') === episode
                ? imdbIdOf(answer)
                : undefined,
          ),
        premiereWatchProviders: (tmdbId) =>
          Effect.map(
            ask(
              PREMIERE_PROVIDERS,
              offersKey(tmdbId),
              `/tv/${tmdbId}/watch/providers`,
            ),
            offersIn,
          ),
        releaseDateBr: (tmdbId) => {
          const id = String(tmdbId)
          if (!TMDB_ID.test(id)) return Effect.succeed(null)
          return Effect.gen(function* () {
            const { today } = yield* Run
            return brCinemaDate(datesOf(yield* ask(...datesRequest(id, today))))
          })
        },
        cachedReleases: (tconst) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const peek = (profile: SourceProfile, key: string) =>
              cache.peek(profile.folder, key, today)
            const found = foundOf(yield* peek(POSTERS, `find-${tconst}-pt-BR`))
            const id = idOf(found)
            if (found?.path !== '/movie' || id === undefined) return undefined
            const answer = yield* peek(RELEASE_DATES, `estreia-${id}-BR`)
            return answer && datesOf(answer)
          }),
        currentReleases: (tconst, known) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            if (datesKeptFor(known, today) === RELEASE_DATES.validityDays)
              return known
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found?.path !== '/movie' || id === undefined) return known
            const asked = yield* Effect.forkIn(
              ask(...datesRequest(id, today)),
              scope,
            )
            // A slow answer goes to the cache when it comes.
            const answer = yield* Effect.timeoutOption(
              Fiber.join(asked),
              DATES_WAIT,
            )
            const dates = datesOf(Option.getOrUndefined(answer))
            return dates.length > 0 ? dates : known
          }),
        cachedReleaseDates: cachedReleaseDatesIn(cache),
        todaysReleases: todaysReleasesWith(ask),
        releaseImdbId: imdbIdWith(ask, RELEASES),
        runtime: (tmdbId) => {
          const id = String(tmdbId)
          if (!TMDB_ID.test(id)) return Effect.undefined
          return Effect.map(
            ask(SEARCH, `detalhes-${id}`, `/movie/${id}`),
            runtimeOf,
          )
        },
        details: (tmdbId) =>
          Effect.map(sheet(tmdbId), (answer) => detailsOf(answer)),
        showDetails: (tmdbId) =>
          Effect.map(showSheet(tmdbId), (answer) => detailsOf(answer, 'show')),
        detailsByImdbId: (tconst) =>
          Effect.gen(function* () {
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found === undefined || id === undefined) return null
            return found.path === '/tv'
              ? detailsOf(yield* showSheet(id), 'show')
              : detailsOf(yield* sheet(id))
          }),
        searchDisabled,
        found: (tconst) => Effect.map(find(tconst), foundTitleOf),
        originalLanguage: (tconst) =>
          Effect.map(find(tconst), (answer) => languageFound(answer, tconst)),
        card: (tconst) => Effect.map(find(tconst), cardOf),
        cards: (tconsts) =>
          Effect.gen(function* () {
            const unique = [...new Set(tconsts)]
            const out = new Map<string, Card>()
            if (unique.length === 0) return out
            const valid = unique.filter((id) => TCONST.test(id))
            const { today } = yield* Run
            const keys = valid.map((id) => `find-${id}-pt-BR`)
            const cached = yield* cache.readMany(POSTERS.folder, keys, today)
            const misses: string[] = []
            for (const id of valid) {
              const hit = cached.get(`find-${id}-pt-BR`)
              if (hit !== undefined) out.set(id, cardOf(hit))
              else misses.push(id)
            }
            if (misses.length > 0) {
              const fetched = yield* Effect.forEach(
                misses,
                (id) =>
                  Effect.map(find(id), (res) => [id, cardOf(res)] as const),
                {
                  concurrency: ON_DEMAND_CONCURRENCY,
                },
              )
              for (const [id, card] of fetched) out.set(id, card)
            }
            return out
          }),
        titles: (tconst) => Effect.map(find(tconst), titlesOf),
        videos,
        trailer: (tconst) => Effect.map(videos(tconst), (v) => v.trailer),
        season: (show, season, language = 'pt-BR', expected = 1) =>
          Effect.gen(function* () {
            const id = showIdOf(yield* find(show))
            if (id === undefined) return new Map<number, ListedEpisode>()
            const key = `temporada-${id}-${season}-${language}`
            const { today } = yield* Run
            // Even an expired answer can stand in while TMDB is down.
            const kept = yield* cache.peek(POSTERS.folder, key, '0001-01-01')
            const rows = listedEpisodes(kept?.body, season)
            if (kept && seasonFresh(kept.fetchedOn, today, rows, expected))
              return rows
            // It asks nothing, and a page that does must not join its turn.
            if (yield* KeptAnswersOnly) return rows
            const later = kept
              ? !(yield* RefreshSeasons)
              : yield* answeredLater(key, `temporada-${id}-${season}-pt-BR`)
            const reading = yield* refreshSeason(
              key,
              `/tv/${id}/season/${season}`,
              language,
              rows.size > 0,
            )
            if (later) return rows
            const answer = yield* Fiber.join(reading)
            return answer ? listedEpisodes(answer.body, season) : rows
          }),
        tvId: (show) =>
          Effect.map(find(show), (answer) => {
            const id = showIdOf(answer)
            return id === undefined ? undefined : String(id)
          }),
        seasonSizes: (show) => Effect.map(showExtras(show), seasonSizesOf),
        seasonNames: (show) => Effect.map(showExtras(show), seasonNamesOf),
        cachedSeasonSizes: (show) =>
          Effect.map(keptShow(show), (kept) => kept?.sizes),
        keptShow,
        contentRating,
        showCertificationBr: (tconst) =>
          Effect.map(contentRating(tconst), brBadgeOf),
        synopsis: (tconst) =>
          Effect.gen(function* () {
            const found = foundOf(yield* find(tconst))
            const pt = overviewOf(found?.entry)
            if (pt !== null) return { text: pt, language: 'pt' as const }
            const id = idOf(found)
            if (found === undefined || id === undefined) return null
            // The /find of a show often carries the original-language
            // overview where /tv itself has the pt-BR translation (#934).
            const ptShow =
              found.path === '/tv'
                ? overviewOf(
                    (yield* ask(
                      POSTERS,
                      `sinopse-tv-${id}-pt-BR`,
                      `/tv/${id}`,
                      { language: 'pt-BR' },
                    ))?.body,
                  )
                : null
            if (ptShow !== null)
              return { text: ptShow, language: 'pt' as const }
            const en = overviewOf(
              (yield* ask(
                POSTERS,
                `sinopse-${found.prefix}${id}-en-US`,
                `${found.path}/${id}`,
                { language: 'en-US' },
              ))?.body,
            )
            return en === null ? null : { text: en, language: 'en' as const }
          }),
        watchProviders: (tconst) =>
          Effect.gen(function* () {
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found === undefined || id === undefined) return null
            const answer = yield* ask(
              PROVIDERS,
              `provedores-${found.prefix}${id}-BR`,
              `${found.path}/${id}/watch/providers`,
            )
            return offersIn(answer)
          }),
        releaseWatchProviders: (tmdbId) => {
          const id = String(tmdbId)
          if (!TMDB_ID.test(id)) return Effect.succeed(null)
          return Effect.map(
            ask(
              PROVIDERS,
              `provedores-${id}-BR`,
              `/movie/${id}/watch/providers`,
            ),
            offersIn,
          )
        },
        streamingServices: Effect.map(
          ask(PROVIDERS, 'provedores-filme-BR', '/watch/providers/movie', {
            watch_region: 'BR',
            language: 'pt-BR',
          }),
          (answer) =>
            answer === undefined ? null : streamingServicesOf(answer.body),
        ),
        personPhoto: (ids) =>
          Effect.map(findPerson(ids), (body) => foundPhoto(body)),
        person: (who) =>
          Effect.gen(function* () {
            const id = yield* personIdOf(who)
            if (id === undefined) return null
            const [ptKey, enKey] = personKeys(id)
            const pt = yield* ask(
              PEOPLE,
              ptKey,
              `/person/${id}`,
              {
                language: 'pt-BR',
                append_to_response: 'combined_credits,external_ids',
              },
              1,
              isCurrentPerson,
            )
            if (jsonText(field(pt?.body, 'name')) === '') return null
            const inPortuguese = personOf(pt?.body, undefined)
            const en =
              inPortuguese.biography === null
                ? yield* ask(PEOPLE, enKey, `/person/${id}`, {
                    language: 'en-US',
                  })
                : undefined
            return personEntryOf(Number(id), pt?.body, en?.body)
          }),
        company: (number) =>
          Effect.gen(function* () {
            const id = number.tmdbId
            const [key] = companyKeys(id)
            yield* admit(COMPANIES, key, number)
            const answer = yield* ask(COMPANIES, key, `/company/${id}`)
            const name = jsonText(field(answer?.body, 'name'))
            if (name === '') return null
            const [films, shows] = yield* Effect.all(
              [companyTitles(id, 'film'), companyTitles(id, 'show')],
              { concurrency: 2 },
            )
            return { name, titles: [...films, ...shows] }
          }),
        forget: (kind, tmdbId) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const [profile, keys] =
              kind === 'person'
                ? [PEOPLE, personKeys(tmdbId)]
                : [COMPANIES, companyKeys(tmdbId)]
            yield* Effect.forEach(
              keys,
              (key) =>
                cache.write(
                  profile.folder,
                  key,
                  profile.notFound,
                  today,
                  NOTHING_DAYS,
                ),
              { discard: true },
            )
          }),
        extras: (tconst) =>
          Effect.gen(function* () {
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found?.path !== '/movie' || id === undefined) return null
            return extrasOf(Number(id), yield* ask(...extrasRequest(id)))
          }),
        joiningFilmExtras: (tconst) =>
          Effect.gen(function* () {
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found?.path !== '/movie' || id === undefined) return null
            const { today } = yield* Run
            const [profile, key, path, params, pages] = extrasRequest(id)
            const answer = yield* ask(
              profile,
              key,
              path,
              params,
              pages,
              (cached) =>
                isCurrentExtras(cached) &&
                (certificationOf(cached.body) !== null ||
                  cached.fetchedOn === today),
            )
            return extrasOf(Number(id), answer)
          }),
        showExtras: (tconst) =>
          Effect.gen(function* () {
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found?.path !== '/tv' || id === undefined) return null
            const asked = yield* Effect.forkIn(showSheet(id), scope)
            const answer = yield* Effect.timeoutOption(
              Fiber.join(asked),
              SHOW_EXTRAS_WAIT,
            )
            if (Option.isSome(answer)) return extrasOf(Number(id), answer.value)
            const { today } = yield* Run
            const older = yield* cache.read(
              POSTERS.folder,
              `extras-tv-${id}`,
              today,
            )
            if (older !== undefined) return extrasOf(Number(id), older)
            yield* (yield* Run).warn(
              'TMDB demorou a responder; a série sai sem as fotos do elenco, sem a imagem larga e só com a equipe e os estúdios do Catálogo',
            )
            return null
          }),
        cachedShowArt: (tconsts) => showArtIn(cache, tconsts),
        refreshAirings: (tconst) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const found = foundOf(yield* find(tconst))
            const id = idOf(found)
            if (found?.path !== '/tv' || id === undefined) return
            yield* ask(
              ...showExtrasRequest(id),
              1,
              (kept) => today < addDays(kept.fetchedOn, airingDays(kept)),
            )
          }),
        cachedAirings: (tconsts) =>
          Effect.map(
            showExtrasIn(cache, tconsts),
            (kept) =>
              new Map(kept.map(([id, answer]) => [id, airingsOf(answer)])),
          ),
        joiningShowExtras: (tmdbId) =>
          Effect.gen(function* () {
            const extras = extrasOf(tmdbId, yield* showSheet(tmdbId))
            const { today } = yield* Run
            const { answer, factId } = yield* contentRatings(
              tmdbId,
              (cached) =>
                brBadgeOf(contentRatingOf(cached, '')) !== null ||
                cached.fetchedOn === today,
            )
            if (extras === null || answer === undefined) return null
            return {
              ...extras,
              certificationBr: brBadgeOf(contentRatingOf(answer, factId)),
            }
          }),
        animeCredits: credits,
        fullCrew: (tconst) =>
          Effect.map(credits(tconst), (answer) =>
            fullCrewOf(answer?.body).map((person) => ({
              ...person,
              photo: person.photo && `${IMAGES}${person.photo}`,
            })),
          ),
        personId: (ids) =>
          Effect.map(findPerson(ids), (body) => {
            const id = foundPersonId(body)
            return id === undefined ? undefined : Number(id)
          }),
        cachedUnknown: (tconsts) =>
          Effect.gen(function* () {
            const { today } = yield* Run
            const key = (id: string) => `find-${id}-pt-BR`
            const finds = yield* cache.readMany(
              POSTERS.folder,
              tconsts.map(key),
              today,
            )
            return tconsts.filter((id) => cardOf(finds.get(key(id))).unknown)
          }),
        collectionParts: (id) =>
          TMDB_ID.test(String(id))
            ? Effect.map(
                ask(POSTERS, `colecao-${id}`, `/collection/${id}`, {
                  language: 'pt-BR',
                }),
                partsOf,
              )
            : Effect.succeed(null),
        staleExtras: (tconst) => staleExtrasIn(cache, tconst),
      })
    }),
  )
}
