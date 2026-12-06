// Nada agradou? (#549, map #454): when two consecutive versions of an open
// Session had every film on the screen Trocado or Já vi, the request is
// wrong, and the next Cartaz asks the Dono for a new one instead of only
// redoing the list. A version's own `swapped` (the Trocar, "outras opções")
// and the next version's `dropped` with the `seen` or `swapped` cause (the
// Já vi and the Trocar of the Cartaz, the Votos) say what was refused.

import { Effect } from 'effect'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { isOpen, readSession, sessionVersions, shownFilms } from './file.ts'

/** How many versions in a row, all refused, ask for a new request. */
export const REFUSED_VERSIONS = 2

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && value !== null && isSequence(value) ? value : []

const REFUSED_CAUSES = new Set(['seen', 'swapped'])

/** Whether every film on `version`'s screen was Trocado or Já vi, as
 * `next` (the version that followed it) recorded it. */
const allRefused = (version: YamlMapping, next: YamlMapping): boolean => {
  const refused = new Set(listOf(version.get('swapped')).map(pyStrValue))
  for (const drop of listOf(next.get('dropped')).filter(isMapping))
    if (REFUSED_CAUSES.has(pyStrValue(drop.get('cause') ?? null)))
      refused.add(pyStrValue(drop.get('id') ?? null))
  const screen = shownFilms(version)
  return screen.length > 0 && screen.every((film) => refused.has(film.id))
}

/** Whether an open Session's current version follows `REFUSED_VERSIONS`
 * versions in a row with every film refused. */
export const asksRequest = (front: YamlMapping): boolean => {
  if (!isOpen(front)) return false
  const last = sessionVersions(front).slice(-(REFUSED_VERSIONS + 1))
  const pairs = last.slice(1).map((next, i) => [last[i], next] as const)
  return (
    pairs.length === REFUSED_VERSIONS &&
    pairs.every(
      ([version, next]) => version !== undefined && allRefused(version, next),
    )
  )
}

/** `asksRequest` of Session `id`. */
export const sessionAsksRequest = (id: string) =>
  Effect.map(readSession(id), ({ frontmatter }) => asksRequest(frontmatter))
