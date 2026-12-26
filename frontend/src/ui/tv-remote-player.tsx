// The player's face of the TV's remote on the site (#3764): the picture of
// what the TV plays, and the controls of the site's own player
// (`finder-player.tsx`), with its icons.
import {
  useState,
  type ChangeEvent,
  type ComponentProps,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  GearIcon,
  PauseIcon,
  PlayIcon,
  SeekIcon,
  SpeechIcon,
  CaptionsOnIcon,
  VolumeHighIcon,
  VolumeOffIcon,
} from '@videojs/react/icons'
import {
  playbackSteps,
  type liveController,
  type Playback,
} from '@filmes/finder/live'
import {
  episodeOf,
  playingOn,
  skipStep,
  titlePage,
  type RemoteTitle,
} from '@filmes/finder/remote-control'
import {
  OLDER_TV,
  panelButtons,
  type PanelName,
} from '@filmes/finder/remote-panels'
import { barClock, seekText } from '@filmes/finder/seek-drag'
import type { RemotePanelLink } from '@filmes/finder/use-remote-panel'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { Icon, InlineIcon } from './ds/icons'
// The remote loads on demand already, so it takes the sheet's own module.
import Sheet from './ds/sheet-dialog'
import { TmdbImage } from './ds/tmdb-image'
import { useSeekDrag } from './seek-drag'
import { RemotePanel } from './tv-remote-panel'

export type RemotePlayerProps = {
  tv: string
  playing: Playback
  title?: RemoteTitle
  playback: ReturnType<typeof liveController>
  /** Takes the TV's sound out, or gives it back. */
  mute: () => void
  muted: boolean
  /** The panel of the TV's player open here. */
  panel: RemotePanelLink
}

type Step = ReturnType<typeof playbackSteps>[number]

const FOCUS =
  'cursor-pointer text-fg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ink '

/** A round button of the row under the thumb. */
function Round({
  big = false,
  ...props
}: ComponentProps<'button'> & { big?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        FOCUS,
        'grid shrink-0 place-items-center rounded-full',
        big ? 'bg-fg p-4 text-raised' : 'bg-fg/8 p-3 hover:bg-lifted',
      )}
    />
  )
}

const ICON = 'size-7'
const BIG_ICON = 'h-10 w-10'

const STEP_ICONS: Record<Step['icon'], ReactNode> = {
  back: <SeekIcon className={ICON} style={{ transform: 'scaleX(-1)' }} />,
  play: <PlayIcon className={BIG_ICON} />,
  pause: <PauseIcon className={BIG_ICON} />,
  forward: <SeekIcon className={ICON} />,
  next: (
    <svg
      aria-hidden="true"
      className={ICON}
      viewBox="0 0 24 24"
      fill="currentColor"
    >
      <path d="M5.5 5.5v13l10-6.5z" />
      <rect x="16.5" y="5.5" width="2.25" height="13" rx="1" />
    </svg>
  ),
  cancel: null,
}

/** The TV's sound at the left, play between the two jumps, and the next
 * episode at the right: play keeps the middle with or without one. */
function Transport({
  steps,
  mute,
  muted,
}: { steps: Step[] } & Pick<RemotePlayerProps, 'mute' | 'muted'>) {
  return (
    <div
      className="mx-auto grid w-full max-w-md place-items-center gap-1"
      style={{ gridTemplateColumns: '1fr 1fr auto 1fr 1fr' }}
    >
      <Round
        aria-label={muted ? 'Ligar o som da TV' : 'Tirar o som da TV'}
        onClick={mute}
      >
        {muted ? (
          <VolumeOffIcon className={ICON} />
        ) : (
          <VolumeHighIcon className={ICON} />
        )}
      </Round>
      {steps.map(({ icon, label, run }) => (
        <Round
          // Play and pause are one button, which keeps the focus.
          key={icon === 'pause' ? 'play' : icon}
          big={icon === 'play' || icon === 'pause'}
          aria-label={label}
          onClick={run}
        >
          {STEP_ICONS[icon]}
        </Round>
      ))}
    </div>
  )
}

/** The end of an episode: its two actions, in words. The velvet is OK's,
 * which may be beside them. */
export function Countdown({ steps }: { steps: Step[] }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3">
      {[...steps].reverse().map(({ icon, label, run }) => (
        <Button key={icon} variant="secondary" onClick={run}>
          {label}
        </Button>
      ))}
    </div>
  )
}

const STEP_MS = 10_000
const percent = (part: number, whole: number) =>
  Math.min(1, part / whole) * 100 + '%'

type Film = Pick<Playback, 'position' | 'duration'> & {
  seek: (to: number) => void
}

/** Where she goes on the bar. The drag is the player's (`seek-drag.ts`): one
 * seek, as she lets go. Each arrow moves it 10 seconds, and the TV goes there
 * once the key is up. */
