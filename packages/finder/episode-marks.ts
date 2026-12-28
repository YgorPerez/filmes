import { imdbText } from './title-card.ts'
import type { Translated } from './use-translation'

export type EpisodeDetails = {
  synopsis?: string
  synopsisLanguage?: 'pt' | 'en'
  imdbRating?: number | null
  directors?: readonly string[]
  writers?: readonly string[]
  guests?: readonly string[]
}

/** The same episode copy on the web, phone and TV. */
export function episodeDetails(item: EpisodeDetails) {
  const credits: string[] = []
  const add = (label: string, names?: readonly string[]) => {
    if (names?.length) credits.push(label + ' · ' + names.join(', '))
  }
  add('Direção', item.directors)
  add('Roteiro', item.writers)
  add('Participações', item.guests)
  return {
    credits,
    rating: item.imdbRating == null ? undefined : imdbText(item.imdbRating),
  }
}

/** The synopsis as she reads it now, the same in the card and in the sheet
 * (#4419): the official one in Portuguese, the translation of the one in
 * English, or that one. `label` says which, before the text. */
export function episodeSynopsis(
  { synopsis, synopsisLanguage }: EpisodeDetails,
  translation?: Translated<string>,
) {
  const foreign = !!synopsis && synopsisLanguage === 'en'
  const made =
    foreign && translation?.of === synopsis && !translation.original
      ? translation.made
      : undefined
  const english = foreign && made === undefined
  return {
    text: made ?? synopsis,
    label: english
      ? 'Em inglês'
      : made === undefined
        ? undefined
        : 'Tradução automática',
    english,
  }
}

/** A batch counts only new history, including holes before the next episode. */
export function episodeCounts(
  seasons: readonly { episodes: readonly { episode: string }[] }[],
  watched: ReadonlySet<string>,
) {
  const counts = new Map<string, number>()
  let count = 0
  for (const season of seasons)
    for (const { episode } of season.episodes)
      if (!watched.has(episode)) counts.set(episode, ++count)
  return counts
}

export const confirmEpisodes = (name: string, count: number) =>
  'Marcar ' + count + ' episódios como vistos por ' + name + '?'

export type Receipt = { token: string; episode: string }
export type Change = { episode: string; undo?: string; requestId: string }

/** Once acknowledged, a write must never be retried to repair a failed read. */
export async function saveEpisodes(
  action: Change,
  write: (action: Change) => Promise<string | null>,
  refresh: () => Promise<void>,
) {
  let token
  try {
    token = await write(action)
  } catch {
    return { failed: 'write', action } as const
  }
  const receipt = token ? { token, episode: action.episode } : undefined
  try {
    await refresh()
    return { receipt, failed: false } as const
  } catch {
    return { receipt, failed: 'refresh' } as const
  }
}

/** The words of an episode's ⋯ and of its sheet (#2977), the same on the
 * site, the phone and the TV. */
export const EPISODE_MENU = {
  more: (code: string | null) => 'Mais sobre ' + (code ?? 'este episódio'),
  toPhone: 'Baixar no celular',
  toTv: 'Baixar nesta TV',
  close: 'Fechar',
} as const

/** What the ⋯'s place holds: the menu, or, where one thing alone applies, that
 * thing (D37): Vi até aqui itself, or the synopsis opened in the card. */
export function episodeOffer({
  more,
  mark,
  cut,
}: {
  /** Her own file and the downloads: an episode that plays has both. */
  more: boolean
  mark: boolean
  /** The card shows only the start of the synopsis. */
  cut: boolean
}) {
  if (more || (mark && cut)) return 'menu'
  if (mark) return 'mark'
  return cut ? 'synopsis' : undefined
}

/** What the last change to her history waits for. */
export type MarkStep = 'saving' | 'retry' | 'refresh'
export type EpisodeMark = MarkStep | 'mark' | 'undo'

export const MARK_WORDS: Record<EpisodeMark, string> = {
  mark: 'Vi até aqui',
  undo: 'Desfazer Vi até aqui',
  saving: 'Salvando…',
  retry: 'Não foi possível salvar. Tentar de novo',
  refresh: 'Salvo. Atualizar a página',
}

/** The same beside the episode's name, where there is less room. */
export const MARK_SHORT: Record<EpisodeMark, string> = {
  ...MARK_WORDS,
  undo: 'Desfazer',
  retry: 'Tentar de novo',
  refresh: 'Atualizar',
}

/** What one button of an episode does with her history: it marks up to here,
 * takes that back, and says in its own place how that goes. While a change
 * waits, only the episode she pressed has it. */
export function episodeMark(
  episode: string,
  {
    watched,
    undo,
    pressed,
    step,
  }: {
    watched: readonly string[]
    /** Up to where the last mark went, while it can be taken back. */
    undo?: string
    /** The episode of the last change. */
    pressed?: string
    step?: MarkStep
  },
): EpisodeMark | undefined {
  if (step) return episode === pressed ? step : undefined
  if (episode === undo) return 'undo'
  return watched.includes(episode) ? undefined : 'mark'
}
