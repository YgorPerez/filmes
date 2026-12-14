import { REQUEST_STEPS } from './request-step-events'

// The Década of Pedir filme's Gênero e época step (#1506, #1531, map
// #1503) is the list filters' decades (`filters.include.decades` and
// `exclude`, #988), the Galeria's three-state chips (#1556). Here, how the
// summary says the ones included.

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