function useBar({ position, duration, seek }: Film) {
  const { drag, bar } = useSeekDrag(duration)
  const [aimed, aim] = useState<number>()
  const to = Math.min(drag?.to ?? aimed ?? position, duration)
  function commit() {
    if (aimed === undefined) return
    aim(undefined)
    seek(to)
  }
  function go({ clientX, currentTarget }: PointerEvent<HTMLDivElement>) {
    const { left, width } = currentTarget.getBoundingClientRect()
    const share = Math.min(1, Math.max(0, (clientX - left) / width))
    seek(Math.round(share * duration))
  }
  return {
    to,
    drag,
    moving: drag !== undefined || aimed !== undefined,
    bar: bar(
      { onPointerUp: go },
      { currentTime: position, duration, disabled: false },
    ),
    keys: {
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        aim(Number(event.target.value)),
      onKeyUp: commit,
      onBlur: commit,
    },
  }
}

/** Where the title is, and the times under it. */
function Bar(film: Film) {
  const { position, duration } = film
  const { to, drag, moving, bar, keys } = useBar(film)
  const at = percent(to, duration)
  return (
    // Room over it for what a drag says, clear of the words.
    <div className="remote-low mt-4">
      <div
        {...bar}
        className="relative flex h-control cursor-pointer touch-none items-center"
      >
        <input
          {...keys}
          type="range"
          min={0}
          max={duration}
          step={STEP_MS}
          value={to}
          aria-label="Posição"
          aria-valuetext={`${barClock(to)} de ${barClock(duration)}`}
          className="peer pointer-events-none absolute inset-0 opacity-0"
        />
        <Track at={at} mark={drag && percent(drag.from, duration)} />
        {moving && (
          // Along the bar with the thumb, and inside it at both ends.
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-sm bg-raised px-2 py-1 text-control-s whitespace-nowrap tabular-nums"
            style={{
              left: at,
              bottom: '100%',
              transform: `translateX(-${at})`,
            }}
          >
            {seekText(to, drag?.from ?? position)}
          </span>
        )}
      </div>
      <p
        aria-hidden
        className="-mt-1 flex justify-between text-caption tabular-nums"
      >
        <span>{barClock(position)}</span>
        <span>−{barClock(duration - position)}</span>
      </p>
    </div>
  )
}

/** The bar's drawing: the thumb, and the mark where a drag began. */
const Track = ({ at, mark }: { at: string; mark?: string }) => (
  <div className="relative h-1.5 w-full rounded-full outline-offset-2 outline-brand-ink peer-focus-visible:outline-2">
    <div className="absolute inset-0 rounded-full bg-fg opacity-30" />
    <div
      className="relative h-full rounded-full bg-mark"
      style={{ width: at }}
    />
    {mark && (
      <span
        data-seek-mark
        className="absolute -translate-x-1/2 rounded-full bg-fg"
        style={{ left: mark, width: 3, top: -6, bottom: -6 }}
      />
    )}
    <span
      className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-mark"
      style={{ left: at }}
    />
  </div>
)

type List = ReturnType<typeof panelButtons>['lists'][number]

const PANEL_ICONS: Record<PanelName | List['icon'], ReactNode> = {
  voice: <SpeechIcon />,
  subtitles: <CaptionsOnIcon />,
  // Material Icons "high_quality" (Apache-2.0), the app's (`player_quality.xml`).
  quality: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 11H9.5v-2h-2v2H6V9h1.5v2.5h2V9H11zm7-1a1 1 0 0 1-1 1h-.75v1.5h-1.5V15H14a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1zm-3.5-.5h2v-3h-2z" />
    </svg>
  ),
  source: <Icon name="list" size={24} />,
  episodes: <Icon name="list" size={24} />,
  details: <InlineIcon name="info" />,
  options: <GearIcon />,
}

/** What opens a panel: the player's icon over its name. */
const PanelButton = ({
  icon,
  label,
  press,
}: {
  icon: keyof typeof PANEL_ICONS
  label: string
  press: () => void
}) => (
  <button
    type="button"
    aria-haspopup="dialog"
    onClick={press}
    className={cx(
      FOCUS,
      'flex min-h-13 min-w-16 flex-1 flex-col items-center justify-center gap-0.5 rounded-sm text-caption hover:bg-lifted [&_svg]:size-6',
    )}
  >
    {PANEL_ICONS[icon]}
    {label}
  </button>
)

/** The buttons of the panels, and the one that is open: the TV's own or, on
 * an older one, a list of what it plays. */
