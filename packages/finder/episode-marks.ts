import type { savedPages } from './page-cache.ts'
import type { PersonalClient } from './personal.ts'
import { episodeAirDate, type EpisodeCalendar } from './play-labels.ts'
import { imdbText, runtimeText } from './title-card.ts'
import type { Translated } from './use-translation'

const episodeKindLabel = (kind?: 'filler' | 'mixed' | 'canon') =>
  kind && { filler: 'Filler', mixed: 'Misto', canon: 'Canônico' }[kind]

export const episodeLabel = (episode: {
  code: string | null
  episodeKind?: 'canon' | 'mixed' | 'filler'
  title: string
}) =>
  [episode.code, episodeKindLabel(episode.episodeKind), episode.title]
    .filter(Boolean)
    .join(' · ')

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

/** "Nº 26 na série · Estreou em 1 mai · 45min · IMDb 7,9": the line under its
 * name. */
export const episodeFacts = (
  item: EpisodeCalendar &
    EpisodeDetails & {
      /** `absoluteText` of the Episódio. */
      absolute?: string | null
      runtime?: number | null
    },
  watched?: string | false,
) =>
  [
    item.absolute,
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
  seasons: readonly {
    episodes: readonly { episode: string; skipFiller?: boolean }[]
  }[],
  watched: ReadonlySet<string>,
) {
  const counts = new Map<string, number>()
  let count = 0
  for (const season of seasons)
    for (const { episode, skipFiller } of season.episodes) {
      if (watched.has(episode)) continue
      counts.set(episode, count + 1)
      if (!skipFiller) count++
    }
  return counts
}

export const confirmEpisodes = (name: string, count: number) =>
  'Marcar ' + count + ' episódios como vistos por ' + name + '?'

export type Receipt = { token: string; episode: string }
export type Change = {
  /** The Episódio pressed, or the part (`partKey`). */
  episode: string
  /** The Episódios of the part, which it marks. */
  part?: readonly string[]
  undo?: string
  requestId: string
}

export async function saveShowProgress(
  action: Change,
  {
    client,
    show,
    person,
    pages,
    read,
    saved,
  }: {
    pages: Pick<ReturnType<typeof savedPages>, 'forgetTitle'>
    client: PersonalClient
    show: string
    person: string
    read: () => Promise<void>
    saved: () => void
  },
) {
  const result = await saveEpisodes(
    action,
    async (request) => {
      if (request.undo) {
        await client.undoMark(show, person, request.undo)
        return null
      }
      const { episode, part, requestId } = request
      return part
        ? client.markPart(show, person, part, requestId)
        : client.markThrough(show, person, episode, requestId)
    },
    read,
  )
  // The live account and the paired device both bypass the page cache.
  // A mark ends Pausado or Larguei even when the progress read failed.
  if (result.failed !== 'write') {
    await pages.forgetTitle(person, show)
    saved()
  }
  return result
}

/** Once acknowledged, a write must never be retried to repair a failed read. */
export async function saveEpisodes(
  action: Change,
  write: (action: Change) => Promise<string | null>,
  refresh: () => Promise<void>,
) {
  let token
  try {
    token = await write(action)
  } catch (error) {
    return { failed: 'write', action, error } as const
  }
  const receipt = token ? { token, episode: action.episode } : undefined
  try {
    await refresh()
    return { receipt, failed: false } as const
  } catch (error) {
    return { receipt, failed: 'refresh', error } as const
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

/** What stands for a whole part among the Episódios she pressed (#4228). */
export const partKey = (episodes: readonly string[]) => 'parte ' + episodes[0]

type History = Parameters<typeof episodeMark>[1]

/** What the button of a part does: it marks its Episódios, takes that back, and
 * says how that goes. None once she has them all. */
export function partMark(episodes: readonly string[], history: History) {
  const key = partKey(episodes)
  const seen = new Set(history.watched)
  const watched = episodes.every((episode) => seen.has(episode)) ? [key] : []
  return episodeMark(key, { ...history, watched })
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
