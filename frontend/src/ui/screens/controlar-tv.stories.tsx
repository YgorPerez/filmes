import {
  liveController,
  type Playback,
  type TvScreen,
} from '@filmes/finder/live'
import { remoteKeys, type RemoteTitle } from '@filmes/finder/remote-control'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ComponentProps } from 'react'
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test'
import { TvRemoteView } from '../tv-remote-view'
import backdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import { onScreen } from './screen.fixture'

// The TV's remote on a Casa's page (#3040): the keys, the keyboard as the
// D-pad, the TV's field and, while it plays, the player's controls over the
// title's picture (#3764).

const none = () => undefined
const sent = fn()
const volume = { fixed: false, level: 6, max: 15, muted: false }
const app: TvScreen = { type: 'screen', at: 'app', volume }
const tv = { id: 'a1b2c3d4', name: 'TV da sala' }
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

/** A TV in its player, which says `frame` again after each command. */
function Live({
  frame = playing,
  ...props
}: ComponentProps<typeof TvRemoteView>) {
  const [remote] = useState(() => {
    const controller = liveController((message) => {
      sent(message)
      controller.receive(frame)
    })
    controller.receive(frame)
    return controller
  })
  const [asks, setAsks] = useState(false)
  const field = { secret: true, numeric: true, label: 'PIN de Ana' }
  const screen: TvScreen = { ...app, at: 'player', ...(asks && { field }) }
  return (
    <>
      <TvRemoteView
        {...props}
        frame={frame}
        screen={screen}
        playback={remote}
      />
      <button
        type="button"
        // Pressed by the plays alone, and out of the pictures.
        className="sr-only"
        tabIndex={-1}
        onClick={() => setAsks(!asks)}
      >
        Campo na TV
      </button>
    </>
  )
}

export default {
  title: 'Screens/Controlar TV no site',
  component: TvRemoteView,
  ...onScreen('/casas/casa-do-bruno'),
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-5xl p-3">
        <Story />
        <button type="button">Depois do controle</button>
      </div>
    ),
  ],
  args: {
    tv,
    tvs: [tv],
    screen: app,
    playback: liveController(none),
    keys: remoteKeys(sent, () => none),
    volume: fn(),
    write: fn(),
    submit: fn(),
    control: fn(),
    claim: fn(),
    leave: fn(),
    close: fn(),
  },
  beforeEach: () => {
    sent.mockClear()
  },
} satisfies Meta<typeof TvRemoteView>
type Story = StoryObj<typeof TvRemoteView>

const key = (name: string, action: string) => [
  { type: 'key', key: name, action },
]

/** The keyboard is the D-pad while the focus is in the remote, and Tab
 * leaves it. */
export const Keyboard: Story = {
  play: async ({ canvas, userEvent }) => {
    const pad = canvas.getByRole('application', { name: 'Setas e OK da TV' })
    await expect(pad).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}{Enter}{Escape}')
    await expect(sent.mock.calls).toEqual([
      key('up', 'down'),
      key('up', 'up'),
      key('ok', 'down'),
      key('ok', 'up'),
      key('back', 'down'),
      key('back', 'up'),
    ])
    sent.mockClear()
    // A held key is one press, and the TV repeats it.
    await fireEvent.keyDown(pad, { key: 'ArrowDown' })
    await fireEvent.keyDown(pad, { key: 'ArrowDown', repeat: true })
    await fireEvent.keyDown(pad, { key: 'ArrowDown', repeat: true })
    await fireEvent.keyUp(pad, { key: 'ArrowDown' })
    await expect(sent.mock.calls).toEqual([
      key('down', 'down'),
      key('down', 'up'),
    ])
    sent.mockClear()
    // The browser's shortcuts stay its own.
    await userEvent.keyboard('{Control>}{ArrowUp}{/Control}')
    await userEvent.keyboard('{Alt>}{Enter}{/Alt}')
    await expect(sent).not.toHaveBeenCalled()
    // From a button the arrows still work, and Enter is the button's.
    await userEvent.tab()
    await expect(canvas.getByRole('button', { name: /^Voltar/ })).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(sent.mock.calls).toEqual([
      key('left', 'down'),
      key('left', 'up'),
    ])
    for (let step = 0; step < 5; step += 1) await userEvent.tab()
    await expect(
      canvas.getByRole('button', { name: 'Depois do controle' }),
    ).toHaveFocus()
    sent.mockClear()
    await userEvent.keyboard('{ArrowUp}{Enter}{Escape}')
    await expect(sent).not.toHaveBeenCalled()
  },
}

