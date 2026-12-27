// Opções in the player (#2098, map #2090): one order and one set of labels for
// the web's `PlayerMenu` and Android's `optionRows` (phone and TV). A host
// leaves out a row it cannot offer (only the phone has Baixar, a browser without
// a device to cast to has no Transmitir, nor does a phone, which casts from
// Chrome (#4030), on a site with no receiver, one with no TV
// open has no Ver na TV and only it has the guide of the TVs, only a TV has Conectar celular and Controles conectados), never
// reorders or renames one. Android reads
// player-options-golden.json, which player-options.test.ts keeps in step.

import timing from './player-timing.json' with { type: 'json' }

/** Android reads the same timeout into BuildConfig for phone and TV. */
export const CONTROLS_IDLE_MS = timing.controlsIdleMs

/** The rows of Opções, in order: Velocidade and the picture first, then the
 * rarely used ones that act at once, then the way out of the player, and last
 * what is wrong with what is on the screen. Qualidade and Fonte have a button
 * of their own in the bar (#3652, #3653). */
export const PLAYER_OPTION_ROWS = [
  { key: 'speed', label: 'Velocidade' },
  { key: 'picture', label: 'Imagem' },
  { key: 'download', label: 'Baixar' },
  { key: 'float', label: 'Janela flutuante' },
  { key: 'cast', label: 'Transmitir' },
  { key: 'tv', label: 'Ver na TV' },
  // With no TV open (#4027): `TV_GUIDE.title`.
  { key: 'guide', label: 'Finder na sua TV' },
  { key: 'connect', label: 'Conectar celular' },
  { key: 'remote', label: 'Controles conectados' },
  { key: 'settings', label: 'Você › Reprodução' },
  { key: 'report', label: 'Relatar problema' },
] as const

export type PlayerOptionKey = (typeof PLAYER_OPTION_ROWS)[number]['key']

const LABELS = Object.fromEntries(
  PLAYER_OPTION_ROWS.map(({ key, label }) => [key, label]),
) as Record<PlayerOptionKey, string>

/** The label of a row of Opções. */
export const optionRowLabel = (key: PlayerOptionKey) => LABELS[key]

/** The list of every source of the title, a page of Qualidade. */
export const SOURCES_LABEL = 'Fonte'

/** The bar's buttons at the right, in order, on a touch screen and on a TV,
 * web and Android: Velocidade is only in Opções. Volume here is the TV's
 * (#3556): the web and the phone have mute and a level at the left. On the web
 * Episódios is the first row of Opções (#3780), and with a mouse Velocidade
 * is before Opções, and Tela cheia last. */
export const PLAYER_BAR_ACTIONS = [
  'Volume',
  'Qualidade',
  'Voz',
  'Legenda',
  'Episódios',
  'Próximo episódio',
  'Opções',
] as const

export const episodeKindLabel = (kind?: 'filler' | 'mixed' | 'canon') =>
  kind && { filler: 'Filler', mixed: 'Misto', canon: 'Canônico' }[kind]
type Episode = {
  episodeKind?: 'mixed' | 'canon' | 'filler'
  skipFiller?: boolean
  episode: string
  season: number | null
  number: number | null
  code: string | null
  title: string
}

/** All clients browse the same catalog, with availability scoped to the Casa. */
export function playerEpisodes(
  episodes: readonly Episode[],
  season: number,
  number: number,
  available: (season: number, number: number) => boolean,
) {
  const groups = new Map<string | null, number>()
  for (const e of episodes) groups.set(e.code, (groups.get(e.code) ?? 0) + 1)
  const unique = (e: Episode) => groups.get(e.code) === 1
  const at = episodes.findIndex(
    (e) => e.season === season && e.number === number,
  )
  if (at < 0 || !unique(episodes[at]!)) return {}
  const following = episodes.slice(at + 1).filter((e) => !e.skipFiller)
  const nextEpisode = following.find(
    (e) => unique(e) && e.season && e.number && available(e.season, e.number),
  )
  const allEpisodes = episodes.flatMap((e, index) => {
    if (!unique(e) || !e.season || !e.number || !e.code) return []
    const current = index === at
    return [
      {
        ...e,
        season: e.season,
        label: [e.code, episodeKindLabel(e.episodeKind), e.title]
          .filter(Boolean)
          .join(' · '),
        current,
        unavailable: !current && !available(e.season, e.number),
      },
    ]
  })
  // Older players start any row they receive here.
  const seasonEpisodes = allEpisodes.flatMap(({ unavailable, ...item }) =>
    !unavailable && item.season === season ? [item] : [],
  )
  const immediate = following[0]
  if (nextEpisode && immediate !== nextEpisode)
    return {
      nextEpisode: { ...nextEpisode, missing: immediate },
      seasonEpisodes,
      allEpisodes,
    }
  return { nextEpisode, seasonEpisodes, allEpisodes }
}
