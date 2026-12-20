import { frameRate } from './frame-rate'
// OpenSubtitles.com's REST API (map #1932, #1956), the second subtitle
// source: the app's API key (`FILMES_OPENSUBTITLES_CHAVE`) and, when the
// Casa linked one, its OpenSubtitles account. Searching is free; each
// download costs the quota of the account, or the app key's anonymous one,
// which is why every file is downloaded once and kept for every Casa.
import { createHash } from 'node:crypto'
import type {
  OpenSubtitlesAccount,
  ServiceStatus,
} from '@filmes/finder/administration'
import { releaseName, type Offer, type SubtitleQuery } from './opensubtitles-v3'

export type OpenSubtitlesLogin = { username: string; password: string }
/** The Casa's login, read only when a download needs it. */
export type LoginReader = () => Promise<OpenSubtitlesLogin | null>

const API = 'https://api.opensubtitles.com/api/v1/'
const AGENT = 'filmes v1.0'
/** A login's token is good for a day; asked again a little before. */
const TOKEN_AGE = 23 * 3600_000
/** The Casa a file was found for, so its account pays the download; a
 * restart forgets it and the anonymous quota pays. */
const FOUND_FOR_LIMIT = 2000

const key = () => process.env.FILMES_OPENSUBTITLES_CHAVE

/** The API's codes for each profile language, the closest first. */
const CODES: Record<string, readonly string[]> = {
  'pt-BR': ['pt-br', 'pt-pt'],
  en: ['en'],
  es: ['es'],
  fr: ['fr'],
  de: ['de'],
  it: ['it'],
  ja: ['ja'],
  ko: ['ko'],
  zh: ['zh-cn', 'zh-tw'],
  ru: ['ru'],
  hi: ['hi'],
  ar: ['ar'],
}
const TAG: Record<string, string> = { 'pt-br': 'pt-BR', 'pt-pt': 'pt' }

const headers = (token?: string) => ({
  'Api-Key': key() ?? '',
  'User-Agent': AGENT,
  Accept: 'application/json',
  'Content-Type': 'application/json',
  ...(token && { Authorization: `Bearer ${token}` }),
})

/** Each login's token, by the user name and the password's hash: a Casa
 * that kept an old password never rides another Casa's token for the same
 * user. */
const tokens = new Map<string, { token: string; base: string; until: number }>()
const tokenKey = (login: OpenSubtitlesLogin) =>
  login.username +
  '\0' +
  createHash('sha256').update(login.password).digest('base64url')
const foundFor = new Map<string, LoginReader>()

/** Forgets the tokens and who found what: for tests. */
export function forgetOpenSubtitlesCom() {
  tokens.clear()
  foundFor.clear()
}

async function logIn(login: OpenSubtitlesLogin, signal: AbortSignal) {
  const reply = await fetch(API + 'login', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(login),
    // A redirect would carry the login elsewhere.
    redirect: 'error',
    signal,
  })
  if (reply.status === 401 || reply.status === 400) return 'refused' as const
  if (!reply.ok) throw new Error('opensubtitles.com login ' + reply.status)
  const { token, base_url } = (await reply.json()) as {
    token?: unknown
    base_url?: unknown
  }
  if (typeof token !== 'string') throw new Error('opensubtitles.com login')
  const host =
    typeof base_url === 'string' && /^[a-z0-9.-]+$/i.test(base_url)
      ? base_url
      : 'api.opensubtitles.com'
  const session = {
    token,
    base: `https://${host}/api/v1/`,
    until: Date.now() + TOKEN_AGE,
  }
  tokens.set(tokenKey(login), session)
  return session
}

/** Whether OpenSubtitles takes the login, and what is left of its quota
 * today (#2132): the check before a Casa keeps it and the Casa's live
 * status. A fresh login each time, so a password changed there shows up. */
export async function openSubtitlesStatus(
  login: OpenSubtitlesLogin,
  signal: AbortSignal,
): Promise<ServiceStatus<OpenSubtitlesAccount>> {
  if (!key()) return { state: 'unavailable' }
  const session = await logIn(login, signal)
  if (session === 'refused') return { state: 'refused' }
  const reply = await fetch(session.base + 'infos/user', {
    headers: headers(session.token),
    redirect: 'error',
    signal,
  })
  if (!reply.ok) throw new Error('opensubtitles.com user ' + reply.status)
  const { data } = (await reply.json()) as {
    data?: {
      level?: unknown
      remaining_downloads?: unknown
      allowed_downloads?: unknown
    }
  }
  return {
    state: 'active',
    detail: {
      username: login.username,
      level: typeof data?.level === 'string' ? data.level : '',
      remaining: Number(data?.remaining_downloads) || 0,
      allowed: Number(data?.allowed_downloads) || 0,
    },
  }
}

