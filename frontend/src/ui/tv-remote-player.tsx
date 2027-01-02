// The player's face of the TV's remote on the site (#3764): the picture of
// what the TV plays, and the controls of the site's own player
// (`finder-player.tsx`), with its icons.
import {
  useState,
  type ChangeEvent,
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
  type TvTitle,
} from '@filmes/finder/live'
import { watchHere } from '@filmes/finder/from-tv'
import {
  episodeOf,
  skipStep,
  titlePage,
  whereItPlays,
  type OnTv,
  type RemoteTitle,
} from '@filmes/finder/remote-control'
import { panelButtons, type PanelName } from '@filmes/finder/remote-panels'
import { barClock } from '@filmes/finder/seek-drag'
import { useAskedPlace } from '@filmes/finder/use-asked-place'
import type { RemotePanelLink } from '@filmes/finder/use-remote-panel'
import { Button } from './ds/button'
import { cx } from './ds/cx'
import { Icon, InlineIcon } from './ds/icons'
// The remote loads on demand already, so it takes the sheet's own module.
import Sheet from './ds/sheet-dialog'
import { TmdbImage } from './ds/tmdb-image'
import { useSeekDrag } from './seek-drag'
import { delayLabel } from '@filmes/finder/subtitle-delay'
import { RemotePanel, RemoteStepper } from './tv-remote-panel'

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
  /** Ver aqui (#3767): the title goes on in this browser. */
  watchHere: (title: TvTitle) => void
  /** What the TV offers while it waits for the title's only file (#6050). */
  offers?: ReactNode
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
  const { drag, bar } = useSeekDrag(duration, 1000)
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
function Bar({ duration, ...given }: Film) {
  const film = { duration, ...useAskedPlace(given) }
  const { position } = film
  const { to, drag, moving, bar, keys } = useBar(film)
  const at = percent(to, duration)
  return (
    // Room over it for what a drag says, clear of the words.
    <div data-remote="low" className="mt-4">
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
            {barClock(to)}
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

/** The bar's drawing: the thumb, and a dot where a drag began. */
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
        className="absolute inset-y-0 aspect-square -translate-x-1/2 rounded-full bg-fg"
        style={{ left: mark }}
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
  // Material Icons "settings" (Apache-2.0), the app's. The player's gear would
  // be a file of its own, for the two pages that share it.
  options: (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
      <path d="M19.14,12.94c0.04,-0.3 0.06,-0.61 0.06,-0.94c0,-0.32 -0.02,-0.64 -0.07,-0.94l2.03,-1.58c0.18,-0.14 0.23,-0.41 0.12,-0.61l-1.92,-3.32c-0.12,-0.22 -0.37,-0.29 -0.59,-0.22l-2.39,0.96c-0.5,-0.38 -1.03,-0.7 -1.62,-0.94L14.4,2.81c-0.04,-0.24 -0.24,-0.41 -0.48,-0.41h-3.84c-0.24,0 -0.43,0.17 -0.47,0.41L9.25,5.35C8.66,5.59 8.12,5.92 7.63,6.29L5.24,5.33c-0.22,-0.08 -0.47,0 -0.59,0.22L2.74,8.87C2.62,9.08 2.66,9.34 2.86,9.48l2.03,1.58C4.84,11.36 4.8,11.69 4.8,12s0.02,0.64 0.07,0.94l-2.03,1.58c-0.18,0.14 -0.23,0.41 -0.12,0.61l1.92,3.32c0.12,0.22 0.37,0.29 0.59,0.22l2.39,-0.96c0.5,0.38 1.03,0.7 1.62,0.94l0.36,2.54c0.05,0.24 0.24,0.41 0.48,0.41h3.84c0.24,0 0.44,-0.17 0.47,-0.41l0.36,-2.54c0.59,-0.24 1.13,-0.56 1.62,-0.94l2.39,0.96c0.22,0.08 0.47,0 0.59,-0.22l1.92,-3.32c0.12,-0.22 0.07,-0.47 -0.12,-0.61L19.14,12.94zM12,15.6c-1.98,0 -3.6,-1.62 -3.6,-3.6s1.62,-3.6 3.6,-3.6s3.6,1.62 3.6,3.6S13.98,15.6 12,15.6z" />
    </svg>
  ),
}

/** Six buttons that do not fit in one row make two of three. */
const THREE = { flexBasis: 'calc((25rem - 100%) * 999)', maxWidth: '33.3%' }

/** What opens a panel: the player's icon over its name. */
const PanelButton = ({
  icon,
  label,
  press,
  style,
}: {
  style?: CSSProperties
  icon: keyof typeof PANEL_ICONS
  label: string
  press: () => void
}) => (
  <button
    type="button"
    aria-haspopup="dialog"
    style={style}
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

function SubtitleSettings({
  playing,
  playback,
}: Pick<RemotePlayerProps, 'playing' | 'playback'>) {
  const settings = playing.subtitleSettings
  if (!settings) return null
  return (
    <div className="mt-2 flex flex-col items-center gap-2 border-t border-fg/10 pt-4">
      <p className="text-body-m">Tamanho</p>
      <RemoteStepper
        stepper={{
          value: settings.scale.toLocaleString('pt-BR') + '%',
          less: '−',
          more: '+',
          lessSpoken: 'Diminuir a legenda',
          moreSpoken: 'Aumentar a legenda',
        }}
        step={(by) => playback.command(playing, 'subtitleScale', by)}
      />
      <p className="text-body-m">Sincronização</p>
      <RemoteStepper
        stepper={{
          value: delayLabel(settings.delay),
          less: 'Adiantar',
          more: 'Atrasar',
          lessSpoken: 'Adiantar a legenda 0,1 segundo',
          moreSpoken: 'Atrasar a legenda 0,1 segundo',
        }}
        step={(by) => playback.command(playing, 'subtitleDelay', by)}
      />
      {settings.synced && (
        <Button
          variant="secondary"
          onClick={() => playback.command(playing, 'subtitleUndo')}
        >
          {settings.replaced
            ? 'Voltar à legenda anterior'
            : 'Voltar ao tempo original'}
        </Button>
      )}
      <Button
        variant="secondary"
        onClick={() => playback.command(playing, 'subtitleReset')}
      >
        Restaurar padrão
      </Button>
      <p className="text-caption text-fg-2">Só nesta reprodução.</p>
    </div>
  )
}

/** The buttons of the panels, and the one that is open: the TV's own or, on
 * an older one, a list of what it plays. */
function Panels({
  playing,
  playback,
  panel,
  title,
  watchHere: bring,
}: Pick<
  RemotePlayerProps,
  'playing' | 'playback' | 'panel' | 'title' | 'watchHere'
>) {
  const [opened, open] = useState<List['icon']>()
  const { ask, lists, note } = panelButtons(playing, playback, panel.accepts)
  // Gone once the next episode counts down.
  const list = lists.find(({ icon }) => icon === opened)
  const close = () => open(undefined)
  const page = titlePage(playing, title)
  const here = watchHere(playing, panel.accepts)
  const more = page && (page.show ? '/serie/' : '/filme/') + page.id
  return (
    <>
      <div data-remote="low" className="mx-auto flex w-full max-w-md flex-wrap">
        {ask.map(({ name, label }) => (
          <PanelButton
            key={name}
            icon={name}
            label={label}
            press={() => panel.open(name)}
            style={ask.length > 5 ? THREE : undefined}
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
        // Ver na TV leaves the remote on the title's own page.
        more={more === location.pathname ? undefined : more}
        here={here && { ...here, go: () => bring(here.title) }}
      />
      <Sheet
        open={!!list}
        onClose={close}
        title={list?.label}
        description={note}
      >
        <div className="flex flex-col gap-2">
          {list?.options.map(({ label, note: known, selected, run }) => (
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
              {known && <span className="text-caption text-fg-2">{known}</span>}
            </Button>
          ))}
          {list?.icon === 'subtitles' && (
            <SubtitleSettings playing={playing} playback={playback} />
          )}
        </div>
      </Sheet>
    </>
  )
}

/** The title, the episode and where it plays, or loads, or what the TV says of
 * a pick: in the same place, it moves nothing. */
type Loaded = Pick<RemotePlayerProps, 'tv' | 'title'> & {
  playing: OnTv
  loading?: boolean
}
function Words({ tv, playing, title, loading }: Loaded) {
  const episode = episodeOf(playing, title?.episodes)
  return (
    <div
      data-remote="words"
      className="flex min-w-0 flex-col items-baseline gap-x-3 gap-y-0.5"
    >
      {title && <h4 className="line-clamp-2 text-title-l">{title.title}</h4>}
      {episode && <p className="line-clamp-2">{episode}</p>}
      <p role="status" className={playing.pick ? undefined : 'text-fg-2'}>
        {playing.pick ?? whereItPlays(tv, loading)}
      </p>
    </div>
  )
}

/** The room over the picture, deeper where the words and the bar are. */
const Shade = () => (
  <div data-remote="shade" className="absolute inset-0 hidden">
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
    <div
      data-remote="picture"
      className="inset-0 aspect-video w-full overflow-hidden rounded-sm bg-sunken"
    >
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
}: Pick<RemotePlayerProps, 'playing' | 'playback' | 'mute' | 'muted'>) {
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
      {playing.waiting && (
        <Button
          variant="secondary"
          onClick={() => playback.command(playing, 'cancel')}
        >
          Cancelar troca
        </Button>
      )}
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

/** The player's place, over the title's picture. */
const Stage = ({
  title,
  children,
}: Pick<RemotePlayerProps, 'title'> & { children: ReactNode }) => (
  <section
    aria-label="Player da TV"
    data-theme="dark"
    data-remote="player"
    className="relative flex flex-col overflow-hidden rounded-sm bg-canvas text-fg scheme-dark"
  >
    <Picture title={title} />
    <div className="relative flex grow flex-col gap-3 p-3">{children}</div>
  </section>
)

/** The buttons of the TV's loading screen (#3999), in its words. */
export const LoadingChoices = ({
  choices = [],
  choose,
}: {
  choices?: readonly string[]
  choose: (words: string) => void
}) =>
  choices.length > 0 && (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3">
      {choices.map((words) => (
        <Button key={words} variant="secondary" onClick={() => choose(words)}>
          {words}
        </Button>
      ))}
    </div>
  )

/** While the TV opens a title there is only what its loading screen offers. */
export const RemoteLoading = ({
  children,
  ...film
}: Omit<Loaded, 'loading'> & { children?: ReactNode }) => (
  <Stage title={film.title}>
    <Words {...film} loading />
    <div className="m-auto w-full">{children}</div>
  </Stage>
)

export function RemotePlayer({
  tv,
  title,
  offers,
  ...player
}: RemotePlayerProps) {
  return (
    <Stage title={title}>
      {/* Over the picture, or beside the words with the controls over it:
            it moves none of them. */}
      <div
        data-remote="foot"
        className="absolute right-3 pb-3"
        style={{ bottom: '100%' }}
      >
        <Skip {...player} />
      </div>
      <div className="flex items-start justify-between gap-3">
        <Words
          tv={tv}
          playing={player.playing}
          title={title}
          loading={player.playing.buffering}
        />
        <div data-remote="top" className="hidden shrink-0">
          <Skip {...player} />
        </div>
      </div>
      <div data-remote="offers" className="empty:hidden">
        {offers}
      </div>
      <Controls {...player} />
      <Panels {...player} title={title} />
    </Stage>
  )
}
