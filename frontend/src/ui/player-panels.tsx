import { useEffect, useRef, type ReactNode } from 'react'
import { PlayerMenu, type MenuRow } from './finder-player-menu'
import { PanelBack, useSmallPlayer } from './player-panel-shape'
import { TopBar } from './player-top-bar'
import { WholeButton } from './player-whole-button'
import {
  CaptionsOnIcon,
  GearIcon,
  SpeechIcon,
  SpeedIcon,
} from '@videojs/react/icons'
import type { usePlayer } from '@filmes/finder/web-player'
import { acceptsSubtitle } from '@filmes/finder/language-lists'
import { LANGUAGES } from '@filmes/finder/settings'
import { titleVoices } from '@filmes/finder/title-voices'
import { Icon, InlineIcon } from './ds/icons'
import { PlayerPanel, type PanelGroup } from './finder-player-panel'
import {
  chosen,
  choicesLabel,
  control,
  focusOpener,
  panelTitle,
  qualityGroup,
  qualityLabel,
  qualityNow,
  saidLabel,
  subtitlesLabel,
  usePanel,
  voiceLabel,
  type PanelKind,
  type Said,
} from './player-choices'
import { DetailsBody, type About } from './player-details'
import type { Wait } from './player-loading'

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

/** The small mark on a button whose pick is still opening (#3914). The app's
 * is the same arc (`ChangingMark`). */
const ChangingMark = () => (
  <span
    aria-hidden="true"
    data-changing
    className="absolute top-0 right-0 size-3 rounded-full border-2 border-fg motion-safe:animate-spin"
    style={{ borderRightColor: 'transparent' }}
  />
)

/** Qualidade says in the bar which one plays now, in its icon's place, or the
 * one she asked for while it changes. */
export function QualityButton({
  now,
  changing,
  open,
  className = '',
}: ReturnType<typeof qualityNow> & {
  open: (kind: PanelKind) => void
  className?: string
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={saidLabel(qualityLabel, { now, changing })}
      data-hint={qualityLabel}
      data-opens="quality"
      onClick={() => open('quality')}
      className={control + ' relative text-caption font-semibold' + className}
    >
      {now}
      {changing && <ChangingMark />}
    </button>
  )
}

/** A button that opens a panel. */
export function PanelButton({
  kind,
  open,
  now,
  changing,
}: Said & {
  kind: keyof typeof ICONS
  open: (kind: PanelKind) => void
}) {
  const label = panelTitle(kind)
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={saidLabel(label, { now, changing })}
      // The top of the frame has no room for the hint over it.
      data-hint={kind === 'details' ? undefined : label}
      data-opens={kind}
      onClick={() => open(kind)}
      className={control + ' relative'}
    >
      {ICONS[kind]}
      {changing && <ChangingMark />}
    </button>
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
  ways,
  open,
}: Pick<Opening, 'player' | 'episode'> & {
  ways: ReactNode
  open: ReturnType<typeof usePanel>['open']
}) {
  // Her own file or link was not searched for: there is nothing to pick.
  const chooses = !player.source?.supplied
  if (useSmallPlayer())
    return (
      <div className="-mx-2 flex justify-end @lg:mx-0 @lg:gap-1 [&>button]:pointer-events-auto">
        {ways}
        {chooses && <PanelButton kind="choices" open={open} />}
        <WholeButton />
      </div>
    )
  return (
    <div className="-mx-2 flex justify-end @lg:mx-0 @lg:gap-1 [&>button]:pointer-events-auto">
      {chooses && (
        <>
          <QualityButton {...qualityNow(player, player.source)} open={open} />
          <PanelButton kind="voice" open={open} />
          <PanelButton kind="subtitles" open={open} />
        </>
      )}
      <span className="hidden pointer-fine:@min-[36rem]:contents">
        <span className="size-11" />
      </span>
      {/* Next, then Opções, which has nothing to pick yet. */}
      {episode && <span className="size-11" />}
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
  ways,
}: Pick<Opening, 'player' | 'wait' | 'details' | 'episode'> & {
  /** The small player's ways out of a slow search. */
  ways: ReactNode
}) {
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
      <TopBar leave={player.leave}>
        {details && !small && <PanelButton kind="details" open={open} />}
      </TopBar>
      <div data-controls-bottom className="mt-auto px-3 @lg:px-5 @lg:pb-3">
        <OpeningChoices {...{ player, episode, ways, open }} />
      </div>
    </div>
  )
}

/** The title's original languages: the page's own, or what came with a source
 * where the page does not know them. */
export function originalOf(
  details: About['details'],
  source: Opening['player']['source'],
) {
  const known = details?.originalLanguages?.flatMap(({ code }) => code ?? [])
  return known?.length ? known : (source?.originalAudio ?? [])
}

const choicesOf = (options: typeof LANGUAGES) =>
  options.map(([value, label]) => ({ value, label }))

const OFF = 'off'

/** Voz and Legenda before there is a file: the languages of Reprodução, or
 * only hers with "Só estes". */
function languageGroup(
  kind: 'voice' | 'subtitles',
  { player, details }: Pick<Opening, 'player' | 'details'>,
): PanelGroup {
  const { viewing, source } = player
  const { profile } = viewing
  if (kind === 'voice') {
    const { value, choices } = titleVoices(
      originalOf(details, source),
      viewing.audio,
      profile,
    )
    return {
      label: voiceLabel,
      value,
      choices: choicesOf(choices),
      empty: '',
      choose: viewing.pickAudio,
    }
  }
  const depends = !viewing.picked && profile.subtitlesOnlyWhenAudioDiffers
  const listed = LANGUAGES.filter(
    ([code]) => code === viewing.subtitles || acceptsSubtitle(profile, code),
  )
  return {
    label: subtitlesLabel,
    value: viewing.subtitles ?? OFF,
    choices: [
      { value: OFF, label: 'Desligada' },
      ...choicesOf(listed).map((choice) =>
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
        quality={qualityNow(player, source).now}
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
