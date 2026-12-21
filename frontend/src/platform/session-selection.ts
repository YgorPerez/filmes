import {
  sessionVersions,
  shownFilms,
  tonightOf,
  yamlToJson,
  type YamlMapping,
} from '@filmes/engine'

/** The Presentes' slugs. */
export const attendeeSlugs = (attendees: unknown): string[] =>
  Array.isArray(attendees) ? attendees.map(String) : []

export const attendeesOf = (front: YamlMapping) =>
  attendeeSlugs(yamlToJson(front.get('attendees') ?? null))

/** The film the Session is about, as the Lembrete has it: the Feedback's
 * (null for "não vimos nada"), or tonight's once confirmed. */
export function filmOf(
  front: YamlMapping,
): { id: string; title: string } | null {
  const tonight = tonightOf(front)
  if (tonight !== null)
    return tonight.confirmed ? { id: tonight.film, title: tonight.title } : null
  const chosen = yamlToJson(front.get('chosen') ?? null)
  if (typeof chosen !== 'string' || chosen === '') return null
  const shown = sessionVersions(front)
    .flatMap(shownFilms)
    .find((film) => film.id === chosen)
  return { id: chosen, title: shown?.title ?? chosen }
}
