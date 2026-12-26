/** Ordered once for the site, phone and TV. A host only supplies the
 * actions the active Pessoa can use with the current grant. */
export const DESTINATIONS = [
  { id: 'today', label: 'Início', icon: 'today' },
  { id: 'explore', label: 'Explorar', icon: 'explore' },
  { id: 'sessions', label: 'Sessões', icon: 'film' },
  { id: 'friends', label: 'Amigos', icon: 'friends' },
  { id: 'you', label: 'Você', icon: 'you' },
] as const

export type Destination = (typeof DESTINATIONS)[number]['id']

/** The phone has Amigos in every profile (#3680), and the TV in none.
 * TV search is a shortcut into Explorar, before Você, which ends the menu
 * (#3424). */
export function deviceDestinations(television: boolean) {
  const entries = DESTINATIONS.filter(
    ({ id }) => id !== 'friends' || !television,
  )
  const search = { id: 'search', label: 'Buscar', icon: 'search' } as const
  return television
    ? [...entries.slice(0, -1), search, ...entries.slice(-1)]
    : entries
}
