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

/** The paired Casa grants Sessões. Only its own account has a feed.
 * TV search is a shortcut into Explorar. */
export function deviceDestinations({
  television,
  person,
  account,
}: {
  television: boolean
  person: string
  account?: string
}) {
  const entries = DESTINATIONS.filter(
    ({ id }) => id !== 'friends' || (!television && account === person),
  )
  return television
    ? [...entries, { id: 'search', label: 'Buscar', icon: 'search' } as const]
    : entries
}
