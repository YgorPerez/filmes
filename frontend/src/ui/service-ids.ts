// TMDB lists some services under two ids (#938): Apple TV+ and Apple's
// store are one Apple TV. The engine names each service once, under its
// most common id, with the others as `aliases`; a form that toggles TMDB's
// list shows the service under the id the Casa or the Session already
// holds, so saving keeps the id it stored.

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
