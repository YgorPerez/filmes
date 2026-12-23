import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { liveController, type Playback, type TvScreen } from './live'
import { RemoteView } from './remote-view'
import { framed, framedLight, phone } from './story-rooms'
import { TvPicker } from './tv-picker'
import { useViewport } from './viewport-root'
import type { WholeTvState } from './whole-tv'
import { WholeTvPart, WholeTvSetup } from './whole-tv-view'

// The TV's remote on the phone (#3036): the keys on every screen of the
// TV, the text of its field, what it plays and why its volume does not move.

export default {
  title: 'Screens/Controle remoto',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const keys = { down: press, up: press, press, release: press }
const volume = { fixed: false, level: 6, max: 15, muted: false }
const app: TvScreen = { type: 'screen', at: 'app', volume }
const player: TvScreen = { type: 'screen', at: 'player', volume }
const playing: Playback = {
  type: 'state',
  film: 'tt9000102',
  generation: 1,
  nonce: 'a',
  playing: true,
  position: 1_520_000,
  duration: 6_300_000,
  audio: [1, 2],
  audioNames: ['Inglês', 'Português'],
  selectedAudio: 1,
  subtitles: [1, 2],
  subtitleNames: ['Português', 'Inglês'],
  selectedSubtitles: 1,
  sources: [1, 2],
  sourceNames: ['1080p · 4,1 GB', '720p · 1,8 GB'],
  source: 1,
}

function Page(props: Partial<ComponentProps<typeof RemoteView>>) {
  const { height } = useViewport()
  return (
    <View style={{ height }}>
      <RemoteView
        tv="TV da sala"
        screen={app}
        playback={liveController(press)}
        keys={keys}
        volume={press}
        write={press}
        submit={press}
        back={press}
        leave={press}
        picker={<TvPicker control={press} claim={press} tvs={[]} />}
        {...props}
      />
    </View>
  )
}

export const Keys = { ...phone, render: () => <Page /> }

export const Light = {
  ...phone,
  decorators: [framedLight],
  render: () => <Page />,
}

export const TextField = {
  ...phone,
  render: () => (
    <Page
      screen={{
        ...app,
        field: { secret: false, numeric: false, label: 'Buscar' },
      }}
    />
  ),
}

export const Pin = {
  ...phone,
  render: () => (
    <Page
      screen={{
        ...app,
        field: { secret: true, numeric: true, label: 'PIN de Ana' },
      }}
    />
  ),
}

export const Playing = {
  ...phone,
  render: () => <Page screen={player} frame={playing} />,
}

export const NextEpisode = {
  ...phone,
  render: () => (
    <Page
      screen={player}
      frame={{ ...playing, playing: false, countdown: true }}
    />
  ),
}

export const FixedVolume = {
  ...phone,
  render: () => (
    <Page screen={{ ...app, volume: { ...volume, fixed: true } }} />
  ),
}

export const NotConnected = {
  ...phone,
  render: () => (
    <Page
      tv={undefined}
      screen={undefined}
      picker={
        <TvPicker
          control={press}
          claim={press}
          tvs={[{ id: 'a1', name: 'TV da sala' }]}
        />
      }
    />
  ),
}

/** With Finder closed on the TV (#3145). */
function Outside({ state, on }: Pick<WholeTvState, 'state' | 'on'>) {
  return (
    <Page
      screen={undefined}
      outside={{}}
      whole={
        <WholeTvPart
          whole={{ state, on }}
          known
          inFinder={false}
          setUp={press}
          turnOff={press}
          remove={press}
        />
      }
    />
  )
}

export const WholeTv = {
  ...phone,
  render: () => <Outside state="ready" on />,
}

export const WholeTvAway = {
  ...phone,
  render: () => <Outside state="away" />,
}

export const WholeTvUnpaired = {
  ...phone,
  decorators: [framedLight],
  render: () => <Outside state="unpaired" />,
}

export const WholeTvOffered = {
  ...phone,
  render: () => (
    <Page
      whole={
        <WholeTvPart
          whole={{}}
          known={false}
          inFinder
          setUp={press}
          turnOff={press}
          remove={press}
        />
      }
    />
  ),
}

function Setup(setup: Omit<NonNullable<WholeTvState['setup']>, 'tv'>) {
  return (
    <Page
      setup={
        <WholeTvSetup
          setup={{ tv: { id: 'a1', name: 'TV da sala' }, ...setup }}
          choose={press}
          send={press}
          again={press}
          cancel={press}
        />
      }
    />
  )
}

export const SetupSearch = {
  ...phone,
  render: () => <Setup step="search" nearby={['Smart TV Pro', 'Chromecast']} />,
}

export const SetupCode = {
  ...phone,
  render: () => <Setup step="wrong" nearby={[]} />,
}

export const SetupAway = {
  ...phone,
  render: () => <Setup step="away" nearby={[]} />,
}
