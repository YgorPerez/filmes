// Opções in the player (#2098, map #2090): one order and one set of labels for
// the web's `PlayerMenu` and Android's `optionRows` (phone and TV). A host
// leaves out a row it cannot offer (only the phone has Baixar, a download has no Fonte, a browser without
// a device to cast to has no Transmitir, only a TV
// has Conectar celular and Controles conectados), never reorders or renames one. Android reads
// player-options-golden.json, which player-options.test.ts keeps in step.

import timing from './player-timing.json' with { type: 'json' }

/** Android reads the same timeout into BuildConfig for phone and TV. */
export const CONTROLS_IDLE_MS = timing.controlsIdleMs

/** The rows of Opções, in order: what changes the picture first (Fonte opens
 * its own list, so Velocidade is one row below it, never under the sources),
 * then the rarely used ones that act at once, then the way out of the player,
 * and last what is wrong with what is on the screen. */
export const PLAYER_OPTION_ROWS = [
  { key: 'source', label: 'Fonte' },
  { key: 'speed', label: 'Velocidade' },
  { key: 'quality', label: 'Qualidade' },
  { key: 'picture', label: 'Imagem' },
  { key: 'appearance', label: 'Aparência da legenda' },
  { key: 'download', label: 'Baixar' },
  { key: 'float', label: 'Janela flutuante' },
  { key: 'cast', label: 'Transmitir' },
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

/** The bar's buttons at the right, in order, on a touch screen and on a TV,
 * web and Android: Velocidade is only in Opções. Volume is the app's (#3556):
 * the web leaves it out, and with a mouse has its own volume, Velocidade
 * after Legenda, and Tela cheia last. */
export const PLAYER_BAR_ACTIONS = [
  'Próximo episódio',
  'Episódios',
  'Voz',
  'Legenda',
  'Volume',
  'Opções',
] as const

type Episode = {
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
  const nextEpisode = episodes
    .slice(at + 1)
    .find(
      (e) => unique(e) && e.season && e.number && available(e.season, e.number),
    )
  const allEpisodes = episodes.flatMap((e, index) => {
    if (!unique(e) || !e.season || !e.number || !e.code) return []
    const current = index === at
    return [
      {
        ...e,
        season: e.season,
        label: e.code + ' · ' + e.title,
        current,
        unavailable: !current && !available(e.season, e.number),
      },
    ]
  })
  // Older players start any row they receive here.
  const seasonEpisodes = allEpisodes.flatMap(({ unavailable, ...item }) =>
    !unavailable && item.season === season ? [item] : [],
  )
  const immediate = episodes[at + 1]
  if (nextEpisode && immediate !== nextEpisode)
    return {
      nextEpisode: { ...nextEpisode, missing: immediate },
      seasonEpisodes,
      allEpisodes,
    }
  return { nextEpisode, seasonEpisodes, allEpisodes }
}
