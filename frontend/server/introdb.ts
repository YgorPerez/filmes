// The Marcadores do episódio (#1946, map #1932): where the recap, the intro
// and the credits of an episode are, from IntroDB (https://introdb.app), whose
// reads need no key. The players offer "Pular resumo" and "Pular abertura"
// inside those two and start the next episode's countdown where the credits
// start. A failure, a slow answer or an episode nobody timed plays without
// markers: no marker, no button. With `FILMES_GRAVACOES` (tests, e2e), the
// answers come from `<gravacoes>/introdb/<show>-s<season>e<episode>.json`
// and never from the network.
import { outsideFailed, successful } from './outside-failure'
import { readFile } from 'node:fs/promises'

const INTRODB = 'https://api.introdb.app/segments'
/** How long playback waits for IntroDB, in milliseconds. */
const TIMEOUT = 2500
const KEPT = 7 * 24 * 60 * 60_000
const KEPT_EMPTY = 24 * 60 * 60_000
const KEPT_FAILED = 10 * 60_000

export type Marker = {
  start: number
  end: number
  source?: 'introdb' | 'fingerprint'
  duration?: number
}
export type EpisodeMarkers = {
  recap?: Marker
  intro?: Marker
  credits?: Marker
}
export type MarkedEpisode = { show: string; season: number; episode: number }

const known = new Map<
  string,
  { expires: number; markers: EpisodeMarkers | undefined }
>()

/** Forgets every kept answer: for tests. */
export function forgetMarkers() {
  known.clear()
}

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const seconds = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0

function marker(segment: unknown, length: unknown): Marker | undefined {
  if (!record(segment)) return
  const { start_sec: start, end_sec: end } = segment
  return seconds(start) && seconds(end) && end > start
    ? {
        start,
        end,
        source: 'introdb',
        ...(seconds(length) && { duration: length }),
      }
    : undefined
}

/** IntroDB's answer as markers; none when no segment was timed. */
function markersOf(body: unknown): EpisodeMarkers | undefined {
  if (!record(body)) return
  // IntroDB has no runtime in its usual answer. Require an explicit
  // outro, no post-credit scene and that endpoint at the actual file end.
  const terminal =
    body.no_outro === false && body.post_credits === null
      ? marker(body.outro, undefined)?.end
      : undefined
  const duration = body.episode_length ?? body.duration_sec ?? terminal
  const found: EpisodeMarkers = {
    recap: marker(body.recap, duration),
    intro: marker(body.intro, duration),
    credits: marker(body.outro, duration),
  }
  const kept = Object.entries(found).filter(([, m]) => m !== undefined)
  return kept.length ? Object.fromEntries(kept) : undefined
}

const valid = ({ show, season, episode }: MarkedEpisode) =>
  /^tt\d{7,8}$/.test(show) &&
  Number.isInteger(season) &&
  Number.isInteger(episode) &&
  season >= 1 &&
  episode >= 1

async function recordedAnswer(dir: string, e: MarkedEpisode) {
  const name = `${e.show}-s${e.season}e${e.episode}.json`
  try {
    return JSON.parse(await readFile(dir + '/introdb/' + name, 'utf8'))
  } catch {
    return null
  }
}

async function askIntroDB(e: MarkedEpisode) {
  const url = new URL(INTRODB)
  url.searchParams.set('imdb_id', e.show)
  url.searchParams.set('season', String(e.season))
  url.searchParams.set('episode', String(e.episode))
  const response = await fetch(url.href, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT),
  })
  return successful(response).json()
}

/** The episode's markers, kept a week (a day when it had none); a failure
 * gives none and is asked again ten minutes later. */
export async function episodeMarkers(
  episode: MarkedEpisode,
): Promise<EpisodeMarkers | undefined> {
  if (!valid(episode)) return
  const recordings = process.env.FILMES_GRAVACOES
  if (recordings) return markersOf(await recordedAnswer(recordings, episode))
  const key = `${episode.show} ${episode.season} ${episode.episode}`
  const now = Date.now()
  const kept = known.get(key)
  if (kept && kept.expires > now) return kept.markers
  let markers: EpisodeMarkers | undefined
  let life: number
  try {
    markers = markersOf(await askIntroDB(episode))
    life = markers ? KEPT : KEPT_EMPTY
  } catch (error) {
    outsideFailed('introdb', 'markers', error)
    life = KEPT_FAILED
  }
  if (known.size >= 2000) known.delete(known.keys().next().value!)
  known.set(key, { expires: now + life, markers })
  return markers
}
