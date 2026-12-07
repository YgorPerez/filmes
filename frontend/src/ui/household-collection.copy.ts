// The words of a Casa's Coleção (#656).
import type {
  CollectionNotice,
  CollectionRefusal,
} from '#/content/household-collection'

export const COLLECTION = {
  title: 'Coleção',
  lead: 'Os filmes que a Casa tem em disco ou em arquivo. O “só o que temos” deixa eles passarem, mesmo fora dos streamings.',
  empty: 'A Casa ainda não tem nenhum filme na Coleção.',
  /** The folded section's line (#938). */
  count: (films: number) =>
    films === 0 ? 'nenhum filme' : films === 1 ? '1 filme' : `${films} filmes`,
  /** The Coleção could not be read: the page says so, without the forms. */
  unavailable: 'A Coleção não abriu agora. Tente de novo daqui a pouco.',
  formats: { disc: 'disco', file: 'arquivo' },
  format: 'Como a Casa tem',
  formatChoices: { disco: 'Em disco (DVD, Blu-ray)', arquivo: 'Em arquivo' },
  /** The search's field: the Casa's page has two (#924). */
  film: 'Filme para a Coleção',
  add: 'Pôr na Coleção',
  adding: 'Pondo…',
  addLabel: 'Pôr um filme na Coleção',
  remove: 'Tirar',
  removing: 'Tirando…',
  removeLabel: (title: string) => `Tirar ${title} da Coleção`,
  titled: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  notices: {
    posto: 'Filme na Coleção.',
    tirado: 'Filme fora da Coleção.',
  } satisfies Record<CollectionNotice, string>,
  refusals: {
    filme: 'Escolha um filme da busca.',
    catalogo: 'Esse filme não está no Catálogo.',
    formato: 'Diga se a Casa tem o filme em disco ou em arquivo.',
    indisponivel: 'Não deu para gravar agora. Tente de novo daqui a pouco.',
    falha:
      'O site está com um problema, e ele ficou registrado no log do servidor. Tentar de novo não resolve.',
  } satisfies Record<CollectionRefusal, string>,
} as const
