import type { usePlayer } from '@filmes/finder/web-player'
import {
  PLAYER_BAR_ACTIONS,
  optionRowLabel,
} from '@filmes/finder/player-options'
import { openingQualities, qualityLines } from '@filmes/finder/quality-list'
import {
  detailsOf,
  resolutionLabel,
  type ListedSources,
} from '@filmes/finder/source-details'
import type { PanelGroup } from './finder-player-panel'
import { shownOpener, tap } from './player-frame'
import type { OpenPanel, Wait } from './player-loading'

// What the player's panels are called, which one is open and the rows they
// share, before the film and during it (#3466). The components are in
// player-panels.tsx.

export const control = tap + ' size-11 [&_svg]:size-6'

// Volume, between them, is only in the app.
const [next, episodes, voice, subtitles, , options] = PLAYER_BAR_ACTIONS
export const nextLabel = next
export const voiceLabel = voice
export const subtitlesLabel = subtitles
export const optionsLabel = options

export const qualityLabel = optionRowLabel('quality')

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
  const within = panel?.within && panel.kind
  return {
    /** From the small player's sheet, to one of its panels and back. */
    enter: (kind: PanelKind) =>
      show({ kind, opening: panel?.opening, within: true }),
    back: within
      ? () => show({ kind: 'choices', opening: panel.opening, last: within })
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
  'pickedQuality' | 'ceiling' | 'viewing' | 'audioResults'
>
type Listed = ListedSources & { failed?: readonly string[] }

/** What the quality button says: the quality playing now, or, before there is
 * one, what she asked for. */
export function qualityNow(
  { pickedQuality }: Pick<Playing, 'pickedQuality'>,
  source?: Listed,
) {
  const playing =
    source && detailsOf(source).find((d) => d.next === source.next)?.resolution
  const height = playing ?? pickedQuality
  return height === undefined ? 'Auto' : resolutionLabel(height)
}

const AUTOMATIC = 'auto'
const REFUSED = ['restricted', 'incompatible', 'missing']

/** Qualidade (#3652): Automática, then each quality that plays here; before
 * the title has a list, what she can ask for. */
export function qualityGroup(
  { pickedQuality, ceiling, viewing, audioResults }: Playing,
  source: Listed | undefined,
  choose: (quality?: number, foreign?: boolean) => void,
): PanelGroup {
  const details = source?.sourceDetails ?? []
  const failed = new Set(source?.failed)
  const lines = details.length
    ? qualityLines({
        details,
        playing: source?.next,
        picked: pickedQuality,
        blocked: details
          .filter(
            ({ next, fileId = '' }) =>
              failed.has(fileId) || REFUSED.includes(audioResults[next] ?? ''),
          )
          .map((d) => d.next),
        ceiling,
        languages: [viewing.audio],
        original: source?.originalAudio,
      })
    : openingQualities(ceiling)
  return {
    label: qualityLabel,
    value: String(pickedQuality ?? AUTOMATIC),
    choices: lines.map(({ quality, label, size, note }) => ({
      value: String(quality ?? AUTOMATIC),
      label,
      detail: size,
      note,
    })),
    empty: '',
    choose(value) {
      if (value === AUTOMATIC) return choose()
      const line = lines.find((l) => String(l.quality) === value)
      // The one note of a quality is the language it has instead of hers.
      choose(line?.quality, line?.note !== undefined)
    },
  }
}

/** The current choice's label, for the row of Opções that opens the list. */
export const chosen = (group: PanelGroup) =>
  group.choices.find((choice) => choice.value === group.value)?.label
