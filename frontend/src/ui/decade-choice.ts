import type { ListState } from '#/content/list-filter-params'
import { REQUEST_STEPS } from './request-steps.copy'

// The Década of Pedir filme's Gênero e época step (#1506, #1531, map #1503): the chips
// are the decades the list filters include (`filters.include.decades`,
// #988), any number of them, and the group's own "Tanto faz" is on while
// none is. The decades a draft excludes stay excluded.

/** The decades of the list filters, as the step reads and sets them. */
export type DecadeBinding = {
  chosen: readonly number[]
  choose: (decades: readonly number[]) => void
}

/** The decades a chip says, the most asked first. */
export const DECADES = [2020, 2010, 2000, 1990, 1980, 1970, 1960] as const

/** The decades the list filters include, oldest first. */
export const chosenDecades = (state: ListState): number[] =>
  Object.entries(state.decades ?? {})
    .filter(([, side]) => side === 'include')
    .map(([value]) => Number(value))
    .sort((a, b) => a - b)

/** The decades after a tap on `decade`: on when it was off, off when it
 * was on. */
export const toggleDecade = (
  chosen: readonly number[],
  decade: number,
): number[] =>
  chosen.includes(decade)
    ? chosen.filter((d) => d !== decade)
    : [...chosen, decade].sort((a, b) => a - b)

/** The list filters with `decades` as the ones included: a decade
 * excluded and now chosen is included; the other exclusions
 * stay. */
export function withDecades(
  state: ListState,
  decades: readonly number[],
): ListState {
  const chosen = new Set(decades)
  const kept = Object.entries(state.decades ?? {}).filter(
    ([value, side]) => side === 'exclude' && !chosen.has(Number(value)),
  )
  const next = Object.fromEntries([
    ...kept,
    ...decades.map((d) => [String(d), 'include'] as const),
  ])
  const rest = Object.fromEntries(
    Object.entries(state).filter(([group]) => group !== 'decades'),
  )
  return Object.keys(next).length > 0 ? { ...rest, decades: next } : rest
}

const short = (decade: number) =>
  decade < 2000 ? String(decade).slice(2) : String(decade)

/** The decades as the summary says them: "anos 80", "anos 80 e 90",
 * "anos 70, 80 e 2000"; null with none. */
export function decadesLine(decades: readonly number[]): string | null {
  const sorted = [...decades].sort((a, b) => a - b)
  if (sorted.length === 0) return null
  if (sorted.length === 1) return REQUEST_STEPS.decade(sorted[0] as number)
  const words = sorted.map(short)
  return `anos ${words.slice(0, -1).join(', ')} e ${words.at(-1)}`
}
