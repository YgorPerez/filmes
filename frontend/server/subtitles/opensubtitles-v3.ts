import { successful } from '../outside-failure'
import { frameRate } from './frame-rate'
// Stremio's OpenSubtitles v3 addon (map #1932, the first subtitle source):
// no key, and it matches the file by the OpenSubtitles hash the device
// computes from the bytes it plays.

/** The addon; the e2e points it at its fake (`FILMES_OPENSUBTITLES_URL`). */
const base = () =>
  process.env.FILMES_OPENSUBTITLES_URL ?? 'https://opensubtitles-v3.strem.io/'

/** The title and, when the device read it, the file. */
export type SubtitleQuery = {
  imdb: string
  catalogEpisode?: { episode: string; airDate?: string }
  season?: number
  episode?: number
  /** The OpenSubtitles hash of the file, 16 hex digits. */
  hash?: string
  size?: number
  /** The release name of the file that plays, when the player knows it
   * (#2640): without the hash, it ranks the subtitles found by the title. */
  release?: string
}

/** A subtitle the addon offers. `match` says how it found it: by the file's
 * hash (it fits this release) or only by the title's IMDb id. */
export type Offer = {
  provider: string
  names: string[]
  fps?: number
  hearingImpaired: boolean
  source: string
  /** The player's tag: `pt-BR`, `pt`, `en`... */
  language: string
  match: 'hash' | 'imdb'
}

/** The addon's codes for each profile language, the closest first. */
const CODES: Record<string, readonly string[]> = {
  'pt-BR': ['pob', 'por'],
  en: ['eng'],
  es: ['spa', 'spn', 'ea'],
  fr: ['fre', 'fra'],
  de: ['ger', 'deu'],
  it: ['ita'],
  ja: ['jpn'],
  ko: ['kor'],
  zh: ['chi', 'zho', 'zht', 'zhe'],
  ru: ['rus'],
  hi: ['hin'],
  ar: ['ara'],
}
const TAG: Record<string, string> = { pob: 'pt-BR', por: 'pt' }

const languages = new Map(
  Object.entries(CODES).flatMap(([language, codes]) =>
    codes.map((code, rank) => [code, { language, rank }] as const),
  ),
)

export function subtitleLanguage(lang: string) {
  const code = lang.trim().toLowerCase().replace('_', '-')
  if (code === 'pt' || code === 'pt-pt') return 'pt'
  if (code === 'pt-br') return 'pt-BR'
  const tag = languages.get(code)
  if (tag) return TAG[code] ?? tag.language
  return Object.hasOwn(CODES, code) ? code : undefined
}

/** The addon's resource for the query: `movie/tt1.json`,
 * `series/tt1:2:3/videoHash=…&videoSize=….json`. */
export function resource(query: SubtitleQuery) {
  const { imdb, season, episode, hash, size, release } = query
  const id =
    season && episode ? `series/${imdb}:${season}:${episode}` : `movie/${imdb}`
  const extras: string[] = []
  if (hash) extras.push('videoHash=' + hash)
  if (size) extras.push('videoSize=' + size)
  // Only a media basename. Paths, URLs and free-form labels stay local.
  if (
    release &&
    /^[\p{L}\p{N} _.[\]()-]{1,240}\.(?:mkv|mp4|avi|webm|m4v|mov)$/iu.test(
      release,
    )
  )
    extras.push('filename=' + encodeURIComponent(release))
  const extra = extras.length ? '/' + extras.join('&') : ''
  return `subtitles/${id}${extra}.json`
}

type Listed = {
  url?: unknown
  lang?: unknown
  m?: unknown
  movieReleaseName?: unknown
  fpsMilli?: unknown
  subtitleFileName?: unknown
  hearingImpaired?: unknown
  SubHearingImpaired?: unknown
}

function milliRate(value: unknown) {
  return typeof value === 'number' ? frameRate(value / 1000) : undefined
}

/** Keep every name until episode validation, in display preference order. */
export function subtitleNames(...values: unknown[]) {
  return values
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean)
}

/** The addon's subtitles in every language: the hash matches first, then by the
 * closest code (pt-BR before pt), then in the addon's order. */
export async function openSubtitlesV3(
  query: SubtitleQuery,
  signal: AbortSignal,
): Promise<Offer[]> {
  const reply = successful(await fetch(base() + resource(query), { signal }))
  const { subtitles } = (await reply.json()) as { subtitles?: Listed[] }
  const offers = (subtitles ?? []).flatMap(
    (s): (Offer & { rank: number })[] => {
      const code = typeof s.lang === 'string' ? s.lang : ''
      const tag = languages.get(code)
      if (!tag || typeof s.url !== 'string' || !/^https?:\/\//.test(s.url))
        return []
      const match = s.m === 'h' && query.hash ? 'hash' : 'imdb'
      return [
        {
          provider: 'OpenSubtitles',
          fps: milliRate(s.fpsMilli),
          names: subtitleNames(s.movieReleaseName, s.subtitleFileName),
          hearingImpaired:
            s.hearingImpaired === true || s.SubHearingImpaired === '1',
          source: s.url,
          language: TAG[code] ?? tag.language,
          match,
          rank: tag.rank,
        },
      ]
    },
  )
  const order = (o: Offer & { rank: number }) =>
    (o.match === 'hash' ? 0 : 10) + o.rank
  return offers
    .map((offer, index) => ({ offer, index }))
    .sort((a, b) => order(a.offer) - order(b.offer) || a.index - b.index)
    .map(({ offer: { rank: _rank, ...offer } }) => offer)
}
