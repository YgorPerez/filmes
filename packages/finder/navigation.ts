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
/** A destination of the app: the TV's menu has Para ver too (#3684). */
export type DeviceDestination = Destination | 'toWatch'

/** The phone has Amigos in every profile (#3680), and the TV in none.
 * The TV's menu has two more: Para ver after Explorar (#3684), which the phone
 * and the site open from Você, and the search, a shortcut into Explorar,
 * before Você, which ends the menu (#3424). */
export function deviceDestinations(television: boolean) {
  const entries = DESTINATIONS.filter(
    ({ id }) => id !== 'friends' || !television,
  )
  const search = { id: 'search', label: 'Buscar', icon: 'search' } as const
  if (!television) return entries
  const toWatch = { id: 'toWatch', label: 'Para ver', icon: 'bookmark' } as const
  return [
    ...entries
      .slice(0, -1)
      .flatMap((entry) => (entry.id === 'explore' ? [entry, toWatch] : [entry])),
    search,
    ...entries.slice(-1),
  ]
}
