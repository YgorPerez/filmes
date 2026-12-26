import { useState, type ComponentProps } from 'react'
import { View } from 'react-native'
import backdrop from '../../frontend/src/ui/fixture-posters/tt9000101-backdrop.svg?url'
import { liveController, type Playback, type TvScreen } from './live'
import { remoteKeys, type RemoteTitle } from './remote-control'
import { RemoteView } from './remote-view'
import { find, press as presses, settles, type Play } from './story-press'
import { framed, framedLargeText, framedLight, phone } from './story-rooms'
import { TvPicker } from './tv-picker'
import { useViewport, ViewportRoot } from './viewport-root'
import type { WholeTvState } from './whole-tv'
import { WholeTvPart, WholeTvSetup } from './whole-tv-view'

// The TV's remote on the phone (#3036): the keys on every screen of the
// TV, the text of its field and why its volume does not move; and, while it
// plays, the player's controls over the title's picture (#3764).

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

const film: RemoteTitle = { title: 'O Farol de Areia', picture: backdrop }
const episode: Playback = {
  ...playing,
  film: 'tt9050701',
  episodeId: 'tt9050712',
  season: 1,
  episode: 2,
  hasNext: true,
}
const show: RemoteTitle = {
  title: 'Estação Norte',
  picture: backdrop,
  episodes: [{ episode: 'tt9050712', title: 'Plataforma 2' }],
}

type Props = Partial<ComponentProps<typeof RemoteView>>

function Page(props: Props) {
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

/** A phone lying down, whatever the size of the browser's window. */
const Sideways = (props: Props) => (
  <View style={{ width: 844, height: 390 }}>
    <ViewportRoot>
      <Page {...props} />
    </ViewportRoot>
  </View>
)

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

/** What the phone sent to the TV, in the plays below. */
const sent: object[] = []

/** A TV that plays `frame`, says it again after each command, and is on a
 * PIN while `asks`. */
function Live({ frame, ...props }: Props & { frame: Playback }) {
  const [remote] = useState(() => {
    const controller = liveController((message) => {
      sent.push(message)
      controller.receive(frame)
    })
    controller.receive(frame)
    return controller
  })
  const [held] = useState(() =>
    remoteKeys(
      (message) => void sent.push(message),
      () => press,
    ),
  )
  const [asks, setAsks] = useState(false)
  const field = { secret: true, numeric: true, label: 'PIN de Ana' }
  return (
    <>
      <Page
        screen={asks ? { ...player, field } : player}
        frame={frame}
        playback={remote}
        keys={held}
        title={film}
        volume={(change) => sent.push({ type: 'volume', do: change })}
        {...props}
      />
      {/* Out of the page's height, and of its pictures. */}
      <div style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}>
        <button type="button" onClick={() => setAsks(!asks)}>
          Campo na TV
        </button>
        <button type="button" onClick={() => held.down('up')}>
          Segurar uma seta
        </button>
      </div>
    </>
  )
}

const said = () => sent.splice(0)
const same = (one: unknown, other: unknown) => {
  const [a, b] = [JSON.stringify(one), JSON.stringify(other)]
  if (a !== b) throw new Error(`${a} is not ${b}`)
}
const shows = (words: string) =>
  [...document.querySelectorAll('[role=button]')].some(
    (node) => (node.getAttribute('aria-label') ?? node.textContent) === words,
  )
const onFace = (face: 'player' | 'keys') =>
  settles(() => {
    if (shows('Pausar') !== (face === 'player')) throw new Error('Not ' + face)
    if (shows('Para cima') !== (face === 'keys')) throw new Error('Not ' + face)
  })

/** On the player's face as it opens, each button does what its icon says. */
export const Playing = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async ({ userEvent }: Play) => {
    said()
    await onFace('player')
    const tap = presses(userEvent)
    await tap('Pausar')
    await tap('Avançar 10 s')
    await tap('Tirar o som da TV')
    same(said(), [
      { type: 'pause', nonce: 'a' },
      { type: 'seek', nonce: 'a', position: 1_530_000 },
      { type: 'volume', do: 'mute' },
    ])
  },
}

