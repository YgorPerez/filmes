import { useEffect, useRef, type ReactNode } from 'react'
import { PlayerMenu, type MenuRow } from './finder-player-menu'
import { PanelBack, useSmallPlayer } from './player-panel-shape'
import { WholeButton } from './player-whole-button'
import {
  CaptionsOnIcon,
  GearIcon,
  SpeechIcon,
  SpeedIcon,
} from '@videojs/react/icons'
import type { FilmPlayerProps, usePlayer } from '@filmes/finder/web-player'
import { LANGUAGES } from '@filmes/finder/settings'
import { starsLabel } from '@filmes/finder/stars'
import { titleVoices } from '@filmes/finder/voice-labels'
import { Icon, InlineIcon } from './ds/icons'
import {
  FilmFacts,
  outlined,
  PlayerPanel,
  PlayingFacts,
  type PanelGroup,
  type PlayingFact,
} from './finder-player-panel'
import {
  chosen,
  choicesLabel,
  control,
  focusOpener,
  panelTitle,
  qualityGroup,
  qualityLabel,
  qualityNow,
  subtitlesLabel,
  usePanel,
  voiceLabel,
  type PanelKind,
} from './player-choices'
import { episodeLine, type Wait } from './player-loading'

// The player's panel buttons, and the panels it has before its film (#3466):
// the loading screen draws these same buttons where the player has them, so
// nothing moves as the first frame comes. In the small chunk of
// player-loading-screen.tsx.

const ICONS: Record<Exclude<PanelKind, 'quality'>, ReactNode> = {
  choices: <InlineIcon name="sliders" />,
  episodes: <Icon name="list" />,
  voice: <SpeechIcon />,
  subtitles: <CaptionsOnIcon />,
  details: <InlineIcon name="info" />,
  options: <GearIcon />,
  speed: <SpeedIcon />,
}

/** Qualidade says in the bar which one plays now, in its icon's place. */
export function QualityButton({
  now,
  open,
  className = '',
}: {
  now: string
  open: (kind: PanelKind) => void
  className?: string
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={qualityLabel + ': ' + now}
      data-hint={qualityLabel}
      data-opens="quality"
      onClick={() => open('quality')}
      className={control + ' text-caption font-semibold' + className}
    >
      {now}
    </button>
  )
}

/** A button that opens a panel. */
export function PanelButton({
  kind,
  open,
}: {
  kind: keyof typeof ICONS
  open: (kind: PanelKind) => void
}) {
  const label = panelTitle(kind)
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
      {ICONS[kind]}
    </button>
  )
}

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

/** The sheet of the small player's one button (#3654): Qualidade, Voz, Legenda
 * and, once there is a film, Opções, each with what is chosen now. */
export function ChoicesMenu({
  wait,
  quality,
  voice,
  subtitles,
  options = false,
}: {
  wait: Wait
  quality: string
  voice: PanelGroup
  subtitles: PanelGroup
  options?: boolean
}) {
  const { enter, close } = usePanel(wait)
  const row = (kind: keyof typeof ICONS | 'quality', value?: string) => ({
    label: panelTitle(kind),
    value,
    icon: kind === 'quality' ? <Icon name="film" size={20} /> : ICONS[kind],
    enter: () => enter(kind),
  })
  const rows: MenuRow[] = [
    row('quality', quality),
    row('voice', chosen(voice)),
    row('subtitles', chosen(subtitles)),
  ]
  if (options) rows.push(row('options'))
  const last = wait.panel?.last
  return (
    <PlayerMenu
      title={choicesLabel}
      kind="choices"
      rows={rows}
      last={last && panelTitle(last)}
      onClose={close}
    />
  )
}

type Opening = About & {
  player: ReturnType<typeof usePlayer>
  wait: Wait
}

/** The right of the opening's bar, square by square as the player's. */
function OpeningChoices({
  player,
  episode,
  open,
}: Pick<Opening, 'player' | 'episode'> & {
  open: ReturnType<typeof usePanel>['open']
}) {
  // Her own file or link was not searched for: there is nothing to pick.
  const chooses = !player.source?.supplied
  if (useSmallPlayer())
    return (
      <div className="-mx-2 flex justify-end @lg:mx-0 @lg:gap-1 [&>button]:pointer-events-auto">
        {chooses && <PanelButton kind="choices" open={open} />}
        <WholeButton />
      </div>
    )
  return (
    <div className="-mx-2 flex justify-end @lg:mx-0 @lg:gap-1 [&>button]:pointer-events-auto">
      {chooses && (
        <>
          <QualityButton now={qualityNow(player, player.source)} open={open} />
          <PanelButton kind="voice" open={open} />
          <PanelButton kind="subtitles" open={open} />
        </>
      )}
      <span className="hidden pointer-fine:@lg:contents">
        <span className="size-11" />
      </span>
      {/* Episódios and next, then Opções, which has nothing to pick yet. */}
      {episode && (
        <>
          <span className="size-11" />
          <span className="size-11" />
        </>
      )}
      <span className="size-11" />
      <WholeButton />
    </div>
  )
}

/** The buttons of the player that already answer while the title opens, each
 * where the player has it: an empty square holds the place of the others. */
export function OpeningBar({
  player,
  wait,
  details,
  episode,
}: Pick<Opening, 'player' | 'wait' | 'details' | 'episode'>) {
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
  const small = useSmallPlayer()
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
        {details && !small && <PanelButton kind="details" open={open} />}
      </div>
      <div data-controls-bottom className="mt-auto px-3 @lg:px-5 @lg:pb-3">
        <OpeningChoices player={player} episode={episode} open={open} />
      </div>
    </div>
  )
}

/** The title's original languages: the page's own, or what came with a source
 * where the page does not know them. */
function originalOf({ player, details }: Pick<Opening, 'player' | 'details'>) {
  const known = details?.originalLanguages?.flatMap(({ code }) => code ?? [])
  return known?.length ? known : (player.source?.originalAudio ?? [])
}

const choicesOf = (options: typeof LANGUAGES) =>
  options.map(([value, label]) => ({ value, label }))

const OFF = 'off'

/** Voz and Legenda before there is a file: the languages of Reprodução. */
function languageGroup(
  kind: 'voice' | 'subtitles',
  title: Pick<Opening, 'player' | 'details'>,
): PanelGroup {
  const { viewing } = title.player
  if (kind === 'voice') {
    const { value, choices } = titleVoices(originalOf(title), viewing.audio)
    return {
      label: voiceLabel,
      value,
      choices: choicesOf(choices),
      empty: '',
      choose: viewing.pickAudio,
    }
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
  const { close, back } = usePanel(wait)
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
  const { source, viewing } = player
  const title = { player, details: about.details }
  const groups = {
    quality: () => qualityGroup(player, source, viewing.pickQuality),
    voice: () => languageGroup('voice', title),
    subtitles: () => languageGroup('subtitles', title),
  }
  if (kind === 'choices')
    return (
      <ChoicesMenu
        wait={wait}
        quality={qualityNow(player, source)}
        voice={groups.voice()}
        subtitles={groups.subtitles()}
      />
    )
  const group = kind in groups && groups[kind as keyof typeof groups]()
  return (
    <PanelBack value={back}>
      <PlayerPanel
        key={kind}
        title={panelTitle(kind)}
        kind={kind}
        groups={group ? [kept(group)] : []}
        onClose={close}
        footer={!group && <DetailsBody {...about} />}
      />
    </PanelBack>
  )
}
