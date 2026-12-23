import { HERO_LIST } from './title-facts.ts'

// The words of a card's sheet (#2968), the same on the site, the phone and
// the TV: what the ⋯ beside a title and a long press on its card open.

export const CARD_MENU = {
  options: (title: string) => 'Opções: ' + title,
  /** A toggle: pressed, it takes her Já vi off. */
  seen: 'Já vi',
  stars: 'Sua nota',
  list: HERO_LIST,
  /** Takes back what she has just said in the sheet. */
  undo: 'Desfazer',
  close: 'Fechar',
  /** A title only an imported list has is taken off at its service. */
  onImported: (service: string) => `Na sua lista do ${service}`,
  removeAt: (service: string) => `Para tirar, tire no ${service}.`,
} as const

/** The mark of her Lista do Finder in a card's `watchlist`; another is the
 * service an import brought the title from. */
export const OWN_LIST = 'filmes'

/** The service of an imported list, or none for her own. */
export const importedFrom = (watchlist?: string | null) =>
  watchlist && watchlist !== OWN_LIST ? watchlist : null
