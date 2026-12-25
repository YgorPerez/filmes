// The Faixas de episódios of a Temporada (#3474, spec #3469 D6), one rule for
// the site, the phone and the TV: a Temporada of more than 100 Episódios is
// read 100 at a time, 1–100, 101–200…, by the Episódio's own number. Each
// client draws the selector its way. Client-safe.

/** How many numbers a range holds, and the longest Temporada without one. */
export const RANGE_SIZE = 100

export type EpisodeRange = {
  /** The numbers it goes from and to. */
  readonly first: number
  readonly last: number
  /** Where its Episódios are in the Temporada, as `slice` takes them. */
  readonly start: number
  readonly end: number
}

/** The ranges of a Temporada, in watching order: none with 100 Episódios or
 * fewer. The first starts and the last ends at an Episódio it has. */
export function episodeRanges(
  episodes: readonly { number: number | null }[],
): readonly EpisodeRange[] {
  if (episodes.length <= RANGE_SIZE) return []
  const numbers = episodes.map(({ number }, place) => number ?? place + 1)
  const turn = (number: number) => Math.floor((number - 1) / RANGE_SIZE)
  const starts = numbers.flatMap((number, place) =>
    place === 0 || turn(number) !== turn(numbers[place - 1]!) ? [place] : [],
  )
  // One range alone is no choice.
  if (starts.length < 2) return []
  return starts.map((start, i) => {
    const end = starts[i + 1] ?? numbers.length
    const before = turn(numbers[start]!) * RANGE_SIZE
    return {
      first: i === 0 ? numbers[start]! : before + 1,
      last: end === numbers.length ? numbers[end - 1]! : before + RANGE_SIZE,
      start,
      end,
    }
  })
}

/** The range open: the one she `chose`, by its first number, else the one
 * with the Episódio at `place` in the Temporada, else the first. */
export const rangeAt = (
  ranges: readonly EpisodeRange[],
  place: number,
  chose?: number,
) =>
  ranges.find(({ first }) => first === chose) ??
  ranges.find(({ start, end }) => place >= start && place < end) ??
  ranges[0]

/** "101–200", as the selector shows it. */
export const rangeText = ({ first, last }: EpisodeRange) =>
  first === last ? String(first) : `${first}–${last}`

/** The same for a screen reader, which skips the dash. */
export const rangeName = ({ first, last }: EpisodeRange) =>
  first === last ? `Episódio ${first}` : `Episódios ${first} a ${last}`

/** The selector's name, with the range open. */
export const rangeLabel = (range: EpisodeRange) =>
  'Escolher faixa de episódios. ' + rangeName(range)

export const closeRanges = 'Fechar faixas'
