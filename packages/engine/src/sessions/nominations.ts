// The Session's open nominations (#506), as its frontmatter keeps them;
// `nominate.ts` says the rule.

import { Effect } from 'effect'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { Nomination } from '../recommendation/nomination.ts'
import { engineError } from '../runtime/EngineError.ts'
import { sessionAttendees } from './file.ts'

/** The Session's open nominations, in the order they were made. */
export const storedNominations = (
  front: YamlMapping,
): ReadonlyArray<Nomination> => {
  const list = front.get('nominations')
  return (isSequence(list) ? list : []).filter(isMapping).map((item) => ({
    person: pyStrValue(item.get('person') ?? null),
    film: pyStrValue(item.get('film') ?? null),
    date: pyStrValue(item.get('date') ?? null),
  }))
}

/** `stored` with `nomination` in place of the one of the same Presente. */
export const replacingHers = (
  stored: ReadonlyArray<Nomination>,
  nomination: Nomination,
): ReadonlyArray<Nomination> => [
  ...stored.filter((n) => n.person !== nomination.person),
  nomination,
]

/** `nominations` as the frontmatter keeps them; none removes the field. */
export const setNominations = (
  front: Map<string, YamlValue>,
  nominations: ReadonlyArray<Nomination>,
): void => {
  if (nominations.length === 0) front.delete('nominations')
  else
    front.set(
      'nominations',
      nominations.map(
        (n) =>
          new Map<string, YamlValue>([
            ['person', n.person],
            ['film', n.film],
            ['date', n.date],
          ]),
      ),
    )
}

/** Refused unless `person` is a Presente of the Session `front`. */
export const checkNominator = (front: YamlMapping, person: string) =>
  sessionAttendees(front).includes(person)
    ? Effect.void
    : engineError(
        'invalid_usage',
        `${person} não está entre os Presentes da Sessão; só um Presente indica filme`,
      )
