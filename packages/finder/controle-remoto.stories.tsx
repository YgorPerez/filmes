import type { ComponentProps } from 'react'
import { View } from 'react-native'
import { liveController, type Playback, type TvScreen } from './live'
import { RemoteView } from './remote-view'
import { framed, framedLight, phone } from './story-rooms'
import { TvPicker } from './tv-picker'
import { useViewport } from './viewport-root'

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
