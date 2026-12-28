// What a play of an Episódio that has not aired says when nothing was found,
// and the one it offers instead (#4920). The server decides it, with its own
// Hoje, and writes it into the answer of the resolver, so every client shows
// the same words and none keeps the rule.

import { type AirDate, futureAirDate } from './dates.ts'
import { episodeAirDate } from './play-labels.ts'

type Episode = AirDate & {
  episode: string
  season: number | null
  number: number | null
  code: string | null
  title: string
  /** Of a last season that TMDB does not have yet. */
  unlisted?: boolean
}

/** The last Episódio that aired, and its button. */
export type LastAired = {
  episode: string
  season: number
  number: number
  code: string
  title: string
  label: string
}
/** Beside `no_source`, which older clients go on reading. */
export type NotAired = { message: string; last?: LastAired }

const hasAired = ({ airDate, today }: AirDate) =>
  !!airDate && !!today && airDate <= today

/** The Episódio at `at` is still to air. With no day, only once its season's
 * calendar was read, or TMDB does not have the season, and no later one
 * aired. */
function toAir(episodes: readonly Episode[], at: number) {
  const episode = episodes[at]!
  if (episode.airDate) return futureAirDate(episode)
  const known = !!episode.today || !!episode.unlisted
  return known && !episodes.slice(at + 1).some(hasAired)
}

function lastAired(
  episodes: readonly Episode[],
  at: number,
  available: (season: number, number: number) => boolean,
): LastAired | undefined {
  for (let i = episodes.length - 1; i >= 0; i--) {
    const { episode, season, number, code, title } = episodes[i]!
    // A season before this one aired, even if nobody read its calendar.
    const aired = i < at ? !toAir(episodes, i) : hasAired(episodes[i]!)
    if (!aired || !season || !number || !code) continue
    // Two of the same number are not told apart by the resolver.
    if (episodes.some((e, other) => other !== i && e.code === code)) continue
    if (available(season, number))
      return {
        episode,
        season,
        number,
        code,
        title,
        label: `Assistir ao último que estreou · ${code}`,
      }
  }
  return undefined
}

/** `episodes` in watching order; none when the Episódio aired, or nobody
 * knows. */
export function notAired(
  episodes: readonly Episode[],
  season: number,
  number: number,
  available: (season: number, number: number) => boolean,
): NotAired | undefined {
  const at = episodes.findIndex(
    (e) => e.season === season && e.number === number,
  )
  if (at < 0 || !toAir(episodes, at)) return undefined
  const { airDate } = episodes[at]!
  const day = airDate ? episodeAirDate(episodes[at]!) : 'Sem data de estreia'
  return {
    message: `Este episódio ainda não estreou · ${day}`,
    last: lastAired(episodes, at, available),
  }
}
