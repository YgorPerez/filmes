import { useEffect, useRef, type ReactNode } from 'react'
import {
  CaptionsOnIcon,
  GearIcon,
  SpeechIcon,
  SpeedIcon,
} from '@videojs/react/icons'
import type { FilmPlayerProps, usePlayer } from '@filmes/finder/web-player'
import {
  PLAYER_BAR_ACTIONS,
  optionRowLabel,
} from '@filmes/finder/player-options'
import {
  LANGUAGES,
  PLAYBACK_QUALITIES,
  PREFERRED_AUDIO,
} from '@filmes/finder/settings'
import { starsLabel } from '@filmes/finder/stars'
import { Icon, InlineIcon } from './ds/icons'
import {
  FilmFacts,
  outlined,
  PlayerPanel,
  PlayingFacts,
  type PanelGroup,
  type PlayingFact,
} from './finder-player-panel'
import { PlayerMenu, type MenuRow } from './finder-player-menu'
import { tap } from './player-frame'
import { episodeLine, type OpenPanel, type Wait } from './player-loading'

// The player's panel buttons, and the panels it has before its film (#3466):
// the loading screen draws these same buttons where the player has them, so
// nothing moves as the first frame comes. In the small chunk of
// player-loading-screen.tsx.

export const control = tap + ' size-11 [&_svg]:size-6'

export const [
  nextLabel,
  episodesLabel,
  voiceLabel,
  subtitlesLabel,
  optionsLabel,
] = PLAYER_BAR_ACTIONS

export type PanelKind = OpenPanel['kind']

const BUTTONS: Record<PanelKind, { label: string; icon: ReactNode }> = {
  episodes: { label: episodesLabel, icon: <Icon name="list" /> },
  voice: { label: voiceLabel, icon: <SpeechIcon /> },
  subtitles: { label: subtitlesLabel, icon: <CaptionsOnIcon /> },
  details: { label: 'Detalhes', icon: <InlineIcon name="info" /> },
  options: { label: optionsLabel, icon: <GearIcon /> },
  speed: { label: optionRowLabel('speed'), icon: <SpeedIcon /> },
}

export const panelTitle = (kind: PanelKind) => BUTTONS[kind].label

/** A button that opens a panel. */
export function PanelButton({
  kind,
  open,
}: {
  kind: PanelKind
  open: (kind: PanelKind) => void
}) {
  const { label, icon } = BUTTONS[kind]
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={label}
      // The top of the frame has no room for the hint over it.
      data-hint={kind === 'details' ? undefined : label}
      data-opens={kind}
      onClick={() => open(kind)}
      className={control}
    >
      {icon}
    </button>
  )
}

/** The focus goes to the button of `kind` on the screen: the one pressed may
 * have left with the loading screen. */
