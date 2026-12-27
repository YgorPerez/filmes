// A video of the title over the whole TV (#4521), for the remote: OK stops it
// and goes on, the arrows take it ten seconds, held or not, and Back closes it
// and leaves the remote on the card it came from. YouTube's player is a picture
// under this screen (`TrailerView.kt`): the keys are heard here, and its orders
// go to it. A window of its own, so nothing of the page under it takes a key.
import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import {
  ActivityIndicator,
  AppState,
  Pressable,
  Text,
  useTVEventHandler,
  View,
} from 'react-native'
import { Choice, label } from './access'
import { TrailerView, type TrailerPlayer } from './device'
import { reportFailure } from './failure-report'
import { useTrailerCover } from './hero-trailer'
import { Image } from './image'
import { asset } from './asset'
import { OTHER_VIDEOS, videoType, type OtherVideo } from './other-videos'
import { Modal } from './page-modal'
import { useColors, useRoom } from './palette'
import { CONTROLS_IDLE_MS } from './player-options'
import { barClock } from './seek-drag'
import { Arrows } from './slider'
import { TRAILER_GIVE_UP_MS } from './trailer'
import {
  STARTS,
  VIDEO_ORDER,
  videoCode,
  videoFailed,
  videoHeard,
  videoPage,
  videoSeek,
  videoWords,
  type VideoState,
} from './tv-video'
import { useStill } from './use-still'

/** A held arrow goes a step each time: a trailer of two minutes in 3 s. */
const HELD_MS = 250
/** The player goes where the last of several steps took it, once. */
const SEEK_MS = 300

export function TvVideoPlayer({
  video,
  film,
  close,
}: {
  video: OtherVideo
  film: string
  close: () => void
}) {
  const [attempt, setAttempt] = useState(0)
  useTrailerCover()
  return (
    <Modal visible animationType="none" onRequestClose={close}>
      <Player
        key={attempt}
        video={video}
        film={film}
        close={close}
        again={() => setAttempt((n) => n + 1)}
      />
    </Modal>
  )
}

/** What YouTube's player does and says, from its first message to its end. */
function useVideo(film: string, ended: () => void) {
  const [state, setState] = useState(STARTS)
  const player = useRef<TrailerPlayer>(null)
  const seeking = useRef<ReturnType<typeof setTimeout>>(undefined)
  const { phase } = state
  const tell = useCallback((order: string) => {
    // It fails only for a view that has just left the screen, whose video
    // stopped with it.
    void player.current?.tell(order).catch(() => undefined)
  }, [])
  const end = useEffectEvent(ended)
  useEffect(() => {
    if (phase === 'ended') end()
    if (phase !== 'loading') return
    const timer = setTimeout(
      () => setState((now) => videoFailed(now, 'no_answer')),
      TRAILER_GIVE_UP_MS,
    )
    return () => clearTimeout(timer)
  }, [phase])
  const code = videoCode(state)
  useEffect(() => {
    if (code) reportFailure({ operation: 'page', code, film })
  }, [code, film])
  useEffect(() => {
    // Its sound would go on under another app.
    const front = AppState.addEventListener('change', (now) => {
      if (now !== 'active') tell(VIDEO_ORDER.pause)
    })
    return () => {
      front.remove()
      clearTimeout(seeking.current)
    }
  }, [tell])
  return {
    state,
    player,
    hear: (message: string) => setState((now) => videoHeard(now, message)),
    play: (on: boolean) => tell(on ? VIDEO_ORDER.play : VIDEO_ORDER.pause),
    seek: (by: 1 | -1) => {
      const next = videoSeek(state, by)
      if (next === state) return
      setState(next)
      clearTimeout(seeking.current)
      seeking.current = setTimeout(
        () => tell(VIDEO_ORDER.seek(next.at)),
        SEEK_MS,
      )
    },
  }
}

/** The controls stand for a while after each key. */
function useControls() {
  const [key, setKey] = useState(0)
  const [gone, setGone] = useState<number>()
  useEffect(() => {
    const timer = setTimeout(() => setGone(key), CONTROLS_IDLE_MS)
    return () => clearTimeout(timer)
  }, [key])
  return [gone !== key, () => setKey((n) => n + 1)] as const
}

