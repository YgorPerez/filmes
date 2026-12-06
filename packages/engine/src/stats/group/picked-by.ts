// Puxou a escolha [picked by] (map #586): the Presente whose Ordem put the
// Filme escolhido first, among the films of the version it came from; when
// no Ordem did, the Presente with the highest utility for it in that
// version. Ties count for each. A film from outside every version, or a
// version from before the utilities were kept, has nobody.

import { pyStrValue, yamlToJson, type YamlMapping } from '../../data/yaml.ts'
import { sessionAttendees, sessionVersions } from '../../sessions/file.ts'
import { latestRanking } from '../../sessions/votes.ts'
import { mappingsOf, screenOf } from './films.ts'

const byOrdem = (
  front: YamlMapping,
  screen: ReadonlyArray<string>,
  chosen: string,
): string[] =>
  sessionAttendees(front).filter(
    (person) =>
      (latestRanking(front, person) ?? []).find((film) =>
        screen.includes(film),
      ) === chosen,
  )

const byUtility = (version: YamlMapping, chosen: string): string[] => {
  const item = mappingsOf(version.get('recommendation')).find(
    (film) => pyStrValue(film.get('id') ?? null) === chosen,
  )
  const utility = yamlToJson(item?.get('utility') ?? null)
  if (utility === null || typeof utility !== 'object') return []
  const known = Object.entries(utility).filter(
    (entry): entry is [string, number] => typeof entry[1] === 'number',
  )
  const top = Math.max(...known.map(([, value]) => value))
  return known.filter(([, value]) => value === top).map(([person]) => person)
}

/** Who Puxou a escolha of `chosen` in the Session. */
export const pickedBy = (front: YamlMapping, chosen: string): string[] => {
  const from = sessionVersions(front).findLast((version) =>
    screenOf(version).includes(chosen),
  )
  if (from === undefined) return []
  const ordem = byOrdem(front, screenOf(from), chosen)
  return ordem.length > 0 ? ordem : byUtility(from, chosen)
}
