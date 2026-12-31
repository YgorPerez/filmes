// The player's face of the TV's remote on the phone (#3764): the picture of
// what the TV plays, and the controls of the phone's own player
// (`PlayerControls.kt`), with its icons, in reach of the thumb.
import { useState, type ReactNode } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { asset } from './asset'
import { cn } from './cn'
import { RING } from './focus-ring'
import { watchHere } from './from-tv'
import { Image } from './image'
import {
  playbackSteps,
  type liveController,
  type Playback,
  type TvTitle,
} from './live'
import { useColors, useRoom } from './palette'
import type { REMOTE_ICONS } from './player-drawable'
import { RemoteBar } from './remote-bar'
import {
  episodeOf,
  skipStep,
  whereItPlays,
  type OnTv,
  type RemoteTitle,
} from './remote-control'
import { RemotePanel } from './remote-panel'
import { panelButtons, type PanelName } from './remote-panels'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text } from './ui/text'
import type { RemotePanelLink } from './use-remote-panel'

type PlayerIcon = (typeof REMOTE_ICONS)[number]

/** An icon of the player; `mirrored`: the 10 seconds ahead are the ones back,
 * turned, as the player draws them. */
function Drawing({
  name,
  color,
  mirrored = false,
  className = 'size-7',
}: {
  name: PlayerIcon
  color?: string
  mirrored?: boolean
  className?: string
}) {
  const { fg } = useColors()
  return (
    <Image
      accessible={false}
      source={asset('player-' + name)}
      tintColor={color ?? fg}
      className={className}
      style={mirrored && { transform: [{ scaleX: -1 }] }}
    />
  )
}

const ROUND =
  'items-center justify-center rounded-full active:opacity-70 ' + RING

/** A round button of the row under the thumb. */
function Round({
  label,
  selected,
  big = false,
  press,
  children,
}: {
  label: string
  selected?: boolean
  big?: boolean
  press: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={press}
      className={cn(ROUND, big ? 'size-20 bg-fg' : 'size-14 bg-fg/10')}
    >
      {children}
    </Pressable>
  )
}

/** The 10 seconds each way, with the number inside the arrow. */
const Jump = ({ ahead = false }: { ahead?: boolean }) => (
  <View className="items-center justify-center">
    <Drawing name="replay" mirrored={ahead} className="size-9" />
    <Text
      maxFontSizeMultiplier={1}
      className="absolute top-[13px] text-[10px]/3 font-bold"
    >
      10
    </Text>
  </View>
)

type Step = ReturnType<typeof playbackSteps>[number]

function StepIcon({ icon }: Pick<Step, 'icon'>) {
  const { canvas } = useColors()
  if (icon === 'back' || icon === 'forward')
    return <Jump ahead={icon === 'forward'} />
  if (icon === 'play' || icon === 'pause')
    return <Drawing name={icon} color={canvas} className="size-12" />
  return <Drawing name="next" className="size-8" />
}

export type RemotePlayerProps = {
  tv: string
  playing: Playback
  title?: RemoteTitle
  playback: ReturnType<typeof liveController>
  /** Takes the TV's sound out, or gives it back. */
  mute: () => void
  muted?: boolean
  /** The panel of the TV's player open here. */
  panel: RemotePanelLink
  /** Opens the page of what plays on this phone; none before it is read. */
  more?: () => void
  /** Ver aqui (#3767): the title goes on on this phone. */
  watchHere: (title: TvTitle) => void
}

/** Pular abertura, and the other marks the TV's player offers: over the
 * picture, where it moves no button of the row. */
export function Skip({
  playing,
  playback,
}: Pick<RemotePlayerProps, 'playing' | 'playback'>) {
  const skip = skipStep(playing, playback)
  return (
    <View
      accessibilityLiveRegion="polite"
      className="absolute bottom-3 right-gutter"
    >
      {skip && (
        <Button onPress={skip.run}>
          <Text>{skip.label}</Text>
        </Button>
      )}
    </View>
  )
}

/** Its sound at the left, play between the two jumps, and the next episode
 * at the right: play keeps the middle with or without one. */
function Transport({ steps, mute, muted }: { steps: Step[] } & Mute) {
  const [next] = steps.filter(({ icon }) => icon === 'next')
  return (
    <View className="w-full max-w-md flex-row items-center justify-between self-center">
      <Round
        label={muted ? 'Ligar o som da TV' : 'Tirar o som da TV'}
        selected={!!muted}
        press={mute}
      >
        <Drawing name={muted ? 'muted' : 'volume'} />
      </Round>
      {steps
        .filter((step) => step !== next)
        .map(({ icon, label, run }) => (
          <Round
            // Play and pause are one button.
            key={icon === 'pause' ? 'play' : icon}
            label={label}
            big={icon === 'play' || icon === 'pause'}
            press={run}
          >
            <StepIcon icon={icon} />
          </Round>
        ))}
      {next ? (
        <Round label={next.label} press={next.run}>
          <StepIcon icon="next" />
        </Round>
      ) : (
        <View className="size-14" />
      )}
    </View>
  )
}
type Mute = Pick<RemotePlayerProps, 'mute' | 'muted'>