export const Click: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Para cima' }))
    await userEvent.keyboard('{Enter}')
    await expect(sent.mock.calls).toEqual([
      key('up', 'down'),
      key('up', 'up'),
      key('ok', 'down'),
      key('ok', 'up'),
    ])
  },
}

/** The TV's field takes its own arrows and Enter. */
export const Pin: Story = {
  args: {
    screen: {
      ...app,
      field: { secret: true, numeric: true, label: 'PIN de Ana' },
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    const field = canvas.getByLabelText('PIN de Ana, na TV')
    await expect(field).toHaveAttribute('type', 'password')
    await userEvent.type(field, '0000{ArrowLeft}{Enter}')
    await expect(args.write).toHaveBeenLastCalledWith('0000')
    await expect(args.submit).toHaveBeenCalledOnce()
    await expect(field).toHaveValue('')
    await expect(sent).not.toHaveBeenCalled()
  },
}

const PHONE = '(max-width: 767px)'
type Canvas = ReturnType<typeof within>
const pad = (canvas: Canvas) =>
  canvas.queryByRole('application', { name: 'Setas e OK da TV' })
const pause = (canvas: Canvas) =>
  canvas.queryByRole('button', { name: 'Pausar' })

const live: Story = {
  args: { title: film },
  render: (args) => <Live {...args} />,
}

/** On the player's face as it opens, each button does what its icon says. A
 * phone shows it alone, and a computer beside the keys. */
export const Playing: Story = {
  ...live,
  play: async ({ args, canvas, userEvent }) => {
    const player = within(canvas.getByRole('region', { name: 'Player da TV' }))
    await expect(player.getByText('Tocando na TV da sala')).toBeVisible()
    if (matchMedia(PHONE).matches) await expect(pad(canvas)).toBeNull()
    else await expect(pad(canvas)).toBeVisible()
    await userEvent.click(player.getByRole('button', { name: 'Pausar' }))
    await userEvent.click(player.getByRole('button', { name: 'Avançar 10 s' }))
    await userEvent.click(
      player.getByRole('button', { name: 'Tirar o som da TV' }),
    )
    await expect(args.volume).toHaveBeenCalledWith('mute')
    const bar = player.getByRole('slider', { name: 'Posição' })
    await expect(bar).toHaveAttribute('aria-valuetext', '25:20 de 1:45:00')
    await expect(sent.mock.calls).toEqual([
      [{ type: 'pause', nonce: 'a' }],
      [{ type: 'seek', nonce: 'a', position: 1_530_000 }],
    ])
  },
}

/** A drag seeks once, as she lets go, and never from beside the mark; the
 * arrows on the bar are its own. */
export const Dragging: Story = {
  ...live,
  play: async ({ canvas, userEvent }) => {
    const slider = canvas.getByRole('slider', { name: 'Posição' })
    const bar = slider.parentElement!
    const { left, top, width, height } = bar.getBoundingClientRect()
    const mark = left + (playing.position / playing.duration) * width
    const to = left + width / 2
    const mouse = (keys: string, clientX: number) => ({
      ...(keys && { keys }),
      target: bar,
      coords: { clientX, clientY: top + height / 2 },
    })
    await userEvent.pointer([
      mouse('[MouseLeft>]', mark),
      mouse('', mark + 40),
      mouse('', mark + 5),
      mouse('[/MouseLeft]', mark + 5),
    ])
    await expect(sent).not.toHaveBeenCalled()
    await userEvent.pointer([
      mouse('[MouseLeft>]', mark),
      mouse('', mark + 40),
      mouse('', to),
    ])
    await expect(canvas.getByText('52:30 (+27:10)')).toBeVisible()
    await expect(sent).not.toHaveBeenCalled()
    await userEvent.pointer(mouse('[/MouseLeft]', to))
    await expect(sent.mock.calls).toEqual([
      [{ type: 'seek', nonce: 'a', position: 3_150_000 }],
    ])
    sent.mockClear()
    slider.focus()
    await fireEvent.change(slider, { target: { value: '1530000' } })
    await expect(sent).not.toHaveBeenCalled()
    await fireEvent.keyUp(slider, { key: 'ArrowRight' })
    await expect(sent.mock.calls).toEqual([
      [{ type: 'seek', nonce: 'a', position: 1_530_000 }],
    ])
    // Left on the screen for the picture: the drag, on its way.
    await userEvent.pointer([
      mouse('[MouseLeft>]', mark),
      mouse('', mark + 40),
      mouse('', to),
    ])
  },
}

/** The one button changes the face, the TV's field takes the keys for as long
 * as it is there, and the focus stays in the remote. */
export const Faces: Story = {
  ...live,
  play: async ({ canvas, userEvent }) => {
    const field = () =>
      fireEvent.click(canvas.getByRole('button', { name: 'Campo na TV' }))
    const remote = canvas.getByRole('group', { name: 'TV da sala' })
    canvas.getByRole('button', { name: 'Pausar' }).focus()
    await field()
    await expect(canvas.getByLabelText('PIN de Ana, na TV')).toBeVisible()
    await expect(pad(canvas)).toBeVisible()
    await expect(remote.contains(document.activeElement)).toBe(true)
    await field()
    await expect(pause(canvas)).toBeVisible()
    // A computer has both.
    if (!matchMedia(PHONE).matches) return
    await expect(pad(canvas)).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Controle completo' }),
    )
    await expect(pause(canvas)).toBeNull()
    await expect(pad(canvas)).toBeVisible()
    sent.mockClear()
    // A key held through the change is let go.
    await fireEvent.keyDown(pad(canvas)!, { key: 'ArrowUp' })
    await fireEvent.click(
      canvas.getByRole('button', { name: 'Voltar ao player' }),
    )
    await expect(sent.mock.calls).toEqual([key('up', 'down'), key('up', 'up')])
    await expect(pause(canvas)).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Controle completo' }),
    )
  },
}

