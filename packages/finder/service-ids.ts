// TMDB lists some services under two ids (#938): Apple TV+ and Apple's store are one Apple TV. The engine names each
// service once, under its most common id, with the others as `aliases`; a form that toggles TMDB's list shows the
// service under the id the Casa or the Session already holds, so saving keeps the id it stored.

type Listed = { id: number; aliases?: readonly number[] }

/** The list, each service under the id `held` has of it. */
export const asHeld = <T extends Listed>(
  services: readonly T[],
  held: ReadonlySet<number>,
): T[] =>
  services.map((service) => {
    if (held.has(service.id)) return service
    const id = service.aliases?.find((alias) => held.has(alias))
    return id === undefined ? service : { ...service, id }
  })

/** How many of the list are toggles; the rest are found by name. */
const COMMON_SERVICES = 12

export function serviceGroups<
  T extends Listed,
  C extends { id: number },
>(services: { offered: T[] | null; chosen: C[] }) {
  // A service TMDB lists under another id shows under the Casa's (#938).
  const held = new Set(services.chosen.map((s) => s.id))
  const offered =
    services.offered === null ? null : asHeld(services.offered, held)
  const common = offered?.slice(0, COMMON_SERVICES) ?? []
  const rest = offered?.slice(COMMON_SERVICES) ?? []
  // The Casa's that the list does not give (or all, without it).
  const listed = new Set(offered?.map((s) => s.id))
  const unlisted = services.chosen.filter((s) => !listed.has(s.id))
  return { offered, common, rest, unlisted }
}
