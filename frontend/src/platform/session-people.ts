// Whom a Session's forms offer as Presentes: every Pessoa a Dono sees, and the ones she may call. Server only.

import {
  attendeeOptions,
  childAges,
  childBirthYears,
  readPeople,
  type AttendeeOptions,
  type Engine,
  type Outcome,
} from '@filmes/engine'
import type { SessionPerson } from './session-item'

/** Every Pessoa as `viewer` (the logged-in Dono's slug) sees them, she
 * first; `toChoose`, only whom she may call as a Presente (#1156): the
 * members of her Casas, whom she follows and the Pessoas without a Conta
 * she keeps (`attendeeOptions`, over the rule of #516), and the Presentes
 * `keep` of a Session she sees. */
export async function sessionPeople(
  engine: Engine,
  viewer: string | null,
  toChoose = false,
  keep: readonly string[] = [],
): Promise<Outcome<SessionPerson[]>> {
  const found = await peopleToName(engine, viewer, toChoose, keep)
  return found.exitCode === 0
    ? { exitCode: 0, output: found.output.people }
    : found
}

/** Whom the Dono `viewer` may call as a Presente, she first, and the Casa
 * Nova Sessão opens on: the one of her last Session that had one (#1156). */
export const attendeeChoices = (engine: Engine, viewer: string | null) =>
  peopleToName(engine, viewer, true, [])

async function peopleToName(
  engine: Engine,
  viewer: string | null,
  toChoose: boolean,
  keep: readonly string[],
): Promise<Outcome<{ people: SessionPerson[]; lastHousehold: string | null }>> {
  // A Dono with no Conta yet sees no other Conta's Pessoa (#920).
  const as = viewer === null ? undefined : { owner: viewer }
  const listed = await engine.run(readPeople, as)
  if (listed.exitCode !== 0) return listed
  let chosen = listed.output
  let lastHousehold: string | null = null
  if (toChoose) {
    const offered = await engine.run(attendeeOptions, as)
    if (offered.exitCode !== 0) return offered
    const order = attendeeOrder(offered.output, keep)
    chosen = listed.output
      .filter((p) => order.has(p.slug))
      .toSorted((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0))
    lastHousehold = offered.output.lastHousehold
  }
  // Without the ages the forms only miss "por causa de": the engine still
  // applies the Restrição.
  const [ages, years] = await Promise.all([
    engine.run(childAges, as),
    engine.run(childBirthYears, as),
  ])
  const ageOf = (slug: string) =>
    ages.exitCode === 0 ? ages.output[slug] : undefined
  const yearOf = (slug: string) =>
    years.exitCode === 0 ? years.output[slug] : undefined
  return {
    exitCode: 0,
    output: {
      lastHousehold,
      people: chosen
        .map((p) => {
          const childAge = ageOf(p.slug)
          const childBirthYear = yearOf(p.slug)
          return {
            person: p.slug,
            name: p.name,
            owner: viewer === null ? p.owner : p.slug === viewer,
            ...(childAge !== undefined && { childAge }),
            ...(childAge !== undefined &&
              childBirthYear !== undefined && { childBirthYear }),
          }
        })
        .toSorted((a, b) => Number(b.owner) - Number(a.owner)),
    },
  }
}

/** Where each Pessoa to choose comes: the Dono, the members of her Casas,
 * the Presentes kept, then the rest by name. */
const attendeeOrder = (
  offered: AttendeeOptions,
  keep: readonly string[],
): Map<string, number> => {
  const order = new Map<string, number>()
  for (const slug of [
    offered.owner.person,
    ...offered.households.flatMap((h) => h.members.map((m) => m.person)),
    ...keep,
    ...offered.others.map((p) => p.person),
  ])
    if (!order.has(slug)) order.set(slug, order.size)
  return order
}
