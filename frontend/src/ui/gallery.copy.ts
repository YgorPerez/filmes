// The Galeria's words (#556).

const thousands = (n: number) => n.toLocaleString('pt-BR')

const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

const LOOKED_IN = {
  votos: 'mais votados',
  nota: 'de nota mais alta',
  ano: 'mais novos',
  titulo: 'primeiros de A a Z',
} as const

export const GALLERY = {
  title: 'Galeria',
  lead: 'O Catálogo inteiro. Toque numa capa para abrir o filme.',
  count: (n: number) => (n === 1 ? '1 filme' : `${thousands(n)} filmes`),
  films: 'Filmes',
  /** The Séries de TV (#531): the switch, the count and the grid. */
  kinds: 'Filmes ou séries',
  shows: 'Séries',
  showCount: (n: number) => (n === 1 ? '1 série' : `${thousands(n)} séries`),
  moreShows: 'Mais séries',
  showsEmpty: 'Nenhuma série com esses filtros',
  showsEmptyHint: 'Tire um filtro, ou todos para ver as séries do Catálogo.',
  filters: 'Filtros',
  /** The phone's button that opens the filters, with how many are on. */
  filtersOn: (n: number) => (n === 0 ? 'Filtros' : `Filtros · ${n}`),
  close: 'Fechar',
  apply: 'Aplicar filtros',
  clear: 'Tirar os filtros',
  any: 'Todos',
  genre: 'Gênero',
  mood: 'Clima',
  decade: 'Década',
  decadeOf: (year: number) =>
    year >= 2000 ? `Anos ${year}` : `Anos ${String(year).slice(2)}`,
  country: 'País',
  language: 'Idioma original',
  rating: 'Nota mínima no IMDb',
  ratingOf: (n: number) => `${n.toLocaleString('pt-BR')} ou mais`,
  votes: 'Votos no IMDb',
  votesOf: (n: number) =>
    n >= 1000
      ? `${thousands(n / 1000)} mil ou mais`
      : `${thousands(n)} ou mais`,
  /** The editorial shelves (#658): a row of links, and their filters. */
  shelves: 'Prateleiras',
  curatedList: 'Lista curada',
  award: 'Prêmio',
  nominees: (award: string) => `${award} (indicados)`,
  topRated: (n: number) => `Os ${thousands(n)} de maior nota`,
  seen: 'Já vi?',
  seenAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  watchlist: 'Na minha lista',
  /** The streaming services (#559): only the films one offers in Brazil
   * by subscription, free or with ads. */
  services: 'Onde assistir',
  servicesHint:
    'Assinatura, grátis ou com anúncios. Aluguel e compra não contam.',
  justWatch: 'Dados de onde assistir: JustWatch.',
  /** Under a service, in place of the count: how far the pages looked, in
   * the order of the page. */
  looked: (n: number, sort: 'votos' | 'nota' | 'ano' | 'titulo') =>
    `Procurei nos ${thousands(n)} ${LOOKED_IN[sort]} com esses filtros`,
  lookMore: 'Procurar mais',
  emptySoFar: 'Nenhum filme nesses serviços até aqui',
  emptySoFarHint: 'Procure mais adiante, ou tire um serviço.',
  sort: 'Ordem',
  sorts: {
    votos: 'Mais votados',
    nota: 'Nota do IMDb',
    ano: 'Mais novos',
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
    mark === 'seen' ? 'Já vi' : `Já vi · ${mark}`,
  /** The poster's button that opens the 1–10 strip. */
  seenButton: (title: string, mark: number | 'seen' | null) =>
    mark === null
      ? `Já vi ${title}`
      : `Já vi ${title}: ${mark === 'seen' ? 'sem nota' : `nota ${mark}`}`,
  seenShort: 'Já vi',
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
    pedido: 'Não deu para gravar: o pedido chegou incompleto.',
    alvo: 'Este filme não está no Catálogo. Nada foi gravado.',
    importado:
      'Este filme está numa lista importada: tire-o no serviço de onde ela veio.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para gravar: algo deu errado do nosso lado.',
  },
  seenRefusals: {
    pedido: 'Não deu para gravar: a nota chegou incompleta.',
    alvo: 'Este filme não está no Catálogo. Nada foi gravado.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para gravar: algo deu errado do nosso lado.',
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
      `${title} já estava na lista da Sessão; agora diz que você indicou.`,
  },
  nominateRefused: (reason: string) => `Não entrou: ${reason}.`,
  nominateFailures: {
    pedido: 'Não deu para indicar: o pedido chegou incompleto.',
    sessao: 'Esta Sessão não está mais aberta para você indicar.',
    indisponivel: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para indicar: algo deu errado do nosso lado.',
  },
  empty: 'Nenhum filme com esses filtros',
  emptyHint: 'Tire um filtro, ou todos para ver o Catálogo inteiro.',
  unavailable: 'A Galeria não abriu agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
} as const
