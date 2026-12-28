import { episodeAirDate, type EpisodeCalendar } from './play-labels.ts'
import { imdbText, runtimeText } from './title-card.ts'
import type { Translated } from './use-translation'

export type EpisodeDetails = {
  synopsis?: string
  synopsisLanguage?: 'pt' | 'en'
  imdbRating?: number | null
  directors?: readonly string[]
  writers?: readonly string[]
  guests?: readonly string[]
}

/** Who made it, as the web, the phone and the TV say it in the details. */
export function episodeCredits(item: EpisodeDetails) {
  const credits: string[] = []
  const add = (label: string, names?: readonly string[]) => {
    if (names?.length) credits.push(label + ' · ' + names.join(', '))
  }
  add('Direção', item.directors)
  add('Roteiro', item.writers)
  add('Participações', item.guests)
  return credits
}

/** "Estreou em 1 mai · 45min · IMDb 7,9": the line under its name. */
export const episodeFacts = (
  item: EpisodeCalendar & EpisodeDetails & { runtime?: number | null },
  watched?: string | false,
) =>
  [
    episodeAirDate(item),
    item.runtime && runtimeText(item.runtime),
    item.imdbRating != null && imdbText(item.imdbRating),
    watched,
  ]
    .filter(Boolean)
    .join(' · ')

/** Its synopsis came in English, for want of the Brazilian one. */
export const inEnglish = ({ synopsis, synopsisLanguage }: EpisodeDetails) =>
  !!synopsis && synopsisLanguage === 'en'

/** The synopsis as she reads it now, the same in the card and in the sheet
 * (#4419): the official one in Portuguese, the translation of the one in
 * English, or that one. `label` says which, before the text. */
export function episodeSynopsis(
  item: EpisodeDetails,
  translation?: Translated<string>,
) {
  const { synopsis } = item
  const foreign = inEnglish(item)
  const made =
    foreign &&
    translation &&
    translation.of === synopsis &&
    !translation.original
      ? translation.made
      : undefined
  const english = foreign && made === undefined
  const text = made ?? synopsis
  const label = english
    ? 'Em inglês'
    : made === undefined
      ? undefined
      : 'Tradução automática'
  return {
    text,
    label,
    english,
    /** The two as one, for a client that measures the words. */
    whole: text && [label, text].filter(Boolean).join(' · '),
  }
}

/** A button under the card, in the order the clients draw them. */
export type DetailsButton = {
  /** The same as its words change, so the focus stays on it. */
  id: 'details' | 'translation' | 'elsewhere'
  words: string
  /** Said with the Episódio's name. */
  label: string
  expanded?: boolean
  busy?: boolean
  press: () => void
}

/** Detalhes, where they say more than the card, and beside it what turns the
 * synopsis to the other language. What makes the translation, here or in
 * another app, waits for the details to open (#4419). */
export function detailsButtons(
  name: string,
  {
    more,
    expanded,
    turn,
    action,
    elsewhere,
  }: {
    more: boolean
    expanded: boolean
    turn: () => void
    action?: { words: string; makes: boolean; busy: boolean; press: () => void }
    /** Another app of the phone translates it. */
    elsewhere?: { words: string; press: () => void }
  },
) {
  const buttons: DetailsButton[] = []
  if (more || action?.makes || elsewhere)
    buttons.push({
      id: 'details',
      words: expanded ? 'Recolher detalhes' : 'Detalhes',
      label: 'Detalhes de ' + name,
      expanded,
      press: turn,
    })
  if (action && (expanded || !action.makes)) {
    const { words, busy, press } = action
    buttons.push({
      id: 'translation',
      words,
      label: words + ': ' + name,
      busy,
      press,
    })
  }
  if (expanded && elsewhere)
    buttons.push({
      ...elsewhere,
      id: 'elsewhere',
      label: elsewhere.words + ': ' + name,
    })
  return buttons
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
