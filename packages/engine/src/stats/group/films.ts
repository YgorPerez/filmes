// The films of a Session's versions, as the group stats read them.

import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../../data/yaml.ts'
import { onScreen, sessionVersions } from '../../sessions/file.ts'

/** The mappings of a list field, or none. */
export const mappingsOf = (value: YamlValue | undefined): YamlMapping[] =>
  isSequence(value) ? value.filter(isMapping) : []

/** The films of a version the Dono saw, by id. */
export const screenOf = (version: YamlMapping): string[] =>
  onScreen(version)
    .filter(isMapping)
    .map((film) => pyStrValue(film.get('id') ?? null))

/** A film's title in the Session: the Cartaz's (`title_pt`) or the
 * Catálogo's, from the latest version that has it; null when none does. */
export const titleIn = (front: YamlMapping, film: string): string | null => {
  for (const version of sessionVersions(front).toReversed())
    for (const field of ['shown', 'recommendation']) {
      const item = mappingsOf(version.get(field)).find(
        (f) => pyStrValue(f.get('id') ?? null) === film,
      )
      const title = item?.get('title_pt') ?? item?.get('title')
      if (typeof title === 'string') return title
    }
  return null
}
