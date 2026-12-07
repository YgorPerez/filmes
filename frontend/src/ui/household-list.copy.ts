// The words of the Lista da Casa (#502): its section on the Casa's page and
// the "Queremos ver" of the Cartaz card and the film sheet.
import type { HouseholdListNotice } from '#/content/household-list-form'

const year = (y: number | null) => (y === null ? '' : ` (${y})`)

export const WANTED_COPY = {
  title: 'Queremos ver',
  lead: 'Os filmes que a Casa quer ver. Qualquer um da Casa põe e tira; nas Sessões dela, eles sobem na lista.',
  empty: 'Ninguém pôs filme ainda. Busque abaixo, ou ponha pelo Cartaz.',
  year,
  added: (name: string, on: string) => `${name} pôs em ${on}`,
  remove: 'Tirar',
  removeLabel: (title: string) => `Tirar ${title} da lista`,
  removing: 'Tirando…',
  /** The search's field: the Casa's page has two (#924). */
  search: 'Filme para Queremos ver',
  searchSubmit: 'Buscar',
  add: 'Pôr na lista',
  addForm: 'Pôr um filme em Queremos ver',
  addLabel: (title: string) => `Pôr ${title} na lista`,
  adding: 'Pondo…',
  listed: 'Na lista',
  short: 'Digite pelo menos 2 letras.',
  none: 'Nenhum filme com esse nome no Catálogo.',
  unavailable: 'Não deu para buscar agora. Tente de novo daqui a pouco.',
  failedList:
    'Não deu para abrir a lista: o site está com um problema, e ele ficou registrado no log do servidor.',
  notices: {
    posto: 'Filme posto na lista.',
    tirado: 'Filme tirado da lista.',
    falha: 'Não deu para mudar a lista agora. Tente de novo daqui a pouco.',
    escolha: 'Escolha um filme da busca.',
  } satisfies Record<HouseholdListNotice, string>,
  /** The toggle of a card or the film sheet. */
  toggle: (name: string, one: boolean) =>
    one ? 'Queremos ver' : `Queremos ver · ${name}`,
  toggleLabel: (name: string, on: boolean) =>
    on ? `Tirar da lista de ${name}` : `Pôr na lista de ${name}`,
} as const
