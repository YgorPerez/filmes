// What a Session went through on the Cartaz (#272), for the pages around
// it: the acrescentares, the stars, and the films that left the shelf.
// The request (`context.request`) keeps the words the Dono opened with;
// the acrescentares say what came after ("chegou a Rosa").

import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  yamlToJson,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import { searchKey } from '../catalog/search-key.ts'
import { sessionVersions, shownFilms } from './file.ts'
import { gesturedFilms } from './seen-gestures.ts'

const listOf = (value: YamlValue | undefined): ReadonlyArray<YamlValue> =>
  value !== undefined && pyTruthy(value) && isSequence(value) ? value : []

const mappings = (value: YamlValue | undefined): YamlMapping[] =>
  listOf(value).filter(isMapping)

/** Every reply of the Session: the earlier versions in order, then the
 * current one. */
const repliesOf = (front: YamlMapping): YamlMapping[] => [
  ...mappings(front.get('versions')).flatMap((version) =>
    mappings(version.get('replies')),
  ),
  ...mappings(front.get('replies')),
]

/** The acrescentar names her: its words hold her slug's name ("chegou o
 * Fasubi" names `fasubi`; `ana-2` is "ana", `ana-maria` "ana maria"). */
const names = (text: string, slug: string): boolean => {
  const name = searchKey(slug.replace(/-\d+$/u, ''))
  return name !== '' && ` ${searchKey(text)} `.includes(` ${name} `)
}

/** Every acrescentar of the Session's replies, each once, in order, as the
 * request is now (#1092): one that names a Presente who has since left
 * ("chegou o Fasubi", and Editar Presentes took him out) goes. */
export const additionsOf = (front: YamlMapping): string[] => {
  const now = new Set(listOf(front.get('attendees')).map(pyStrValue))
  const gone = [...everyAttendee(front)].filter((slug) => !now.has(slug))
  const additions: string[] = []
  for (const reply of repliesOf(front)) {
    const addition = reply.get('addition')
    if (addition === undefined || !pyTruthy(addition)) continue
    const text = pyStrValue(addition).trim()
    if (text === '' || additions.includes(text)) continue
    if (!gone.some((slug) => names(text, slug))) additions.push(text)
  }
  return additions
}

/** The stars each film got on the Cartaz, the last ones given, by IMDb
 * id. */
export const starsOf = (front: YamlMapping): Record<string, number> => {
  const stars: Record<string, number> = {}
  for (const reply of repliesOf(front))
    for (const film of mappings(reply.get('films'))) {
      const given = yamlToJson(film.get('stars') ?? null)
      if (typeof given === 'number')
        stars[pyStrValue(film.get('id') ?? null)] = given
    }
  return stars
}

/** A film of an earlier version. */
export interface EarlierFilm {
  readonly id: string
  readonly title: string
}

/** The films of the earlier versions that the current one no longer has,
 * each once, in the order they first showed. */
export const earlierFilmsOf = (front: YamlMapping): EarlierFilm[] => {
  const current = new Set(
    mappings(front.get('recommendation')).map((item) =>
      pyStrValue(item.get('id') ?? null),
    ),
  )
  const earlier = new Map<string, string>()
  for (const version of mappings(front.get('versions')))
    for (const item of mappings(version.get('recommendation'))) {
      const id = pyStrValue(item.get('id') ?? null)
      if (current.has(id) || earlier.has(id)) continue
      earlier.set(id, pyStrValue(item.get('title') ?? id))
    }
  return [...earlier].map(([id, title]) => ({ id, title }))
}

/** The Session's Presentes, of every version. */
export const everyAttendee = (front: YamlMapping): Set<string> =>
  new Set(
    sessionVersions(front).flatMap((version) =>
      listOf(version.get('attendees')).map(pyStrValue),
    ),
  )

/** The films the Session Trocou by choice (#522): each version's
 * `swapped` (the Cartaz's Trocar and Nunca mais, a Voto não, `--trocar`),
 * but not a version's whole screen at once ("Outras opções") nor a film a
 * Presente said she saw by a swipe gesture. A Já vi of the Cartaz
 * (`trocar: já vi`) is a Já visto, which the caller reads. */
export const explicitSwapsOf = (front: YamlMapping): Set<string> => {
  const gestured = gesturedFilms(front)
  const swaps = new Set<string>()
  for (const version of sessionVersions(front)) {
    const swapped = new Set(listOf(version.get('swapped')).map(pyStrValue))
    const screen = shownFilms(version)
    if (screen.length > 1 && screen.every((film) => swapped.has(film.id)))
      continue
    for (const id of swapped) if (!gestured.has(id)) swaps.add(id)
  }
  return swaps
}
