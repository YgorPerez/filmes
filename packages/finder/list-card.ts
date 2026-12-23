import { plural } from './personal-words.ts'

// The Listas page's card and the form of a new one (#2986), in the same words
// on the site, the phone and the TV. The form opens behind the page's + and
// from the sheet of a film's card.

/** How many posters a card has room for. */
export const CARD_POSTERS = 4

/** The films whose posters stand on the card. */
export const firstFilms = <T>(list: { readonly items: readonly T[] }) =>
  list.items.slice(0, CARD_POSTERS)

/** The line under a Lista's name: how many films, then what she made of it. */
export function listDetails(list: {
  readonly items: readonly unknown[]
  readonly ranked: boolean
  readonly visibility: 'public' | 'private'
  readonly hidden?: unknown
}) {
  return [
    plural(list.items.length, 'filme', 'filmes'),
    list.ranked && 'numerada',
    list.visibility === 'private' && 'privada',
    list.hidden && 'oculta pela moderação',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The longest title the site takes. */
export const LIST_TITLE_MAX = 100

export const NEW_LIST = {
  /** The page's +, and the sheet it opens. */
  title: 'Nova Lista',
  field: 'Título',
  hint: 'Só você vê. Deixe pública quando estiver pronta.',
  submit: 'Criar Lista',
  missing: 'Dê um título à Lista.',
  failed: 'Não deu para criar a Lista. Tente de novo.',
  /** In the sheet of a card. */
  fromCard: 'Pôr numa nova Lista',
  /** What the form says there. */
  starts: (film: string) => `Começa com ${film}. Só você vê.`,
  made: (title: string) => `Está na sua nova Lista “${title}”.`,
  back: 'Voltar',
} as const

export const NO_LISTS = {
  title: 'Nenhuma Lista ainda',
  hint: 'Junte filmes sobre um tema, em ordem ou não, com um comentário seu em cada um.',
} as const
