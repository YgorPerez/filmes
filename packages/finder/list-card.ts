// The card of a Lista (#2986), the same on the site, the phone and the TV:
// the posters of its first films, then its name and how many it has.

/** How many posters a card has room for. */
export const CARD_POSTERS = 4

/** The films whose posters stand on the card. */
export const firstFilms = <T>(list: { readonly items: readonly T[] }) =>
  list.items.slice(0, CARD_POSTERS)
