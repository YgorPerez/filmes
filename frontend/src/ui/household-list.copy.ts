// The words of the Lista da Casa (#502): its section on the Casa's page and
// the "Queremos ver" of the Cartaz card and the film sheet.
import type { HouseholdListNotice } from '#/content/household-list-form'

/** "A", "A e B", "A, B e C". */
const joined = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`

const year = (y: number | null) => (y === null ? '' : ` (${y})`)

export const WANTED_COPY = {
  title: 'Queremos ver',
  lead: 'Os filmes que a Casa quer ver. Qualquer um da Casa põe e tira. Nas Sessões da Casa, eles sobem na lista.',
  empty: 'Ninguém pôs filme ainda. Busque abaixo, ou ponha pelo Cartaz.',
  year,
  added: (name: string, on: string) => `${name} pôs em ${on}`,
  remove: 'Tirar',
  removeLabel: (title: string) => `Tirar ${title} da lista`,
  removing: 'Salvando…',
  /** The search's field: the Casa's page has two (#924). */
  film: 'Filme para Queremos ver',
  addForm: 'Pôr um filme em Queremos ver',
  add: 'Pôr na lista',
  adding: 'Salvando…',
  failedList: 'Não deu para abrir a lista agora. Tente de novo daqui a pouco.',
  notices: {
    posto: 'Filme posto na lista.',
    tirado: 'Filme tirado da lista.',
    filme: 'Escolha um filme da busca.',
    falha: 'Não deu para mudar a lista agora. Tente de novo daqui a pouco.',
  } satisfies Record<HouseholdListNotice, string>,
  /** Beside a film of the search members saw (#1104): everyone, or the
   * names, null for the Dono looking. */
  seen: (who: 'all' | readonly (string | null)[], on: string) => {
    if (who === 'all') return `vocês viram em ${on}`
    const names = who.map((name) => name ?? 'você')
    const you = who.includes(null)
    const ordered = you ? ['você', ...names.filter((n) => n !== 'você')] : names
    return `${joined(ordered)} ${ordered.length === 1 ? 'viu' : 'viram'} em ${on}`
  },
  /** The toggle of a card or the film sheet. */
  toggle: (name: string, one: boolean) =>
    one ? 'Queremos ver' : `Queremos ver · ${name}`,
  toggleLabel: (name: string, on: boolean) =>
    on ? `Tirar da lista de ${name}` : `Pôr na lista de ${name}`,
} as const
