import { AnswerError, successful } from '../outside-failure'
import { frameRate } from './frame-rate'
// Subdl (map #1932, #1956), the third subtitle source: the app's key
// (`FILMES_SUBDL_CHAVE`), searched by the IMDb id; the subtitle comes in a
// ZIP from its download host, which needs no key.
import {
  subtitleNames,
  type Offer,
  type SubtitleQuery,
} from './opensubtitles-v3'
import { chosenFile, episodeMark, marked, zipSubtitles } from './zip'

const API = 'https://api.subdl.com/api/v1/subtitles'
const DOWNLOAD = 'https://dl.subdl.com'

const key = () => process.env.FILMES_SUBDL_CHAVE

/** Subdl's codes for each profile language, the closest first. */
const CODES: Record<string, readonly string[]> = {
  'pt-BR': ['BR_PT', 'PT'],
  en: ['EN'],
  es: ['ES'],
  fr: ['FR'],
  de: ['DE'],
  it: ['IT'],
  ja: ['JA'],
  ko: ['KO'],
  zh: ['ZH', 'ZH_BG'],
  ru: ['RU'],
  hi: ['HI'],
  ar: ['AR'],
}
const TAG: Record<string, string> = { BR_PT: 'pt-BR', PT: 'pt' }

/** The search's address, without the key (`searchUrl` adds it). */
function subdlSearch(query: SubtitleQuery, codes: readonly string[]) {
  const params = new URLSearchParams({
    imdb_id: query.imdb,
    languages: codes.join(','),
    subs_per_page: '30',
    type: query.season && query.episode ? 'tv' : 'movie',
  })
  if (query.season && query.episode) {
    params.set('season_number', String(query.season))
    params.set('episode_number', String(query.episode))
  }
  return `${API}?${params.toString()}`
}

type Listed = {
  url?: unknown
  language?: unknown
  release_name?: unknown
  name?: unknown
  hi?: unknown
  fps?: unknown
}

/** Subdl's subtitles in `language`, the closest code first, then in its
 * order; all by the title (Subdl does not match files). */
export async function subdl(
  query: SubtitleQuery,
  language: string,
  signal: AbortSignal,
): Promise<Offer[]> {
  const codes = CODES[language] ?? []
  const apiKey = key()
  if (!apiKey || !codes.length) return []
  const url = `${subdlSearch(query, codes)}&api_key=${encodeURIComponent(apiKey)}`
  const reply = successful(await fetch(url, { signal }))
  const { status, subtitles } = (await reply.json()) as {
    status?: unknown
    subtitles?: Listed[]
  }
  if (status === false) throw new AnswerError('refused')
  return (subtitles ?? [])
    .flatMap((s, index) => {
      const code =
        typeof s.language === 'string' ? s.language.toUpperCase() : ''
      const rank = codes.indexOf(code)
      if (
        rank < 0 ||
        typeof s.url !== 'string' ||
        !/^\/subtitle\/[\w.-]+\.zip$/.test(s.url)
      )
        return []
      const offer: Offer = {
        provider: 'Subdl',
        fps: frameRate(s.fps),
        names: subtitleNames(s.release_name, s.name),
        hearingImpaired: s.hi === true,
        source: `subdl:${s.url}${episodeMark(query)}`,
        language: TAG[code] ?? language,
        match: 'imdb',
      }
      return [{ offer, rank, index }]
    })
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ offer }) => offer)
}

/** The subtitle's text, out of its ZIP: the episode's file in a season. */
export async function downloadSubdl(
  source: string,
  signal: AbortSignal,
): Promise<string | null> {
  const { bare, episode } = marked(source.slice('subdl:'.length))
  if (!/^\/subtitle\/[\w.-]+\.zip$/.test(bare)) return null
  const reply = successful(await fetch(DOWNLOAD + bare, { signal }))
  const files = zipSubtitles(new Uint8Array(await reply.arrayBuffer()))
  return chosenFile(files, episode)?.text ?? null
}
