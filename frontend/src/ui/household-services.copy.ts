// The words of a Casa's Serviços (#494).
import { WATCH } from './watch-providers.copy'

export const SERVICES = {
  title: 'Serviços',
  lead: 'Os streamings que a Casa tem. O “só o que temos” deixa só os filmes que um deles tem.',
  common: 'Os mais comuns',
  search: 'Outro serviço',
  searchHint: 'busque pelo nome',
  searchPlaceholder: 'ex.: Looke, Telecine',
  noMatch: (query: string) => `Nenhum serviço do Brasil com “${query}”.`,
  /** TMDB's list did not open: the Casa can drop a service, not gain one. */
  offline:
    'A lista de serviços do Brasil não abriu agora. Dá para tirar um serviço, mas não pôr.',
  none: 'A Casa ainda não tem nenhum serviço.',
  /** The folded section's line with none (#1239): what to do there. */
  pick: 'escolha os streamings da Casa',
  /** A Serviço of the Casa that TMDB's list does not give now. */
  unknownName: (id: number) => `Serviço ${id}`,
  /** The way to the Chegou page (#1176). */
  arrivals: 'Ver o que chegou nestes serviços',
  save: 'Salvar serviços',
  saving: 'Salvando…',
  attribution: WATCH.attribution,
} as const