/** Voz, Legenda and Fonte open from a button, with names, and the keyboard
 * is the list's while it is open. */
export const Lists: Story = {
  ...live,
  args: { title: show, frame: episode },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole('button', { name: 'Português' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Voz' }))
    const voice = await canvas.findByRole('dialog', { name: 'Voz' })
    await userEvent.click(
      within(voice).getByRole('button', { name: 'Português' }),
    )
    await expect(sent.mock.calls).toEqual([
      [{ type: 'audio', nonce: 'a', value: 2 }],
    ])
    await waitFor(() => expect(voice).not.toBeVisible())
    sent.mockClear()
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    const subtitles = await canvas.findByRole('dialog', { name: 'Legenda' })
    const off = within(subtitles).getByRole('button', { name: 'Desligada' })
    off.focus()
    await userEvent.keyboard('{ArrowDown}{ArrowUp}')
    await expect(sent).not.toHaveBeenCalled()
  },
}

export const Episode: Story = {
  ...live,
  args: { title: show, frame: episode },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('T1E2 · Plataforma 2')).toBeVisible()
  },
}

/** Nothing read of the title: a plain ground, and every control. */
export const NoPicture: Story = { ...live, args: { title: undefined } }

export const NextEpisode: Story = {
  ...live,
  args: {
    title: show,
    frame: { ...episode, playing: false, countdown: true },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Cancelar contagem' }),
    )
    await userEvent.click(
      canvas.getByRole('button', { name: 'Próximo episódio' }),
    )
    await expect(sent.mock.calls).toEqual([
      [{ type: 'cancel', nonce: 'a' }],
      [{ type: 'next', nonce: 'a' }],
    ])
  },
}

export const FixedVolume: Story = {
  args: { screen: { ...app, volume: { ...volume, fixed: true } } },
}

/** No TV in control: the open ones, and the code of another. */
export const NotConnected: Story = {
  args: { tv: undefined, screen: undefined },
  play: async ({ args, canvas, userEvent }) => {
    await expect(
      canvas.getByRole('button', { name: 'Conectar' }),
    ).toBeDisabled()
    await userEvent.type(
      canvas.getByLabelText('Código da TV'),
      'abcd-efgh{Enter}',
    )
    await expect(args.claim).toHaveBeenCalledWith('ABCDEFGH')
    await userEvent.click(canvas.getByRole('button', { name: 'TV da sala' }))
    await expect(args.control).toHaveBeenCalledWith('a1b2c3d4')
  },
}

export const Forgotten: Story = {
  args: {
    tv: undefined,
    tvs: [],
    screen: undefined,
    notice: 'A TV removeu este navegador. Digite um código dela para voltar.',
  },
}
