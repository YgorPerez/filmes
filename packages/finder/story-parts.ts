// The parts of the stories' shows (#4189).
import type { Part } from './show-parts'

type Season = {
  readonly number: number
  readonly episodes: readonly {
    readonly episode: string
    readonly number: number | null
    readonly year: number | null
  }[]
}

/** `seasons` cut into parts: each has what to call it, how many Episódios and her Nota of it. */
export function partsOver(
  seasons: readonly Season[],
  cuts: readonly { label: string; size: number; rating?: number }[],
): Part[] {
  const run = seasons.flatMap((season) =>
    season.episodes.map((episode) => ({ ...episode, season: season.number })),
  )
  let start = 0
  return cuts.map(({ label, size, rating }) => {
    const episodes = run.slice(start, start + size)
    const [first, last] = [episodes[0]!, episodes.at(-1)!]
    const absolute = { from: start + 1, to: start + size }
    start += size
    return {
      label,
      from: { season: first.season, number: first.number! },
      to: { season: last.season, number: last.number! },
      absolute,
      year: first.year,
      endYear: last.year,
      episodes: episodes.map(({ episode }) => episode),
      rating: rating ? { value: rating, date: '2026-11-20' } : null,
    }
  })
}

/** A show whose second and third Temporadas are two parts each outside. */
export const SPLIT_COURS = [
  { label: 'Temporada 1', size: 12, rating: 9 },
  { label: 'Temporada 2, parte 1', size: 8, rating: 6 },
  { label: 'Temporada 2, parte 2', size: 6 },
  { label: 'O Farol Apagado, parte 1', size: 6 },
  { label: 'O Farol Apagado, parte 2', size: 4 },
] as const
