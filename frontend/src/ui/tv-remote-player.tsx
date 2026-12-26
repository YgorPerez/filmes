// The player's face of the TV's remote on the site (#3764): the picture of
// what the TV plays, and the controls of the site's own player
// (`finder-player.tsx`), with its icons.
import {
  useState,
  type ComponentProps,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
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
import { Icon } from './ds/icons'
import { Sheet } from './ds/sheet'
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
        big
          ? 'size-18 bg-fg text-canvas hover:bg-fg-2 [&_svg]:size-10'
          : 'size-13 bg-fg/10 hover:bg-fg/20 [&_svg]:size-7',
      )}
    />
  )
}

const STEP_ICONS: Record<Step['icon'], ReactNode> = {
  back: <SeekIcon className="-scale-x-100" />,
  play: <PlayIcon />,
  pause: <PauseIcon />,
  forward: <SeekIcon />,
  next: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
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
    <div className="mx-auto grid w-full max-w-md grid-cols-[1fr_1fr_auto_1fr_1fr] place-items-center gap-1">
      <Round
        aria-label={muted ? 'Ligar o som da TV' : 'Tirar o som da TV'}
        onClick={mute}
      >
        {muted ? <VolumeOffIcon /> : <VolumeHighIcon />}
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

/** Where the title is, and the times under it. The drag is the player's
 * (`seek-drag.ts`): one seek, as she lets go. Each arrow moves it 10 seconds,
 * and the TV goes there once the key is up. */
function Bar({
  position,
  duration,
  seek,
}: Pick<Playback, 'position' | 'duration'> & { seek: (to: number) => void }) {
  const { drag, bar } = useSeekDrag()
  const [aimed, aim] = useState<number>()
  const to = Math.min(drag?.to ?? aimed ?? position, duration)
  const at = percent(to, duration)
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
  const film = { currentTime: position, duration, disabled: false }
  return (
    // Room over it for what a drag says, clear of the words.
    <div className="mt-4 w-full remote-over:mt-0">
      <div
        {...bar({ onPointerUp: go }, film)}
        className="relative flex h-control cursor-pointer touch-none items-center"
      >
        <input
          type="range"
          min={0}
          max={duration}
          step={STEP_MS}
          value={to}
          aria-label="Posição"
          aria-valuetext={`${barClock(to)} de ${barClock(duration)}`}
          onChange={(event) => aim(Number(event.target.value))}
          onKeyUp={commit}
          onBlur={commit}
          className="peer pointer-events-none absolute inset-0 opacity-0"
        />
        <div className="relative h-1.5 w-full rounded-full bg-fg/30 outline-offset-6 outline-brand-ink peer-focus-visible:outline-2">
          <div
            className="h-full rounded-full bg-mark"
            style={{ width: at } as CSSProperties}
          />
          {drag && (
            <span
              data-seek-mark
              className="absolute -inset-y-1.5 w-0.75 -translate-x-1/2 rounded-full bg-fg"
              style={{ left: percent(drag.from, duration) }}
            />
          )}
          <span
            className="absolute top-1/2 size-4 -translate-1/2 rounded-full bg-mark"
            style={{ left: at }}
          />
        </div>
        {(drag ?? aimed !== undefined) && (
          // Along the bar with the thumb, and inside it at both ends.
          <span
            aria-hidden
            className="pointer-events-none absolute bottom-full rounded-sm bg-raised px-2 py-1 text-control-s whitespace-nowrap tabular-nums"
            style={{ left: at, transform: `translateX(-${at})` }}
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
      'flex min-h-13 min-w-16 flex-1 flex-col items-center justify-center gap-0.5 rounded-sm text-caption hover:bg-fg/15 [&_svg]:size-6',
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
}: Pick<RemotePlayerProps, 'playing' | 'playback' | 'panel'>) {
  const [opened, open] = useState<List['icon']>()
  const { ask, lists } = panelButtons(playing, playback)
  // Gone once the next episode counts down.
  const list = lists.find(({ icon }) => icon === opened)
  const close = () => open(undefined)
  return (
    <>
      <div className="mx-auto flex w-full max-w-md flex-wrap">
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
    <div className="flex min-w-0 flex-col gap-0.5 remote-low:flex-row remote-low:items-baseline remote-low:gap-3">
      {title && (
        <h4 className="line-clamp-2 text-title-l remote-over:line-clamp-1">
          {title.title}
        </h4>
      )}
      {episode && (
        <p className="line-clamp-2 remote-over:truncate">{episode}</p>
      )}
      <p className="text-fg-2 remote-over:text-fg">{playingOn(tv)}</p>
    </div>
  )
}

/** The title's wide picture on a plain ground, which is all there is without
 * one. */
function Picture({ title }: Pick<RemotePlayerProps, 'title'>) {
  return (
    <div className="aspect-video w-full overflow-hidden rounded-sm bg-sunken remote-over:absolute remote-over:inset-0 remote-over:aspect-auto">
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
          <div className="remote-shade absolute inset-0 hidden remote-over:block" />
        </>
      )}
    </div>
  )
}

export function RemotePlayer({
  tv,
  playing,
  title,
  playback,
  mute,
  muted,
  panel,
}: RemotePlayerProps) {
  const steps = playbackSteps(playing, playback)
  const { film, episodeId, generation, position, duration, countdown } = playing
  return (
    <section
      aria-label="Player da TV"
      data-theme="dark"
      className="relative flex flex-col gap-3 rounded-sm bg-canvas text-fg scheme-dark remote-over:overflow-hidden remote-over:p-3 remote-beside:min-h-90 remote-low:min-h-[max(15rem,calc(100dvh-10rem))]"
    >
      <Picture title={title} />
      <div className="relative flex grow flex-col gap-3 px-3 pb-3 remote-over:p-0 remote-low:gap-1">
        <Words tv={tv} playing={playing} title={title} />
        {countdown === undefined ? (
          <>
            <div className="order-1 remote-over:order-none remote-over:my-auto">
              <Transport steps={steps} mute={mute} muted={muted} />
            </div>
            {duration > 0 && (
              <Bar
                // Another film ends the drag on the one before.
                key={[film, episodeId, generation].join()}
                position={position}
                duration={duration}
                seek={(to) => playback.command(playing, 'seek', to)}
              />
            )}
          </>
        ) : (
          <div className="my-auto">
            <Countdown steps={steps} />
          </div>
        )}
        <div className="order-1">
          <Panels playing={playing} playback={playback} panel={panel} />
        </div>
      </div>
    </section>
  )
}
