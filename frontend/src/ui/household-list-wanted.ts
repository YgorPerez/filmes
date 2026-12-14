import type { HouseholdListNotice } from '#/content/household-form'
import { createContext } from 'react'
import type { WantedList } from '#/platform/household-list-wanted'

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

// What a page gives the "Queremos ver" pills (#502,
// `household-list-toggle.tsx`): the Cartaz's lists for its cards, and the
// Link da Sessão's list for its film sheet.

/** The link's fields a Presente's post carries. */
export type ListLink = {
  readonly session: string
  readonly token: string
  readonly person: string
}

/** The lists the Cartaz's cards toggle, and the Cartaz's page to come back
 * to: the app gives it to the Dono's Cartaz; the MCP Apps view has none. */
export const CardWanted = createContext<{
  readonly lists: readonly WantedList[]
  readonly back: string
} | null>(null)

/** The list the Link da Sessão's film sheet toggles, for the Presente of
 * the Session's Casa who looks: the votar page gives it. */
export const SheetWanted = createContext<{
  readonly list: WantedList
  readonly link: ListLink
  readonly back: string
} | null>(null)

/** The Cartaz is a form: its cards' pills post by the forms after it. */
export const InReplyForm = createContext(false)
