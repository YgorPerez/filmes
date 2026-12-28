// The connected services [connected services] by name, on their own: the
// site's variables are checked by these (`FILMES_CONNECTIONS_OFF`) before the
// engine loads.

/** Every service a Pessoa can connect, or will: the name in the database, in
 * the log and in `FILMES_CONNECTIONS_OFF`. */
export const SERVICE_IDS = [
  'trakt',
  'simkl',
  'anilist',
  'myanimelist',
  'kitsu',
] as const

export type ServiceId = (typeof SERVICE_IDS)[number]

/** Each one as a Pessoa reads it, in a Fonte too: "Simkl de Ana". */
export const SERVICE_NAMES: Readonly<Record<ServiceId, string>> = {
  trakt: 'Trakt',
  simkl: 'Simkl',
  anilist: 'AniList',
  myanimelist: 'MyAnimeList',
  kitsu: 'Kitsu',
}

/** The names of a comma list, without the blank ones. */
export const serviceNames = (list: string | undefined): readonly string[] =>
  (list ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '')

/** Whether `name` is a service's. */
export const isServiceId = (name: string): name is ServiceId =>
  SERVICE_IDS.some((id) => id === name)
