import { WATCH } from './service-ids'
import { type FilterState } from './ds/filter-state'

/** Só o que temos on the forms (#500). */
export const ONLY_OURS = {
  /** The Onde step's two ways (#1581): Tanto faz, Só o que temos. */
  where: 'Onde vocês vão assistir',
  any: 'Tanto faz',
  chip: 'Só o que temos',
  /** Over what Só o que temos holds, never with Tanto faz (#1645). */
  lead: 'Só entram os filmes que esses serviços têm.',
  /** Under the chip, with the Casa's services: "Netflix e Max, da Casa do
   * Bruno". */
  fromHousehold: (services: readonly string[], household: string) =>
    `${listed(services)}, da ${household}`,
  /** Under the chip, with no Casa that has services. */
  pickLead: 'Marque os serviços que vocês têm. Vale só para esta Sessão.',
  picker: 'Serviços desta Sessão',
  /** A service TMDB's list does not name now. */
  unknownName: (id: number) => `serviço ${id}`,
  /** TMDB's list did not open, and there is nothing marked to show. */
  noList:
    'Não deu para abrir a lista de serviços agora. Tente de novo daqui a pouco.',
  /** On the Casa's Padrões: the services are the Casa's. */
  householdLead: 'usa os Serviços da Casa',
  /** JustWatch's credit wherever its data shows (#482). */
  attribution: WATCH.attribution,
} as const

/** "Netflix", "Netflix e Max", "Netflix, Max e Globoplay". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

/** Whether the Onde step opens on Só o que temos for what the request
 * filters already: a service in or out, an offer type. */
export const oursOpen = (
  filters: { readonly state: FilterState },
  asked: { readonly filters?: { readonly offerTypes?: readonly unknown[] } },
) =>
  filters.state.services !== undefined ||
  (asked.filters?.offerTypes?.length ?? 0) > 0
