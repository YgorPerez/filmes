import type { GroupStatsPage } from '#/platform/group-stats'
import { YOU } from './group-stats.copy'

// The Pessoas of a group's Estatísticas and Retrospectiva (#623, #625):
// each keeps one colour, by her order in the address, and her initial.
// The Dono who looks is "você" (#1233).

export interface Member {
  readonly slug: string
  readonly name: string
  readonly color: number
  readonly initial: string
}

export const membersOf = (
  people: GroupStatsPage['people'],
  viewer?: string,
): Member[] =>
  people.map((p, index) => ({
    ...p,
    name: p.slug === viewer ? YOU : p.name,
    color: index + 1,
    initial: p.name.charAt(0).toUpperCase(),
  }))

/** Who a slug is: a member's name, else the name the page knows (a
 * Presente of a shared Session outside the group), never the slug. */
export const nameIn =
  (members: readonly Member[], names: Readonly<Record<string, string>> = {}) =>
  (slug: string) =>
    members.find((m) => m.slug === slug)?.name ?? names[slug] ?? SOMEONE

/** A Pessoa the page has no name for. */
const SOMEONE = 'outra Pessoa'
