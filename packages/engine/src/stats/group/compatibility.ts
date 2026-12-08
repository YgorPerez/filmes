// The Compatibilidade of each pair of the group (#613), as each one's page
// gives it (`people/compatibility.ts`): only a pair that shares
// `[compatibility] min_shared` films is there. A Casa's members (#626) may
// include a Pessoa the viewer's Conta has no Acesso to (#516): she is left
// out of the pairs, as the Pessoa page would not exist for that Conta
// (#1104).

import { Effect } from 'effect'
import { personCompatibility } from '../../people/compatibility.ts'
import { AccountAccess } from '../../runtime/AccountAccess.ts'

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