/** The end of an episode: its two actions, in words. Over the keys the
 * velvet is OK's. */
export function Countdown({
  steps,
  overKeys = false,
}: {
  steps: Step[]
  overKeys?: boolean
}) {
  return (
    <View className="w-full max-w-md gap-3 self-center">
      {[...steps].reverse().map(({ icon, label, run }) => (
        <Button
          key={icon}
          variant={icon === 'next' && !overKeys ? 'primary' : 'secondary'}
          onPress={run}
        >
          <Text>{label}</Text>
        </Button>
      ))}
    </View>
  )
}

/** The buttons of the TV's loading screen (#3999), in its words; over the
 * keys the velvet is OK's. */
export function LoadingChoices({
  choices = [],
  choose,
  overKeys = false,
  inRow = false,
}: {
  choices?: readonly string[]
  choose: (words: string) => void
  overKeys?: boolean
  /** Over the controls of a phone lying down. */
  inRow?: boolean
}) {
  if (!choices.length) return null
  return (
    <View
      className={
        inRow
          ? 'flex-row flex-wrap justify-center gap-3'
          : 'w-full max-w-md gap-3 self-center'
      }
    >
      {choices.map((words, at) => (
        <Button
          key={words}
          variant={
            at === 0 && choices.length > 1 && !overKeys
              ? 'primary'
              : 'secondary'
          }
          onPress={() => choose(words)}
        >
          <Text>{words}</Text>
        </Button>
      ))}
    </View>
  )
}

type List = ReturnType<typeof panelButtons>['lists'][number]

const PANEL_ICONS = {
  voice: 'speech',
  subtitles: 'tracks',
  quality: 'quality',
  episodes: 'list',
  details: 'details',
  options: 'options',
  source: 'list',
} as const satisfies Record<PanelName | List['icon'], PlayerIcon>

/** What opens a panel: the player's icon over its name. */
function PanelButton({
  icon,
  label,
  press,
  third = false,
}: Pick<List, 'label'> & {
  icon: PlayerIcon
  press: () => void
  /** Three in a row. */
  third?: boolean
}) {
  const { fontScale } = useWindowDimensions()
  return (
    <Pressable
      role="button"
      accessibilityLabel={label}
      onPress={press}
      // The system's large text puts fewer in a row, with their whole names.
      style={{ minWidth: 64 * fontScale }}
      className={cn(
        'min-h-14 grow items-center justify-center gap-0.5 rounded-md active:bg-fg/10',
        third ? 'basis-1/3' : 'basis-0',
        RING,
      )}
    >
      <Drawing name={icon} />
      <Text variant="small" className="text-fg" numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  )
}

/** The buttons of the panels, and the one that is open: the TV's own or, on
 * an older one, a list of what it plays. */
function Panels({
  playing,
  playback,
  panel,
  more,
  watchHere: bring,
  beside,
}: Pick<
  RemotePlayerProps,
  'playing' | 'playback' | 'panel' | 'more' | 'watchHere'
> & {
  beside: boolean
}) {
  const [opened, open] = useState<List['icon']>()
  const { ask, lists, note } = panelButtons(playing, playback, panel.accepts)
  const here = watchHere(playing, panel.accepts)
  // Gone once the next episode counts down.
  const list = lists.find(({ icon }) => icon === opened)
  const close = () => open(undefined)
  return (
    <View className="w-full max-w-md flex-row flex-wrap self-center">
      {ask.map(({ name, label }) => (
        <PanelButton
          key={name}
          icon={PANEL_ICONS[name]}
          label={label}
          press={() => panel.open(name)}
          // Six do not fit in one row of a phone held up.
          third={ask.length > 5 && !beside}
        />
      ))}
      {lists.map(({ icon, label }) => (
        <PanelButton
          key={icon}
          icon={PANEL_ICONS[icon]}
          label={label}
          press={() => open(icon)}
        />
      ))}
      <RemotePanel
        label={ask.find(({ name }) => name === panel.name)?.label}
        link={panel}
        more={more}
        here={here && { ...here, go: () => bring(here.title) }}
        beside={beside}
      />
      <Dialog open={!!list} onOpenChange={(next) => next || close()}>
        <DialogContent side={beside ? 'center' : 'bottom'}>
          {list && <Choices list={list} note={note} close={close} />}
        </DialogContent>
      </Dialog>
    </View>
  )
}

