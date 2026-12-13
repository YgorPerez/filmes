// The Galeria's words (#556).

import { LIST_FILTERS } from './list-filters.copy'
import { NOMINATE } from './nominate.copy'
import { ratingText } from './ds/nota'

const thousands = (n: number) => n.toLocaleString('pt-BR')

const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

const LOOKED_IN = {
  votos: 'mais votados',
  prevista: 'de maior Nota prevista',
  nota: 'de nota mais alta',
  ano: 'mais novos',
  antigos: 'mais antigos',
  curtos: 'mais curtos',
  longos: 'mais longos',
  titulo: 'primeiros de A a Z',
} as const

/** An offer in a chip's few words (#1177). */
const OFFER_WORDS = {
  assinatura: 'assinatura',
  gratis: 'grátis',
  aluguel: 'aluguel',
  compra: 'compra',
} as const

export const GALLERY = {
  title: 'Galeria',
  lead: 'O Catálogo inteiro. Cada capa abre o filme.',
  /** Under Séries (#1043). */
  leadShows: 'O Catálogo inteiro. Cada capa abre a série.',
  count: thousands,
  /** The count while a change of filters is on its way (#1040). */
  counting: 'Contando os filmes…',
  films: 'Filmes',
  /** The Séries de TV (#531): the switch, the count and the grid. */
  kinds: 'Filmes ou séries',
  shows: 'Séries',
  moreShows: 'Mais séries',
  showsEmpty: 'Nenhuma série com esses filtros',
  showsEmptyHint: 'Tire um filtro, ou todos para ver as séries do Catálogo.',
  filters: 'Filtros',
  /** Explorar's sheet of what the quick chips do not hold (#1478). */
  moreFilters: 'Mais filtros',
  apply: 'Aplicar filtros',
  clear: 'Tirar os filtros',
  /** A filter off, the same word as in Pedir filme (#1556). */
  any: 'Qualquer',
  genre: 'Gênero',
  mood: 'Clima',
  decade: 'Década',
  decadeOf: LIST_FILTERS.decadeOf,
  country: 'País',
  language: 'Idioma original',
  rating: 'Nota mínima no IMDb',
  /** The quick bar's chip (#1478). */
  quickRating: 'Nota mínima',
  ratingOf: (n: number) => `${n.toLocaleString('pt-BR')} ou mais`,
  votes: 'Votos no IMDb',
  votesOf: (n: number) =>
    n >= 1000
      ? `${thousands(n / 1000)} mil ou mais`
      : `${thousands(n)} ou mais`,
  /** The editorial shelves (#658): a row of links, and their filters. */
  shelves: 'Destaques',
  curatedList: 'Lista curada',
  award: 'Prêmio',
  nominees: (award: string) => `${award} (indicados)`,
  topRated: (n: number) => `Os ${thousands(n)} de maior nota`,
  /** "Classificação até" (#1102): the ClassInd badge, the films with no
   * rating out. */
  ageRating: 'Classificação até',
  ageRatingHint: 'Filme sem classificação fica de fora.',
  ageRatingOf: (rating: string | number) =>
    rating === 'L' ? 'Livre' : `${rating} anos`,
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
  seen: 'Já vi?',
  seenAny: 'Tanto faz',
  /** Gênero's and Década's quick menus, first: the group off (#1556). */
  listAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  watchlist: 'Na minha lista',
  filmList: 'Lista de filmes',
  /** The streaming services (#559): only the films one offers in Brazil
   * by subscription, free or with ads. */
  services: 'Onde assistir',
  /** The sheet's line under the services (#1177): why the button says
   * "até", in the visitor's words, not the sheet's own labels (#1239). */
  servicesHint:
    'Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
  justWatch: 'dados: JustWatch',
  /** The row of logos over the grid (#1177): a tap turns the service's
   * filter on, another takes it out. */
  serviceRow: 'Onde assistir',
  serviceOn: (name: string) => `${name}, filtro ligado`,
  /** With a service on, the offers that count (#1177). */
  offers: 'O que conta no serviço',
  offersHint: 'Sem escolher, contam assinatura e grátis.',
  offerNames: {
    assinatura: 'Assinatura',
    gratis: 'Grátis ou com anúncios',
    aluguel: 'Aluguel',
    compra: 'Compra',
  },
  /** "Este ano" and "Ano passado" (#1177), from the engine's Today. */
  year: 'Lançamento',
  yearAny: 'Qualquer ano',
  /** Under it (#1556): what it says that a decade's chip cannot. */
  yearHint:
    'Este ano e o passado andam com a data. Para uma época, use a Década.',
  years: { este: 'Este ano', passado: 'Ano passado' },
  /** Under a service, in place of the count: how far the pages looked, in
   * the order of the page. */
  looked: (n: number, sort: keyof typeof LOOKED_IN) =>
    `Procurei nos ${thousands(n)} ${LOOKED_IN[sort]} com esses filtros`,
  lookMore: 'Procurar mais',
  emptySoFar: 'Nenhum filme nesses serviços até aqui',
  emptySoFarHint: 'Procure mais adiante, ou tire um serviço.',
  sort: 'Ordem',
  /** The button in the filter row (#1543): the order on, which opens the
   * choice. */
  sortBy: (order: string) => `Ordenar: ${order}`,
  /** Under the Nota prevista order (#1543, #1588): the count is the ranked
   * pool, at most the 500 most voted (`PREDICTED_AMONG`), and the films
   * she already rated stay out of it. */
  predictedPool: (show: boolean) =>
    `${show ? 'As mais votadas' : 'Os mais votados'} com esses filtros`,
  ratingOrder: 'Da maior para a menor nota do IMDb.',
  /** #1702: the order is the safe score, the prediction less its doubt. */
  predictedRated:
    'Ordem pela nota segura: a prevista, descontada a dúvida. Sem os que já têm Nota.',
  /** The default vote floor for sorting by the IMDb rating (#1700). */
  ratingFloor: (votes: number) =>
    `Da maior para a menor nota do IMDb, só filmes com ${votes >= 1000 && votes % 1000 === 0 ? `${votes / 1000} mil` : thousands(votes)} votos ou mais`,
  /** Explorar's search box (#1478). */
  search: 'Buscar no Catálogo',
  searchPlaceholder: 'Buscar um título',
  clearSearch: 'Limpar a busca',
  /** With the search and filters on, nothing left: the search alone. */
  searchWithoutFilters: 'Buscar sem os filtros',
  searchEmpty: (q: string) => `Nada com “${q}” e esses filtros`,
  searchEmptyHint: 'A busca soma com os filtros ligados.',
  /** The people the search finds, over the covers (#1478). */
  people: 'Pessoas',
  /** The rating mode, from the grid (#1478). */
  rate: 'Dar notas',
  sorts: {
    votos: 'Mais votados',
    prevista: 'Nota prevista',
    nota: 'Nota do IMDb',
    ano: 'Mais novos',
    antigos: 'Mais antigos',
    curtos: 'Mais curtos',
    longos: 'Mais longos',
    titulo: 'Título (A–Z)',
  },
  imdb: (rating: string) => `${rating} IMDb`,
  poster: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  more: 'Mais filmes',
  /** While the next page comes (#894). */
  loadingMore: 'Carregando mais filmes…',
  /** The next page did not come. */
  moreFailed: 'Não deu para trazer mais filmes.',
  retry: 'Tentar de novo',
  /** The JÁ VI stamp on a poster (#562), with her Nota. */
  stamp: (mark: number | 'seen') =>
    mark === 'seen' ? 'Já vi' : `Já vi · ${ratingText(mark)}`,
  /** The poster's button that opens the 1–10 strip. */
  seenButton: (title: string, mark: number | 'seen' | null) =>
    mark === null
      ? `Já vi ${title}`
      : `Já vi ${title}: ${mark === 'seen' ? 'sem nota' : `nota ${ratingText(mark)}`}`,
  undo: 'Desfazer',
  actions: 'Mais ações',
  openFilm: 'Abrir a página do filme',
  /** The "…" menu's toggle (#566), and the mark it leaves on the poster. */
  wantToWatch: 'Quero ver',
  onMyList: 'Na minha lista',
  /** A film only an imported list has: removed at its service. */
  onImported: (service: string) => `Na sua lista do ${service}`,
  removeAt: (service: string) => `Para tirar, tire no ${service}.`,
  listRefusals: {
    pedido: 'Não deu para salvar: o pedido chegou incompleto.',
    alvo: 'Este filme não está no Catálogo. Nada foi salvo.',
    importado:
      'Este filme está numa lista importada. Tire-o no serviço de onde ela veio.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  },
  seenRefusals: {
    pedido: 'Não deu para salvar: a nota chegou incompleta.',
    alvo: 'Este filme não está no Catálogo. Nada foi salvo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  },
  /** The menu's Indicação (#567): one row per open Session, or a new one
   * like the film. */
  nominate: 'Indicar para a Sessão',
  nominateTo: (day: string, others: readonly string[]) =>
    others.length === 0
      ? `Sessão de ${day}`
      : `Sessão de ${day} com ${andList(others)}`,
  newSessionLike: 'Nova Sessão com este',
  nominated: {
    entrou: (title: string) => `${title} entrou na Sessão.`,
    'na-lista': (title: string) =>
      `${title} já estava na Sessão. Agora diz que você indicou.`,
  },
  nominateRefused: NOMINATE.refused,
  nominateFailures: {
    pedido: 'Não deu para indicar: o pedido chegou incompleto.',
    sessao: 'Esta Sessão não está mais aberta para você indicar.',
    indisponivel: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para indicar. O erro ficou registrado.',
  },
  empty: 'Nenhum filme com esses filtros',
  emptyHint: 'Tire um filtro, ou todos para ver o Catálogo inteiro.',
  unavailable: 'Não deu para abrir a Galeria agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
} as const
