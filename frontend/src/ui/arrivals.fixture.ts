// Arrivals for the Chegou page's stories and tests (#1176): two films on
// one day, one on an earlier day in another Casa, and one whose service
// has no name (the list of services did not open).

import type { ArrivalCard, ArrivalsScreenPage } from '#/platform/arrivals'

const arrival = (
  film: string,
  title: string,
  day: string,
  fields: Partial<ArrivalCard> = {},
): ArrivalCard => ({
  household: 'casa-do-bruno',
  householdName: 'Casa do Bruno',
  film,
  title,
  year: 2023,
  day,
  service: { id: 8, name: 'Netflix', logo: null },
  whose: 'Está na sua lista',
  poster: null,
  ...fields,
})

export const ARRIVAL_ITEMS: readonly ArrivalCard[] = [
  arrival('tt9000105', 'Sal e Ferrugem', '2026-11-28', {
    whose: 'Está na sua lista e na de Iara',
  }),
  arrival('tt9000104', 'As Horas Lentas', '2026-11-28', {
    year: 2021,
    service: { id: 1899, name: 'Max', logo: null },
    whose: 'Está na lista da Casa',
  }),
  arrival('tt9000101', 'O Farol de Areia', '2026-11-21', {
    year: 2012,
    household: 'amigos-do-volei',
    householdName: 'Amigos do vôlei',
    service: { id: 119, name: null, logo: null },
    whose: 'Está na lista de Teo',
  }),
]

export const ARRIVALS_PAGE: ArrivalsScreenPage = {
  items: ARRIVAL_ITEMS,
  next: null,
  households: 2,
  withServices: 2,
}

/** The empty page of a Dono with `households` Casas, `withServices` of
 * them with Serviços. */
export const emptyArrivals = (
  households: number,
  withServices: number,
): ArrivalsScreenPage => ({ items: [], next: null, households, withServices })