function focusOpener(kind: PanelKind) {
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

export type About = Pick<FilmPlayerProps, 'details' | 'episode'> & {
  /** Leaves the player for the title's page. */
  onDetails?: () => void
}

/** Detalhes (#2055): the way to the title's page (#3466), what is playing,
 * where the panel opens (#2097), then the film. */
export function DetailsBody({
  details,
  episode,
  onDetails,
  playing,
}: About & { playing?: PlayingFact[] }) {
  return (
    <div className="flex flex-col gap-6">
      {onDetails && (
        <button
          type="button"
          className={outlined + ' self-start'}
          onClick={onDetails}
        >
          Ver mais detalhes
        </button>
      )}
      {playing && <PlayingFacts facts={playing} />}
      {details && (
        <FilmFacts
          title={details.title}
          episode={episodeLine({ details, episode })}
          facts={[details.year, details.duration, ...(details.genres ?? [])]}
          ageRating={details.ageRating}
          ratings={ratingsOf(details)}
          synopsis={details.synopsis}
          directors={details.directors}
          cast={details.cast}
        />
      )}
    </div>
  )
}

function ratingsOf({ score, imdbRating }: NonNullable<About['details']>) {
  const imdb = imdbRating?.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return [
    // As the pause screen and the page say it: "Sua nota: 5 de 5 estrelas".
    score && {
      text:
        (score.predicted ? 'Nota prevista: ' : 'Sua nota: ') +
        starsLabel(Number(score.text.replace(',', '.'))),
      predicted: score.predicted,
    },
    imdb && { text: 'IMDb ' + imdb },
  ].filter(
    (rating): rating is { text: string; predicted?: boolean } =>
      Boolean(rating) && typeof rating === 'object',
  )
}

type Opening = About & {
  player: ReturnType<typeof usePlayer>
  wait: Wait
}

/** The buttons of the player that already answer while the title opens, each
 * where the player has it: an empty square holds the place of the others. */
export function OpeningBar({
  player,
  wait,
  details,
}: Pick<Opening, 'player' | 'wait' | 'details'>) {
  const { open } = usePanel(wait, true)
  const focused = useRef<PanelKind>(undefined)
  useEffect(
    () => () => {
      // The bar leaves with the focus in it: the player's has the same button.
      if (focused.current && document.activeElement === document.body)
        focusOpener(focused.current)
    },
    [],
  )
  // Her own file or link was not searched for: there is nothing to pick.
  const chooses = !player.source?.supplied
  return (
    <div
      data-controls-content
      onFocus={({ target }) => {
        focused.current = target.dataset.opens as PanelKind | undefined
      }}
      onBlur={() => {
        focused.current = undefined
      }}
      className="pointer-events-none absolute inset-0 z-40 flex flex-col text-fg"
    >
      <div className="flex gap-1 px-3 pt-3 @lg:px-5 [&>button]:pointer-events-auto">
        <span className="size-11" />
        {details && <PanelButton kind="details" open={open} />}
      </div>
      {chooses && (
        <div
          data-controls-bottom
          className="mt-auto flex justify-end gap-1 px-3 @lg:px-5 @lg:pb-3 [&>button]:pointer-events-auto"
        >
          <PanelButton kind="voice" open={open} />
          <PanelButton kind="subtitles" open={open} />
          <span className="hidden pointer-fine:@lg:contents">
            <span className="size-11" />
          </span>
          <PanelButton kind="options" open={open} />
          <span className="size-11" />
        </div>
      )}
    </div>
  )
}

const choicesOf = (options: typeof LANGUAGES) =>
  options.map(([value, label]) => ({ value, label }))

const OFF = 'off'

/** Voz and Legenda before there is a file: the languages of Reprodução. */
function languageGroup(
  kind: 'voice' | 'subtitles',
  { viewing }: Opening['player'],
): PanelGroup {
  if (kind === 'voice')
    return {
      label: voiceLabel,
      value: viewing.audio,
      choices: choicesOf(PREFERRED_AUDIO),
      empty: '',
      choose: viewing.pickAudio,
    }
  const depends =
    !viewing.picked && viewing.profile.subtitlesOnlyWhenAudioDiffers
  return {
    label: subtitlesLabel,
    value: viewing.subtitles ?? OFF,
    choices: [
      { value: OFF, label: 'Desligada' },
      ...choicesOf(LANGUAGES).map((choice) =>
        depends && choice.value === viewing.subtitles
          ? { ...choice, note: 'Só quando a voz estiver em outro idioma' }
          : choice,
      ),
    ],
    empty: '',
    choose: (value) => viewing.pickSubtitles(value === OFF ? null : value),
  }
}

/** The panel over the loading screen. */
export function OpeningPanel({ player, wait, ...about }: Opening) {
  const { close } = usePanel(wait)
  const { panel, show } = wait
  if (!panel?.opening) return null
  const { kind } = panel
  /** A search that starts again may draw this panel anew: the focus stays on
   * what she picked. */
  const kept = (group: PanelGroup): PanelGroup => ({
    ...group,
    choose(value) {
      show({ ...panel, picked: true })
      group.choose(value)
    },
  })
  if (kind === 'options')
    return (
      <PlayerMenu
        title={optionsLabel}
        rows={[
          qualityRow(
            kept(qualityGroup(player, (q) => player.viewing.pickQuality(q))),
          ),
        ]}
        view={panel.view}
        onView={(view) => show({ ...panel, view })}
        onClose={close}
      />
    )
  const picks = kind === 'voice' || kind === 'subtitles'
  return (
    <PlayerPanel
      key={kind}
      title={panelTitle(kind)}
      groups={picks ? [kept(languageGroup(kind, player))] : []}
      atChoice={panel.picked}
      onClose={close}
      footer={!picks && <DetailsBody {...about} />}
    />
  )
}