function Panels({
  playing,
  playback,
  panel,
  title,
}: Pick<RemotePlayerProps, 'playing' | 'playback' | 'panel' | 'title'>) {
  const [opened, open] = useState<List['icon']>()
  const { ask, lists } = panelButtons(playing, playback)
  // Gone once the next episode counts down.
  const list = lists.find(({ icon }) => icon === opened)
  const close = () => open(undefined)
  const page = titlePage(playing, title)
  return (
    <>
      <div className="remote-low mx-auto flex w-full max-w-md flex-wrap">
        {ask.map(({ name, label }) => (
          <PanelButton
            key={name}
            icon={name}
            label={label}
            press={() => panel.open(name)}
          />
        ))}
        {lists.map(({ icon, label }) => (
          <PanelButton
            key={icon}
            icon={icon}
            label={label}
            press={() => open(icon)}
          />
        ))}
      </div>
      <RemotePanel
        label={ask.find(({ name }) => name === panel.name)?.label}
        link={panel}
        more={page && (page.show ? '/serie/' : '/filme/') + page.id}
      />
      <Sheet
        open={!!list}
        onClose={close}
        title={list?.label}
        description={OLDER_TV}
      >
        <div className="flex flex-col gap-2">
          {list?.options.map(({ label, selected, run }) => (
            <Button
              key={label}
              variant="choice"
              aria-pressed={selected}
              onClick={() => {
                run()
                close()
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      </Sheet>
    </>
  )
}

/** The title, the episode and where it plays. */
function Words({
  tv,
  playing,
  title,
}: Pick<RemotePlayerProps, 'tv' | 'playing' | 'title'>) {
  const episode = episodeOf(playing, title?.episodes)
  return (
    <div className="remote-words flex min-w-0 flex-col items-baseline gap-x-3 gap-y-0.5">
      {title && <h4 className="line-clamp-2 text-title-l">{title.title}</h4>}
      {episode && <p className="line-clamp-2">{episode}</p>}
      <p className="text-fg-2">{playingOn(tv)}</p>
    </div>
  )
}

/** The room over the picture, deeper where the words and the bar are. */
const Shade = () => (
  <div className="remote-shade absolute inset-0 hidden">
    <div className="absolute inset-0 bg-canvas opacity-60" />
    <div
      className="absolute inset-x-0 top-0 rotate-180 hero-fade"
      style={{ height: '30%', opacity: 0.7 }}
    />
    <div
      className="absolute inset-x-0 bottom-0 hero-fade"
      style={{ height: '50%', opacity: 0.8 }}
    />
  </div>
)

/** Pular abertura, and the other marks the TV's player offers. */
function Skip({
  playing,
  playback,
}: Pick<RemotePlayerProps, 'playing' | 'playback'>) {
  const skip = skipStep(playing, playback)
  return (
    <div role="status">
      {skip && (
        <Button variant="secondary" onClick={skip.run}>
          {skip.label}
        </Button>
      )}
    </div>
  )
}

/** The title's wide picture on a plain ground, which is all there is without
 * one. */
function Picture({ title }: Pick<RemotePlayerProps, 'title'>) {
  return (
    <div className="remote-picture inset-0 aspect-video w-full overflow-hidden rounded-sm bg-sunken">
      {title?.picture && (
        <>
          <TmdbImage
            src={title.picture}
            kind="backdrop"
            sizes="(min-width: 900px) 640px, 100vw"
            load="eager"
            alt=""
            data-testid="remote-picture"
            className="size-full object-cover"
          />
          <Shade />
        </>
      )}
    </div>
  )
}

/** The bar and the row of play; the countdown's actions in their place. */
function Controls({
  playing,
  playback,
  mute,
  muted,
}: Omit<RemotePlayerProps, 'tv' | 'title' | 'panel'>) {
  const steps = playbackSteps(playing, playback)
  const { film, episodeId, generation, position, duration, countdown } = playing
  if (countdown !== undefined)
    return (
      <div className="m-auto w-full">
        <Countdown steps={steps} />
      </div>
    )
  return (
    <>
      {duration > 0 && (
        <Bar
          // Another film ends the drag on the one before.
          key={[film, episodeId, generation].join()}
          position={position}
          duration={duration}
          seek={(to) => playback.command(playing, 'seek', to)}
        />
      )}
      <div className="m-auto w-full">
        <Transport steps={steps} mute={mute} muted={muted} />
      </div>
    </>
  )
}

export function RemotePlayer({ tv, title, ...player }: RemotePlayerProps) {
  return (
    <section
      aria-label="Player da TV"
      data-theme="dark"
      className="remote-player relative flex flex-col overflow-hidden rounded-sm bg-canvas text-fg scheme-dark"
    >
      <Picture title={title} />
      <div className="relative flex grow flex-col gap-3 p-3">
        {/* Over the picture, or beside the words with the controls over it:
            it moves none of them. */}
        <div
          className="remote-foot absolute right-3 pb-3"
          style={{ bottom: '100%' }}
        >
          <Skip {...player} />
        </div>
        <div className="flex items-start justify-between gap-3">
          <Words tv={tv} playing={player.playing} title={title} />
          <div className="remote-top hidden shrink-0">
            <Skip {...player} />
          </div>
        </div>
        <Controls {...player} />
        <Panels {...player} title={title} />
      </div>
    </section>
  )
}
