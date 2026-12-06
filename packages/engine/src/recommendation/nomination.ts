// Indicação [nomination] (#506, map #456): a Presente puts a film forward
// for the open Session. At the redo, the nominated film is a kept film:
// it takes the first free number after the Mantidos (the list grows by one
// when none is free, so no Mantido leaves for it), and the Vetos of every
// Presente, the Restrições and the IMDb minimum hold for it as for any kept
// film. A film already on the list keeps its number. Either way it carries
// the line "indicado por X", which is no Fato and weighs nothing.

import { makeEvidence, type Evidence } from '../evidence/Evidence.ts'
import { nominationStrength } from '../evidence/ruler.ts'

/** The `source` of the line "indicado por X". */
export const NOMINATION_SOURCE = 'indicacao'

/** One Presente's open nomination, as the Session keeps it. */
export interface Nomination {
  readonly person: string
  readonly film: string
  /** YYYY-MM-DD. */
  readonly date: string
}

/** Film → who nominated it, in the order of `nominations`. */
export const nominatedBy = (
  nominations: ReadonlyArray<Nomination>,
): ReadonlyMap<string, ReadonlyArray<string>> => {
  const by = new Map<string, string[]>()
  for (const { person, film } of nominations)
    by.set(film, [...(by.get(film) ?? []), person])
  return by
}

/** The kept positions with each nominated film that is not kept at the
 * first free number. */
export const withNominated = (
  positions: ReadonlyMap<string, number>,
  films: Iterable<string>,
): Map<string, number> => {
  const all = new Map(positions)
  const taken = new Set(all.values())
  let next = 1
  for (const film of films) {
    if (all.has(film)) continue
    while (taken.has(next)) next++
    all.set(film, next)
    taken.add(next)
  }
  return all
}

/** "Teo", "Teo e Iara", "Teo, Iara e Rosa". */
const names = (list: ReadonlyArray<string>): string =>
  list.length < 2
    ? list.join('')
    : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`

/** The film line "indicado por Teo". */
export const nominationLine = (
  filmId: string,
  who: ReadonlyArray<string>,
  date: string,
): Evidence =>
  makeEvidence({
    person: null,
    filmId,
    text: `indicado por ${names(who)}`,
    source: NOMINATION_SOURCE,
    date,
    strength: nominationStrength(),
    kind: 'metadata',
    factId: null,
    base: 0,
    countsAsFact: false,
  })
