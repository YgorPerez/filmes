// The films of a Session's versions, as the group stats read them.

import { Effect } from 'effect'
import { readPeople } from '../../people/people.ts'
import { Owner } from '../../runtime/Owner.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
} from '../../data/yaml.ts'
import { onScreen, sessionVersions } from '../../sessions/file.ts'
import { personCompatibility } from '../../people/compatibility.ts'
import { AccountAccess } from '../../runtime/AccountAccess.ts'

// Which Sessions a viewer may see in the stats: a Dono sees every Session,
// as the app's Sessions list does (#131); any other Pessoa only the ones
// she was among the Presentes of. Without a viewer (a script), the first
// Dono's view.

/** Whether the viewer may see a Session with these Presentes. */
export const sessionAccess = Effect.gen(function* () {
  const viewer = yield* Owner
  const people = yield* readPeople
  const dono =
    viewer === null || people.some((p) => p.slug === viewer && p.owner)
  return (attendees: ReadonlyArray<string>): boolean =>
    dono || (viewer !== null && attendees.includes(viewer))
})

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

// The Compatibilidade of each pair of the group (#613), as each one's page
// gives it (`people/compatibility.ts`): only a pair that shares
// `[compatibility] min_shared` films is there. A Casa's members (#626) may
// include a Pessoa the viewer's Conta has no Acesso to (#516): she is left
// out of the pairs, as the Pessoa page would not exist for that Conta
// (#1104).

export interface PairStat {
  /** The two slugs, in the order asked. */
  readonly people: readonly [string, string]
  /** Films both rated. */
  readonly shared: number
  /** 0 to 1. */
  readonly agreement: number
}

/** The pairs that count, in the order asked, of the Pessoas the Conta
 * sees. */
export const groupCompatibility = (asked: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const access = yield* AccountAccess
    const people = asked.filter((p) => access === null || access.people.has(p))
    const pairs: PairStat[] = []
    for (const [index, person] of people.entries()) {
      const rest = people.slice(index + 1)
      if (rest.length === 0) break
      const { others } = yield* personCompatibility({ person, among: rest })
      for (const other of rest) {
        const pair = others.find((o) => o.person === other)
        if (pair !== undefined)
          pairs.push({
            people: [person, other],
            shared: pair.shared,
            agreement: pair.agreement,
          })
      }
    }
    return pairs
  })
