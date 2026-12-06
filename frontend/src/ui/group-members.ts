import type { GroupStatsPage } from '#/platform/group-stats'

// The Pessoas of a group's Estatísticas and Retrospectiva (#623, #625):
// each keeps one colour, by her order in the address, and her initial.

export interface Member {
  readonly slug: string
  readonly name: string
  readonly color: number
  readonly initial: string
}

export const membersOf = (people: GroupStatsPage['people']): Member[] =>
  people.map((p, index) => ({
    ...p,
    color: index + 1,
    initial: p.name.charAt(0).toUpperCase(),
  }))

/** Her name by slug, the slug for someone the page does not know. */
export const nameIn = (members: readonly Member[]) => (slug: string) =>
  members.find((m) => m.slug === slug)?.name ?? slug
