import { SORT_LABELS } from './filter-options.ts'
import type { GallerySearch } from './filter-query.ts'

// The words of Explorar's chips (#2154), apart from their builder so a
// page's entry chunk can say them without it. Client-safe.

const thousands = (n: number) => n.toLocaleString('pt-BR')

const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

/** An offer in a chip's few words (#1177). */
const OFFER_WORDS = {
  assinatura: 'assinatura',
  gratis: 'grátis',
  aluguel: 'aluguel',
  compra: 'compra',
} as const

/** The words of Explorar's chips, the same on the web, the phone and the TV. */
export const EXPLORE_WORDS = {
  /** A filter off, the same word as in Pedir filme (#1556). */
  any: 'Qualquer',
  genre: 'Gênero',
  decade: 'Década',
  /** The quick bar's chip (#1478). */
  quickRating: 'Nota mínima',
  ratingOf: (n: number) => `${n.toLocaleString('pt-BR')} ou mais`,
  topRated: (n: number) => `Os ${thousands(n)} de maior nota`,
  /** The chips of the filters that are not a list (#1102). */
  chips: {
    nota: (n: number) => `Nota ${n.toLocaleString('pt-BR')}+`,
    votos: (n: number) =>
      n >= 1000
        ? `${thousands(n / 1000)} mil+ votos`
        : `${thousands(n)}+ votos`,
    classificacao: (rating: string | number) =>
      rating === 'L' ? 'Livre' : `Até ${rating} anos`,
    /** The offers that count, when not the default (#1177). */
    oferta: (offers: readonly (keyof typeof OFFER_WORDS)[]) =>
      `Conta: ${andList(offers.map((offer) => OFFER_WORDS[offer]))}`,
    /** Away from the sheet's "Lançamento" (#1235), the chip names it. */
    ano: { este: 'Lançados este ano', passado: 'Lançados no ano passado' },
  },
  seenAny: 'Tanto faz',
  /** Gênero's and Década's quick menus, first: the group off (#1556). */
  listAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  /** The removable chip of "Já vi?" (#1977): Dar notas starts at "Não". */
  seenChip: (seen: boolean) => (seen ? 'Já vi? Sim' : 'Já vi? Não'),
  watchlist: 'Na minha lista',
  filmList: 'Lista de filmes',
  services: 'Onde assistir',
  justWatch: 'dados: JustWatch',
  sort: 'Ordem',
  /** The button in the filter row (#1543): the order on. */
  sortBy: (order: string) => `Ordenar: ${order}`,
  sorts: SORT_LABELS,
  /** Explorar's sheet of what the quick chips do not hold (#1478). */
  moreFilters: 'Mais filtros',
  /** The Séries de TV (#531): the switch at the top (#2182). */
  films: 'Filmes',
  shows: 'Séries',
  kinds: 'Filmes ou séries',
  /** The editorial shelves (#658): a row of links, and their filters. */
  shelves: 'Destaques',
} as const

/** The Destaques (#658), each its own filters; `top` names the last,
 * "Os 250 de maior nota". */
export const shelvesOf = (top: string) =>
  [
    { label: 'Palma de Ouro', search: { premio: 'Q179808' } },
    { label: 'Criterion', search: { curadoria: 'Q1204187' } },
    { label: 'Oscar de melhor filme', search: { premio: 'Q102427' } },
    { label: top, search: { maior_nota: 'sim', ordem: 'nota' } },
  ] as const satisfies ReadonlyArray<{
    label: string
    search: GallerySearch
  }>