function Player({
  video,
  film,
  close,
  again,
}: {
  video: OtherVideo
  film: string
  close: () => void
  again: () => void
}) {
  const { state, player, hear, play, seek } = useVideo(film, close)
  const [shown, show] = useControls()
  const { phase } = state
  if (phase === 'failed')
    return <Failed state={state} close={close} again={again} />
  const started = phase !== 'loading'
  const playing = phase === 'playing'
  const step = (by: 1 | -1) => {
    show()
    seek(by)
  }
  const toggle = (on = !playing) => {
    if (!started) return
    show()
    play(on)
  }
  return (
    <View className="flex-1 bg-canvas">
      <TrailerView
        ref={player}
        style={{ flex: 1 }}
        page={videoPage(video.link) ?? ''}
        sound
        awake={playing}
        onSaid={(event) => hear(event.nativeEvent.message)}
      />
      <Arrows every={HELD_MS} step={step} />
      <MediaKeys toggle={toggle} step={step} />
      <Pressable
        hasTVPreferredFocus
        accessibilityRole="button"
        accessibilityLabel={playing ? OTHER_VIDEOS.pause : OTHER_VIDEOS.play}
        accessibilityHint={video.name}
        accessibilityActions={[
          { name: 'increment', label: 'Avançar 10 s' },
          { name: 'decrement', label: 'Voltar 10 s' },
        ]}
        onAccessibilityAction={({ nativeEvent }) =>
          step(nativeEvent.actionName === 'increment' ? 1 : -1)
        }
        onPress={() => toggle()}
        className="absolute inset-0"
      >
        {!started && <Loading />}
        {(shown || !playing) && <Controls video={video} state={state} />}
      </Pressable>
    </View>
  )
}

/** The keys some remotes have besides the arrows and OK. */
function MediaKeys({
  toggle,
  step,
}: {
  toggle: (on?: boolean) => void
  step: (by: 1 | -1) => void
}) {
  useTVEventHandler(({ eventType }) => {
    if (eventType === 'playPause') toggle()
    if (eventType === 'play') toggle(true)
    if (eventType === 'pause') toggle(false)
    if (eventType === 'rewind') step(-1)
    if (eventType === 'fastForward') step(1)
  })
  return null
}

function Loading() {
  const { fg } = useColors()
  const still = useStill()
  return (
    <View className="absolute inset-0 items-center justify-center bg-canvas">
      <ActivityIndicator
        size="large"
        color={fg}
        animating={!still}
        hidesWhenStopped={false}
        accessibilityLabel={OTHER_VIDEOS.opening}
      />
    </View>
  )
}

/** The video's name, and where it is, over the foot of the picture. */
function Controls({ video, state }: { video: OtherVideo; state: VideoState }) {
  const { fg } = useColors()
  const room = useRoom()
  const { phase, at, duration } = state
  return (
    <View
      testID="video-controls"
      className="absolute inset-x-0 bottom-0 gap-3 px-12 pt-20 pb-7"
      style={{
        backgroundImage: `linear-gradient(to top, ${room(0.92)} 0%, ${room(0.75)} 55%, ${room(0)} 100%)`,
      }}
    >
      <View>
        <Text numberOfLines={2} className="text-title-m text-fg">
          {video.name}
        </Text>
        <Text className="text-body-m text-fg-2">{videoType(video)}</Text>
      </View>
      {duration > 0 && phase !== 'loading' && (
        <View className="flex-row items-center gap-4">
          <Image
            accessible={false}
            source={asset(phase === 'playing' ? 'player-pause' : 'player-play')}
            tintColor={fg}
            className="size-7"
          />
          <Time>{barClock(at * 1000)}</Time>
          <View className="h-1.5 flex-1 rounded-full bg-fg/30">
            <View
              testID="video-bar"
              className="h-full rounded-full bg-mark"
              style={{ width: `${Math.min(1, at / duration) * 100}%` }}
            />
          </View>
          <Time>{barClock(duration * 1000)}</Time>
        </View>
      )}
    </View>
  )
}

const Time = ({ children }: { children: ReactNode }) => (
  <Text className="text-body-m tabular-nums text-fg">{children}</Text>
)

function Failed({
  state,
  close,
  again,
}: {
  state: VideoState
  close: () => void
  again: () => void
}) {
  const words = videoWords(state)
  return (
    <View className="flex-1 items-center justify-center gap-5 bg-canvas px-12">
      <Text
        accessibilityRole="alert"
        className="text-center text-title-m text-fg"
      >
        {words.said}
      </Text>
      <View className="flex-row gap-3">
        {words.again && (
          <Choice preferred onPress={again}>
            <Text className={label}>{OTHER_VIDEOS.again}</Text>
          </Choice>
        )}
        <Choice preferred={!words.again} onPress={close}>
          <Text className={label}>{OTHER_VIDEOS.back}</Text>
        </Choice>
      </View>
    </View>
  )
}