function Choices({
  list,
  note,
  close,
}: {
  list: List
  note?: string
  close: () => void
}) {
  return (
    <ScrollView
      className="grow-0"
      contentContainerClassName="gap-group p-gutter"
    >
      <Text variant="h2">{list.label}</Text>
      {note !== undefined && <Text className="text-fg-2">{note}</Text>}
      {list.options.map(({ label, note: known, selected, run }) => (
        <Button
          key={label}
          size="row"
          selected={selected}
          accessibilityState={{ selected }}
          onPress={() => {
            run()
            close()
          }}
        >
          <View className="min-w-0">
            <Text>{label}</Text>
            {known && (
              <Text variant="small" className="text-fg-2">
                {known}
              </Text>
            )}
          </View>
        </Button>
      ))}
      <Button variant="quiet" className="items-center" onPress={close}>
        <Text>Fechar</Text>
      </Button>
    </ScrollView>
  )
}

/** The title, the episode and where it plays, or loads. */
export function PlayingWords({
  tv,
  playing,
  title,
  loading,
  beside = false,
}: Pick<RemotePlayerProps, 'tv' | 'title'> & {
  playing: OnTv
  loading?: boolean
  /** In the bar of a phone lying down: a line each. */
  beside?: boolean
}) {
  const episode = episodeOf(playing, title?.episodes)
  const lines = beside ? 1 : 2
  return (
    <View className={beside ? 'min-w-0 flex-1' : 'gap-1'}>
      {title && (
        <Text variant={beside ? 'h3' : 'h1'} numberOfLines={lines}>
          {title.title}
          {beside && episode && ' · ' + episode}
        </Text>
      )}
      {!beside && episode && <Text numberOfLines={2}>{episode}</Text>}
      {/* A pick is said in the place of where it plays, which moves nothing. */}
      <Text
        variant={beside ? 'small' : 'default'}
        className={beside || playing.pick ? 'text-fg' : 'text-fg-2'}
        numberOfLines={playing.pick ? 3 : lines}
        accessibilityLiveRegion="polite"
      >
        {playing.pick ?? whereItPlays(tv, loading)}
      </Text>
    </View>
  )
}

/** The controls: the same upright and lying down, where play has the middle
 * of the picture. */
export function RemoteControls({
  playing,
  playback,
  mute,
  muted,
  panel,
  more,
  watchHere: bring,
  beside,
}: Omit<RemotePlayerProps, 'tv' | 'title'> & { beside: boolean }) {
  const steps = playbackSteps(playing, playback)
  if (playing.countdown !== undefined)
    return (
      <View className={beside ? 'flex-1 justify-center' : undefined}>
        <Countdown steps={steps} />
      </View>
    )
  const transport = <Transport steps={steps} mute={mute} muted={muted} />
  const { film, episodeId, generation, position, duration } = playing
  return (
    <>
      {beside && (
        <View className="flex-1 justify-center">
          {transport}
          <Skip playing={playing} playback={playback} />
        </View>
      )}
      {duration > 0 && (
        <RemoteBar
          // Another film ends the drag on the one before.
          key={[film, episodeId, generation].join()}
          position={position}
          duration={duration}
          seek={(to) => playback.command(playing, 'seek', to)}
        />
      )}
      {!beside && transport}
      <Panels
        playing={playing}
        playback={playback}
        panel={panel}
        more={more}
        watchHere={bring}
        beside={beside}
      />
    </>
  )
}

/** The title's wide picture; a plain ground without one. */
export function PlayingPicture({ title }: Pick<RemotePlayerProps, 'title'>) {
  if (!title?.picture) return null
  return (
    <Image
      accessible={false}
      testID="remote-picture"
      source={{ uri: title.picture }}
      resizeMode="cover"
      className="absolute inset-0 size-full"
    />
  )
}

/** The whole screen of a phone lying down: the picture under the controls,
 * dimmed as the player dims it. */
export function PlayingGround({ title }: Pick<RemotePlayerProps, 'title'>) {
  const room = useRoom()
  if (!title?.picture) return null
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      className="pointer-events-none absolute inset-0"
    >
      <PlayingPicture title={title} />
      <View
        className="absolute inset-0"
        style={{
          backgroundImage: `linear-gradient(to bottom, ${room(0.88)} 0%, ${room(0.6)} 30%, ${room(0.6)} 50%, ${room(0.92)} 100%)`,
        }}
      />
    </View>
  )
}
