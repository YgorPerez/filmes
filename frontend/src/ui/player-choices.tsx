import type { usePlayer } from '@filmes/finder/web-player'
import {
  PLAYER_BAR_ACTIONS,
  optionRowLabel,
} from '@filmes/finder/player-options'
import {
  lineNote,
  openingQualities,
  qualityLines,
} from '@filmes/finder/quality-list'
import type { KnownCopies } from '@filmes/finder/quality-proof'
import { qualityButton } from '@filmes/finder/player-pick'
import {
  detailsOf,
  type ListedSources,
  type SourceDetail,
} from '@filmes/finder/source-details'
import type { PanelGroup } from './finder-player-panel'
import { shownOpener, tap } from './player-frame'
import type { About } from './player-details'
import type { OpenPanel, Wait } from './player-loading'

// What the player's panels are called, which one is open and the rows they
// share, before the film and during it (#3466). The components are in
// player-panels.tsx.

export const control = tap + ' size-11 [&_svg]:size-6'

// Volume, between them, is only in the app.
const [, quality, voice, subtitles, episodes, next, options] =
  PLAYER_BAR_ACTIONS
export const nextLabel = next
export const voiceLabel = voice
export const subtitlesLabel = subtitles
export const optionsLabel = options

export const qualityLabel = quality

/** The small player's one button, and the sheet it opens (#3654). */
export const choicesLabel = 'Qualidade, voz e legenda'

export type PanelKind = OpenPanel['kind']

const TITLES: Record<PanelKind, string> = {
  choices: choicesLabel,
  quality: qualityLabel,
  episodes,
  voice,
  subtitles,
  details: 'Detalhes',
  options,
  speed: optionRowLabel('speed'),
}

export const panelTitle = (kind: PanelKind) => TITLES[kind]

export const focusOpener = (kind: PanelKind) => shownOpener(kind)?.focus()

/** The panel that is open. Closing it gives the focus back to its button. */
export function usePanel({ panel, show }: Wait, opening = false) {
  const within = panel?.within
  return {
    /** From a menu to one of the panels it lists, and back. */
    enter: (kind: PanelKind) =>
      show({ kind, opening: panel?.opening, within: panel?.kind }),
    back: within
      ? () => show({ kind: within, opening: panel.opening, last: panel.kind })
      : undefined,
    // Its own button closes it too, as a tap outside does.
    open: (kind: PanelKind) =>
      show(panel?.kind === kind ? undefined : { kind, opening }),
    close: () => {
      show(undefined)
      if (panel) focusOpener(panel.kind)
    },
  }
}

type Playing = Pick<
  ReturnType<typeof usePlayer>,
  | 'pickedQuality'
  | 'pick'
  | 'ceiling'
  | 'viewing'
  | 'voice'
  | 'audioResults'
  | 'copies'
>

/** What a panel's button says besides its name. */
export type Said = {
  now?: string
  /** Another file is on its way (#3914): the loading mark. */
  changing?: boolean
}

/** What she asked for in Qualidade or Fonte while its file opens (#3914), or
 * in Voz; undefined when nothing changes there. */
export function pickNow(
  { pick }: Pick<Playing, 'pick'>,
  button: 'quality' | 'voice',
): Said | undefined {
  if (!pick?.told.changing || (pick.kind === 'voice') !== (button === 'voice'))
    return undefined
  return { now: pick.told.button, changing: true }
}

/** What the quality button says: what she asked for while it changes, the
 * quality playing now, or, before there is one, what she asked for. */
export function qualityNow(
  player: Pick<Playing, 'pickedQuality' | 'pick'>,
  source?: ListedSources,
): Said & { now: string } {
  const playing =
    source && detailsOf(source).find((d) => d.next === source.next)?.resolution
  return {
    now: qualityButton(playing ?? player.pickedQuality),
    ...pickNow(player, 'quality'),
  }
}

/** A panel button's name, with what it says now. */
export const saidLabel = (label: string, { now, changing }: Said) =>
  [now === undefined ? label : `${label}: ${now}`, changing && 'mudando']
    .filter(Boolean)
    .join(', ')

const AUTOMATIC = 'auto'
const REFUSED = ['restricted', 'incompatible', 'missing']

/** The files of the list by what the play knows of them. One being prepared
 * was left aside, not refused. */
function copiesNow(
  details: readonly SourceDetail[],
  { spent, preparing, shown }: KnownCopies,
  results: Playing['audioResults'],
) {
  const waits = ({ fileId = '' }: SourceDetail) => preparing.includes(fileId)
  const refused = (detail: SourceDetail) =>
    spent.includes(detail.fileId ?? '') ||
    (!waits(detail) && REFUSED.includes(results[detail.next] ?? ''))
  const numbers = (are: (detail: SourceDetail) => boolean) =>
    details.filter(are).map(({ next }) => next)
  return { blocked: numbers(refused), preparing: numbers(waits), shown }
}

/** Qualidade (#3652): Automática, then each quality that plays here; before
 * the title has a list, what she can ask for. */
export function qualityGroup(
  { pickedQuality, ceiling, viewing, voice, audioResults, copies }: Playing,
  source: ListedSources | undefined,
  choose: (quality?: number, language?: string) => void,
): PanelGroup {
  const details = source?.sourceDetails ?? []
  const lines = details.length
    ? qualityLines({
        details,
        playing: source?.next,
        picked: pickedQuality,
        ...copiesNow(details, copies, audioResults),
        ceiling,
        // What she asks for: the voice she picked, else the profile's.
        languages: [voice ?? viewing.audio],
        original: source?.originalAudio,
      })
    : openingQualities(ceiling)
  return {
    label: qualityLabel,
    value: String(pickedQuality ?? AUTOMATIC),
    choices: lines.map((line) => ({
      value: String(line.quality ?? AUTOMATIC),
      label: line.label,
      detail: line.size,
      note: lineNote(line),
    })),
    empty: '',
    choose(value) {
      if (value === AUTOMATIC) return choose()
      const line = lines.find((l) => String(l.quality) === value)
      choose(line?.quality, line?.language)
    },
  }
}

/** The current choice's label, for the row of Opções that opens the list. */
export const chosen = (group: PanelGroup) =>
  group.choices.find((choice) => choice.value === group.value)?.label

/** The title's original languages: the page's own, or what came with a source
 * where the page does not know them. */
export function originalOf(
  details: About['details'],
  source: ReturnType<typeof usePlayer>['source'],
) {
  const known = details?.originalLanguages?.flatMap(({ code }) => code ?? [])
  return known?.length ? known : (source?.originalAudio ?? [])
}
