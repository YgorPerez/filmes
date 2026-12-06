// The Galeria's words (#556).

const thousands = (n: number) => n.toLocaleString('pt-BR')

export const GALLERY = {
  title: 'Galeria',
  lead: 'O Catálogo inteiro, filme a filme. Toque numa capa para abrir o filme.',
  count: (n: number) => (n === 1 ? '1 filme' : `${thousands(n)} filmes`),
  films: 'Filmes',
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
  seen: 'Já vi?',
  seenAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  watchlist: 'Na minha lista',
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
  seenRefusals: {
    pedido: 'Não deu para gravar: a nota chegou incompleta.',
    alvo: 'Este filme não está no Catálogo. Nada foi gravado.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para gravar: algo deu errado do nosso lado.',
  },
  empty: 'Nenhum filme com esses filtros.',
  unavailable: 'A Galeria não abriu agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
} as const
