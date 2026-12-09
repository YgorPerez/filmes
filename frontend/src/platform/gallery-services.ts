// The Galeria's row of service logos (#1177, map #1173): the Serviços of
// the Dono's first Casa that has any, or, with none, the 12 most common of
// Brazil (TMDB's list, JustWatch's data, #494). A service is named and
// drawn from TMDB's list, by the id the list gives it now (a Casa may hold
// an older id of the same service, #938); without the list (no key, TMDB
// down) there is no row. Server only.

import {
  listHouseholds,
  serviceWithId,
  streamingServices,
  type BrowseService,
  type Engine,
  type Outcome,
} from '@filmes/engine'

/** One logo of the row. */
export interface GalleryService {
  /** TMDB's provider id, as the service filter takes it. */
  readonly id: number
  readonly name: string
  /** TMDB's image, or null: the initials. */
  readonly logo: string | null
}

/** The services the row shows when no Casa has any. */
const COMMON_SERVICES = 12

const valueOf = <A>(outcome: Outcome<A>): A | null =>
  outcome.exitCode === 0 ? outcome.output : null

/** The row for the Dono `person`. */
export async function galleryServiceRow(
  engine: Engine,
  person: string,
): Promise<GalleryService[]> {
  const owner = { owner: person }
  const [listed, casas] = await Promise.all([
    engine.run(streamingServices, owner).then(valueOf),
    engine.run(listHouseholds({}), owner).then(valueOf),
  ])
  const offered = listed?.services ?? null
  if (offered === null) return []
  const ours = casas?.households.find((casa) => casa.services.length > 0)
  const services =
    ours === undefined
      ? offered.slice(0, COMMON_SERVICES)
      : ours.services.flatMap((id) => serviceWithId(offered, id) ?? [])
  const row = services.map(({ id, name, logo }) => ({ id, name, logo }))
  return row.filter((s, i) => row.findIndex((r) => r.id === s.id) === i)
}

/** The filter's services with the row's: a logo's service has its name on
 * the sheet and on its chip too. */
export const withRowServices = (
  services: ReadonlyArray<BrowseService>,
  row: ReadonlyArray<GalleryService>,
): BrowseService[] => [
  ...services,
  ...row
    .filter((service) => !services.some((s) => s.id === service.id))
    .map(({ id, name }) => ({ id, name })),
]