/** A drag seeks once, as she lets go, and never from beside the mark. */
export const Dragging = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async () => {
    await onFace('player')
    said()
    const bar = await find('[aria-label="Posição"]', 'Posição')
    const { left, top, width, height } = bar.getBoundingClientRect()
    const mark = left + (playing.position / playing.duration) * width
    const mouse = (type: string, x: number) =>
      bar.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          buttons: type === 'mouseup' ? 0 : 1,
          clientX: x,
          clientY: top + height / 2,
        }),
      )
    mouse('mousedown', mark)
    mouse('mousemove', mark + 40)
    mouse('mousemove', mark + 5)
    mouse('mouseup', mark + 5)
    same(said(), [])
    mouse('mousedown', mark)
    mouse('mousemove', mark + 60)
    mouse('mousemove', left + width / 2)
    await settles(() => {
      if (!document.body.textContent.includes('52:30 (+27:10)'))
        throw new Error('No difference')
      if (!document.querySelector('[data-testid=seek-mark]'))
        throw new Error('No mark')
    })
    same(said(), [])
    mouse('mouseup', left + width / 2)
    same(said(), [{ type: 'seek', nonce: 'a', position: 3_150_000 }])
    // Left on the screen for the picture: the drag, on its way.
    mouse('mousedown', mark)
    mouse('mousemove', left + width / 2)
  },
}

/** The one button changes the face, the TV's field takes the keys for as
 * long as it is there, and a key held through a change is let go. */
export const Faces = {
  ...phone,
  render: () => <Live frame={playing} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    const click = async (name: string) =>
      (await find('button', name)).dispatchEvent(
        new MouseEvent('click', { bubbles: true }),
      )
    const field = () => click('Campo na TV')
    await onFace('player')
    await field()
    await onFace('keys')
    await find('input', 'PIN de Ana, na TV')
    await field()
    await onFace('player')
    await tap('Controle completo')
    await onFace('keys')
    said()
    await click('Segurar uma seta')
    await tap('Voltar ao player')
    await onFace('player')
    same(said(), [
      { type: 'key', key: 'up', action: 'down' },
      { type: 'key', key: 'up', action: 'up' },
    ])
    await tap('Controle completo')
    await onFace('keys')
  },
}

/** Voz, Legenda and Fonte open from a button, with names. */
export const Lists = {
  ...phone,
  render: () => <Live frame={episode} title={show} />,
  play: async ({ userEvent }: Play) => {
    const tap = presses(userEvent)
    await onFace('player')
    said()
    if (shows('Português')) throw new Error('The list is in the page')
    await tap('Voz')
    await tap('Português')
    same(said(), [{ type: 'audio', nonce: 'a', value: 2 }])
    await settles(() => {
      if (shows('Português')) throw new Error('Still open')
    })
    await tap('Legenda')
    await find('[role=button]', 'Desligada')
  },
}

export const Episode = {
  ...phone,
  render: () => <Live frame={episode} title={show} />,
}

/** Nothing read of the title: a plain ground, and every control. */
export const NoPicture = {
  ...phone,
  decorators: [framedLight],
  render: () => <Live frame={playing} title={undefined} />,
}

export const PlayingLargeText = {
  ...phone,
  decorators: [framedLargeText],
  render: () => <Live frame={episode} title={show} />,
}

export const PlayingSideways = {
  ...phone,
  render: () => (
    <Sideways
      screen={player}
      frame={episode}
      title={show}
      playback={liveController(press)}
    />
  ),
  play: async () => {
    await onFace('player')
    const inside = document.querySelector('[data-testid=remote-picture]')
    if (!inside) throw new Error('No picture')
    for (const name of ['Pausar', 'Voz', 'Próximo episódio']) {
      const box = (await find('[role=button]', name)).getBoundingClientRect()
      if (box.bottom > 390) throw new Error(name + ' is under the fold')
    }
  },
}

export const KeysSideways = {
  ...phone,
  render: () => <Sideways screen={player} frame={episode} title={show} />,
  play: async ({ userEvent }: Play) => {
    await presses(userEvent)('Controle completo')
    await onFace('keys')
  },
}

export const NextEpisode = {
  ...phone,
  render: () => (
    <Live
      frame={{ ...episode, playing: false, countdown: true }}
      title={show}
    />
  ),
  play: async ({ userEvent }: Play) => {
    said()
    const tap = presses(userEvent)
    await tap('Cancelar contagem')
    await tap('Próximo episódio')
    same(said(), [
      { type: 'cancel', nonce: 'a' },
      { type: 'next', nonce: 'a' },
    ])
  },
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
