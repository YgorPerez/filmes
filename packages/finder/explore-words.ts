import { listed } from './words.ts'
import { LIST_FILTERS, SORT_LABELS } from './filter-options.ts'

// The words of Explorar's chips (#2154), apart from their builder so a
// page's entry chunk can say them without it. Client-safe.

const thousands = (n: number) => n.toLocaleString('pt-BR')

/** An offer in a chip's few words (#1177). */
const OFFER_WORDS = {
  assinatura: 'assinatura',
  gratis: 'grátis',
  aluguel: 'aluguel',
  compra: 'compra',
} as const

/** The words of Explorar's chips, the same on the web, the phone and the TV. */
export const EXPLORE_WORDS = {
  /** What opens O que assistir? from a title, here and on its page. */
  similar: {
    film: 'O que assistir parecido com este?',
    show: 'O que assistir parecido com esta?',
    anime: 'O que assistir parecido com este?',
  },
  /** A filter off, the same word as in O que assistir? (#1556). */
  any: 'Qualquer',
  genre: 'Gênero',
  /** The decades, with this year and the last (#3175). */
  year: LIST_FILTERS.year,
  /** Without them, in O que assistir?. */
  decade: LIST_FILTERS.groups.decades,
  /** #1703: until her first stored set is there, the page is Mais votados. */
  computing: 'Calculando suas Notas previstas. Enquanto isso, os mais votados.',
  /** No title is left. */
  none: 'Nenhum título com esses filtros',
  /** The search alone, without the filters. */
  everywhere: 'Buscar em todo o catálogo',
  /** The quick bar's chip (#1478). */
  quickRating: 'Nota mínima',
  ratingOf: (n: number) => `${n.toLocaleString('pt-BR')} ou mais`,
  /** The same Notas in Filtros (#3176), a line of marks: "7+". */
  rating: SORT_LABELS.nota,
  ratingMark: (n: number) => `${n.toLocaleString('pt-BR')}+`,
  topRatedTitle: 'Maior nota',
  topRated: (n: number) => `Top ${thousands(n)}`,
  /** The chips of the filters that are not a list (#1102). */
  chips: {
    nota: (n: number) => `Nota ${n.toLocaleString('pt-BR')}+`,
    below: (n: number) => `Nota abaixo de ${n.toLocaleString('pt-BR')}`,
    votos: (n: number) =>
      n >= 1000
        ? `${thousands(n / 1000)} mil+ votos`
        : `${thousands(n)}+ votos`,
    fewerVotes: (n: number) =>
      `Menos de ${n >= 1000 ? `${thousands(n / 1000)} mil` : thousands(n)} votos`,
    classificacao: (rating: string | number) =>
      rating === 'L' ? 'Livre' : `Até ${rating} anos`,
    aboveAgeRating: (rating: string | number) =>
      rating === 'L' ? 'Acima de livre' : `Acima de ${rating} anos`,
    /** The offers that count, when not the default (#1177). */
    oferta: (offers: readonly (keyof typeof OFFER_WORDS)[]) =>
      `Conta: ${listed(offers.map((offer) => OFFER_WORDS[offer]))}`,
  },
  seenAny: 'Tanto faz',
  /** Gênero's and Ano's quick menus, first: the group off (#1556). */
  listAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  /** The removable chip of "Já vi?" (#1977): Dar notas starts at "Não". */
  seenChip: (seen: boolean) => (seen ? 'Já vi? Sim' : 'Já vi? Não'),
  watchlist: 'Na minha lista',
  votes: 'Votos no IMDb',
  votesOf: (n: number) =>
    `${n >= 1000 ? `${thousands(n / 1000)} mil` : thousands(n)} ou mais`,
  ageRating: 'Classificação até',
  ageRatingOf: (rating: string | number) =>
    rating === 'L' ? 'Livre' : `${rating} anos`,
  /** With a service on, which of its offers count (#1177). */
  offers: 'O que conta no serviço',
  offerNames: {
    assinatura: 'Assinatura',
    gratis: 'Grátis ou com anúncios',
    aluguel: 'Aluguel',
    compra: 'Compra',
  },
  filmList: 'Lista de filmes',
  /** Over the tags in Filtros, and its chip in Explorar (#3843). */
  allTagsTitle: 'Com mais de uma tag',
  allTags: 'Só com todas elas',
  allTagsChip: 'Com todas as tags',
  services: 'Onde assistir',
  clearSearch: 'Limpar a busca',
  justWatch: 'dados: JustWatch',
  sort: 'Ordem',
  /** The button beside Filtros (#2942) and what it opens: the order, then
   * the size of the posters. */
  display: 'Ordenar e exibir',
  displayNow: (order: string) => `Ordenar e exibir: ${order}`,
  perLine: 'Pôsteres por linha',
  /** The order on, for the apps that still draw it in the row (#1543). */
  sortBy: (order: string) => `Ordenar: ${order}`,
  sorts: SORT_LABELS,
  /** Filtros' last section: the facets that are not open above it. */
  moreFilters: 'Mais filtros',
  kinds: 'Tipo de título',
  /** A group runs the Recomendação of one kind (#2713), said when the kinds
   * on ask for both. */
  groupKind: {
    filme: 'Em grupo, a lista é de um tipo só: aqui, filmes.',
    serie: 'Em grupo, a lista é de um tipo só: aqui, séries.',
    /** Anime alone starts at the séries (#3189). */
    anime:
      'Em grupo, a lista é de um tipo só: aqui, as séries de anime. Para ver os filmes, exclua Séries.',
  },
  /** The editorial shelves (#658): a row of links, and their filters. */
  shelves: 'Destaques',
  /** The Destaques that are lists of their own (#2715): the Lançamentos
   * and, with a Casa that has Serviços, Chegou. */
  releases: 'Lançamentos',
  arrivals: 'Chegou',
  /** The order each of them has of its own (#2970), under Ordenar. */
  ownOrder: { lancamentos: 'Popularidade', chegou: 'Chegou por último' },
  /** Chegou with nothing in it, on the phone and the TV (#2868). */
  noArrivals:
    'Nada chegou ainda. O Finder confere os serviços da Casa uma vez por dia.',
  /** The header's first row (#2715): the page's name for a screen reader,
   * the sheet's button and Dar notas. */
  title: 'Explorar',
  filters: 'Filtros',
  rate: 'Dar notas',
} as const