/** The search's address: the parameters sorted and lower case, as the API
 * asks (otherwise it redirects). */
function searchUrl(query: SubtitleQuery, codes: readonly string[]) {
  const imdb = String(Number(query.imdb.replace(/^tt/, '')))
  const params = new URLSearchParams({ languages: codes.join(',') })
  if (query.season && query.episode) {
    params.set('parent_imdb_id', imdb)
    params.set('season_number', String(query.season))
    params.set('episode_number', String(query.episode))
  } else params.set('imdb_id', imdb)
  if (query.hash) params.set('moviehash', query.hash)
  params.sort()
  return API + 'subtitles?' + params.toString()
}

type Listed = {
  attributes?: {
    language?: unknown
    moviehash_match?: unknown
    fps?: unknown
    download_count?: unknown
    release?: unknown
    hearing_impaired?: unknown
    files?: { file_id?: unknown; file_name?: unknown }[]
  }
}

/** The subtitles in `language`: the hash matches first, then the closest
 * code, then the most downloaded. Nothing without the app's key. */
export async function openSubtitlesCom(
  query: SubtitleQuery,
  language: string,
  signal: AbortSignal,
): Promise<Offer[]> {
  const codes = CODES[language] ?? []
  if (!key() || !codes.length) return []
  const reply = await fetch(searchUrl(query, codes), {
    headers: headers(),
    signal,
  })
  if (!reply.ok) throw new Error('opensubtitles.com ' + reply.status)
  const { data } = (await reply.json()) as { data?: Listed[] }
  const offers = (data ?? []).flatMap((s) =>
    ranked(s.attributes ?? {}, codes, Boolean(query.hash), language),
  )
  offers.sort((a, b) => a.order - b.order || b.downloads - a.downloads)
  return offers.map(({ offer }) => offer)
}

/** Who made a listed subtitle and for which release (#2047). */
const madeBy = (a: NonNullable<Listed['attributes']>) => ({
  provider: 'OpenSubtitles',
  fps: frameRate(a.fps),
  release: releaseName(a.release, a.files?.[0]?.file_name),
  hearingImpaired: a.hearing_impaired === true,
})

/** One listed subtitle with its place; none in another language. */
function ranked(
  a: NonNullable<Listed['attributes']>,
  codes: readonly string[],
  hashed: boolean,
  language: string,
) {
  const code = String(a.language).toLowerCase()
  const rank = codes.indexOf(code)
  const file = a.files?.[0]?.file_id
  if (rank < 0 || typeof file !== 'number') return []
  const match: Offer['match'] =
    hashed && a.moviehash_match === true ? 'hash' : 'imdb'
  const offer: Offer = {
    ...madeBy(a),
    source: `opensubtitles:${file}`,
    language: TAG[code] ?? language,
    match,
  }
  const order = (match === 'hash' ? 0 : 10) + rank
  return [{ offer, order, downloads: Number(a.download_count) || 0 }]
}

/** Notes the Casa that found a file, also from the cached lookup, so its
 * account pays the download. */
export function foundBy(source: string, login: LoginReader) {
  if (!source.startsWith('opensubtitles:')) return
  foundFor.delete(source)
  foundFor.set(source, login)
  if (foundFor.size > FOUND_FOR_LIMIT)
    foundFor.delete(foundFor.keys().next().value!)
}

async function session(source: string, signal: AbortSignal) {
  const login = await foundFor.get(source)?.()
  if (!login) return null
  const known = tokens.get(tokenKey(login))
  if (known && known.until > Date.now()) return { login, ...known }
  const done = await logIn(login, signal)
  return done === 'refused' ? null : { login, ...done }
}

/** The file's text: asks for a download link (the quota of the Casa that
 * found it, else the anonymous one) and fetches it. Null when the source
 * gives none (the quota ran out, the file is gone). */
export async function downloadOpenSubtitles(
  source: string,
  signal: AbortSignal,
): Promise<string | null> {
  const file = Number(source.slice('opensubtitles:'.length))
  if (!key() || !Number.isInteger(file)) return null
  const ask = async (token?: string, base = API) =>
    fetch(base + 'download', {
      method: 'POST',
      headers: headers(token),
      body: JSON.stringify({ file_id: file }),
      signal,
    })
  const account = await session(source, signal).catch(() => null)
  let reply = await ask(account?.token, account?.base)
  if (reply.status === 401 && account) {
    tokens.delete(account.login.username)
    reply = await ask()
  }
  if (!reply.ok) return null
  const { link } = (await reply.json()) as { link?: unknown }
  if (typeof link !== 'string' || !link.startsWith('https://')) return null
  const text = await fetch(link, { signal })
  return text.ok ? text.text() : null
}
