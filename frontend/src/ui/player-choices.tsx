import type { usePlayer } from '@filmes/finder/web-player'
import {
  PLAYER_BAR_ACTIONS,
  optionRowLabel,
} from '@filmes/finder/player-options'
import { PLAYBACK_QUALITIES } from '@filmes/finder/settings'
import { Icon } from './ds/icons'
import type { PanelGroup } from './finder-player-panel'
import type { MenuRow } from './finder-player-menu'
import { tap } from './player-frame'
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

export type PanelKind = OpenPanel['kind']

const TITLES: Record<PanelKind, string> = {
  episodes,
  voice,
  subtitles,
  details: 'Detalhes',
  options,
  speed: optionRowLabel('speed'),
}

export const panelTitle = (kind: PanelKind) => TITLES[kind]

/** The focus goes to the button of `kind` on the screen: the one pressed may
 * have left with the loading screen. */
export function focusOpener(kind: PanelKind) {
  const buttons = document.querySelectorAll<HTMLElement>(
    `[data-opens="${kind}"]`,
  )
  Array.from(buttons)
    .find((button) => !button.closest('[hidden]'))
    ?.focus()
}

/** The panel that is open. Closing it gives the focus back to its button. */
export function usePanel({ panel, show }: Wait, opening = false) {
  return {
    // Its own button closes it too, as a tap outside does.
    open: (kind: PanelKind) =>
      show(panel?.kind === kind ? undefined : { kind, opening }),
    close: () => {
      show(undefined)
      if (panel) focusOpener(panel.kind)
    },
  }
}

export const qualityGroup = (
  { maxResolution }: Pick<ReturnType<typeof usePlayer>, 'maxResolution'>,
  choose: (quality: number) => void,
): PanelGroup => ({
  label: optionRowLabel('quality'),
  value: String(maxResolution),
  choices: PLAYBACK_QUALITIES,
  empty: '',
  choose: (value) => choose(Number(value)),
})

/** The current choice's label, for the row of Opções that opens the list. */
export const chosen = (group: PanelGroup) =>
  group.choices.find((choice) => choice.value === group.value)?.label

export const qualityRow = (quality: PanelGroup): MenuRow => ({
  label: quality.label,
  value: chosen(quality),
  icon: <Icon name="film" size={20} />,
  list: quality,
})
