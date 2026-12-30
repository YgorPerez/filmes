import { AnswerError, successful } from '../outside-failure'
import { frameRate } from './frame-rate'
// SubSource (map #1932, #1956), the last subtitle source: the app's key
// (`FILMES_SUBSOURCE_CHAVE`, header `X-API-Key`). It knows a title by its own
// id, found by the IMDb id (one per season for a series), lists its
// subtitles by language and sends each in a ZIP.
import {
  subtitleNames,
  type Offer,
  type SubtitleQuery,
} from './opensubtitles-v3'
import {
  chosenFile,
  episodeMark,
  marked,
  namesEpisode,
  zipSubtitles,
} from './zip'

const API = 'https://api.subsource.net/api/v1/'

const key = () => process.env.FILMES_SUBSOURCE_CHAVE

/** SubSource's languages for each profile language, the closest first. */
const CODES: Record<string, readonly string[]> = {
  'pt-BR': ['brazilian_portuguese', 'portuguese'],
  en: ['english'],
  es: ['spanish', 'spanish_spain'],
  fr: ['french'],
  de: ['german'],
  it: ['italian'],
  ja: ['japanese'],
  ko: ['korean'],
  zh: ['chinese_simplified', 'chinese_traditional', 'chinese'],
  ru: ['russian'],
  hi: ['hindi'],
  ar: ['arabic'],
}
const TAG: Record<string, string> = {
  brazilian_portuguese: 'pt-BR',
  portuguese: 'pt',
}

const ask = async (path: string, signal: AbortSignal) =>
  successful(
    await fetch(API + path, {
      headers: { 'X-API-Key': key() ?? '', Accept: 'application/json' },
      signal,
    }),
  )

async function json<T>(path: string, signal: AbortSignal): Promise<T> {
  const reply = await ask(path, signal)
  const body = (await reply.json()) as T & { success?: unknown }
  if (body.success === false) throw new AnswerError('refused')
  return body
}

/** The title's SubSource id: the season's, for an episode. */
async function titleId(query: SubtitleQuery, signal: AbortSignal) {
  const params = new URLSearchParams({ imdb: query.imdb, searchType: 'imdb' })
  if (query.season) params.set('season', String(query.season))
  const { data } = await json<{
    data?: { movieId?: unknown; season?: unknown }[]
  }>(`movies/search?${params.toString()}`, signal)
  const found = (data ?? []).find(
    (t) =>
      typeof t.movieId === 'number' &&
      (!query.season || t.season === query.season),
  )
  return found?.movieId as number | undefined
}

type Listed = {
  subtitleId?: unknown
  language?: unknown
  releaseInfo?: unknown
  framerate?: unknown
  hearingImpaired?: unknown
}

/** SubSource's subtitles in `language`, the closest language first, then
 * the most popular; for an episode, the ones named for it before the
 * season's. All by the title. */
export async function subsource(
  query: SubtitleQuery,
  language: string,
  signal: AbortSignal,
): Promise<Offer[]> {
  const codes = CODES[language] ?? []
  if (!key() || !codes.length) return []
  const movie = await titleId(query, signal)
  if (movie === undefined) return []
  const params = new URLSearchParams({
    language: codes.join(','),
    limit: '30',
    movieId: String(movie),
    sort: 'popular',
  })
  const { data } = await json<{ data?: Listed[] }>(
    `subtitles?${params.toString()}`,
    signal,
  )
  return (data ?? [])
    .flatMap((s, index) => ranked(s, index, codes, query, language))
    .sort((a, b) => a.order - b.order || a.index - b.index)
    .map(({ offer }) => offer)
}

/** One listed subtitle with its place: by language, then, for an episode,
 * the ones named for it before the season's. None in another language. */
function ranked(
  s: Listed,
  index: number,
  codes: readonly string[],
  query: SubtitleQuery,
  language: string,
) {
  const code = String(s.language)
  const rank = codes.indexOf(code)
  if (rank < 0 || typeof s.subtitleId !== 'number') return []
  const other = forOtherEpisode(s.releaseInfo, query) ? 1 : 0
  const offer: Offer = {
    provider: 'SubSource',
    fps: frameRate(s.framerate),
    names: subtitleNames(
      ...(Array.isArray(s.releaseInfo) ? s.releaseInfo : [s.releaseInfo]),
    ),
    hearingImpaired: s.hearingImpaired === true,
    source: `subsource:${s.subtitleId}${episodeMark(query)}`,
    language: TAG[code] ?? language,
    match: 'imdb',
  }
  return [{ offer, order: rank * 2 + other, index }]
}

/** Whether, for an episode, the release names another one (a season's
 * pack); never for a film. */
function forOtherEpisode(releaseInfo: unknown, query: SubtitleQuery) {
  if (!query.season || !query.episode) return false
  const release = Array.isArray(releaseInfo) ? releaseInfo.join(' ') : ''
  return !namesEpisode(release, {
    season: query.season,
    episode: query.episode,
  })
}

/** The subtitle's text, out of its ZIP: the episode's file in a season. */
export async function downloadSubsource(
  source: string,
  signal: AbortSignal,
): Promise<string | null> {
  const { bare, episode } = marked(source.slice('subsource:'.length))
  if (!key() || !/^\d+$/.test(bare)) return null
  const reply = await ask(`subtitles/${bare}/download`, signal)
  const files = zipSubtitles(new Uint8Array(await reply.arrayBuffer()))
  return chosenFile(files, episode)?.text ?? null
}
