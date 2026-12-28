// Skip times from AniSkip (https://aniskip.com), available under the ODbL 1.0.
// The weekly, non-identifying CSV, never a request for a viewer's episode.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AnswerError, outsideFailed, successful } from './outside-failure'

const URL =
  'https://raw.githubusercontent.com/aniskip/sanitize-db-dump/main/skip_times_public.csv'
type Timing = {
  kind: 'intro' | 'credits' | 'recap'
  source: 'aniskip'
  start: number
  end: number
  duration: number
}
let times = new Map<string, Timing[]>()

export function aniSkipTimes(mal: number, episode: number) {
  return times.get(mal + '/' + episode)
}
export function hasAniSkip() {
  return times.size > 0 && process.env.FILMES_ANISKIP !== 'off'
}

function index(csv: string) {
  const [header, ...rows] = csv.trim().split(/\r?\n/)
  if (
    header !==
    'anime_id,episode_number,provider_name,skip_type,votes,start_time,end_time,episode_length,submit_date'
  )
    throw new AnswerError('malformed')
  const entries = new Map<string, Timing[]>()
  const voted = rows
    .map((row) => row.split(','))
    .sort((a, b) => Number(b[4]) - Number(a[4]))
  for (const [mal, episode, , type, votes, from, to, length] of voted) {
    const kind =
      type === 'op'
        ? 'intro'
        : type === 'ed'
          ? 'credits'
          : type === 'recap'
            ? 'recap'
            : undefined
    if (!kind || !(Number(votes) >= 0)) continue
    const start = Number(from),
      end = Number(to),
      duration = Number(length)
    if (
      !from ||
      !(start >= 0 && end > start && end <= duration && duration <= 14400)
    )
      continue
    const key = mal + '/' + episode
    const list = entries.get(key) ?? []
    list.push({ kind, source: 'aniskip', start, end, duration })
    entries.set(key, list)
  }
  if (!entries.size) throw new AnswerError('empty')
  return entries
}

export async function refreshAniSkip() {
  if (process.env.FILMES_ANISKIP === 'off') return true
  try {
    const dir = process.env.FILMES_GRAVACOES
    const csv = dir
      ? await readFile(join(dir, 'anime', 'skip_times_public.csv'), 'utf8')
      : await successful(
          await fetch(URL, { signal: AbortSignal.timeout(30000) }),
        ).text()
    times = index(csv)
    return true
  } catch (error) {
    outsideFailed('aniskip', 'dump', error)
    return false
  }
}
