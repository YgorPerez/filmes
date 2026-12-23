import {
  liveController,
  type Playback,
  type TvScreen,
} from '@filmes/finder/live'
import { remoteKeys } from '@filmes/finder/remote-control'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fireEvent, fn } from 'storybook/test'
import { TvRemoteView } from '../tv-remote-view'
import { onScreen } from './screen.fixture'

// The TV's remote on a Casa's page (#3040): the keys, the keyboard as the
// D-pad, the TV's field and what it plays.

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
/** What plays, with a report to spend on a command. */
function reported() {
  const remote = liveController(sent)
  remote.receive(playing)
  return remote
}

export default {
  title: 'Screens/Controlar TV no site',
  component: TvRemoteView,
  ...onScreen('/casas/casa-do-bruno'),
  decorators: [
    (Story) => (
      <div className="mx-auto w-full max-w-5xl p-lg">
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

export const Playing: Story = {
  args: { screen: { ...app, at: 'player' }, frame: playing },
  render: (args) => {
    const remote = reported()
    return <TvRemoteView {...args} playback={remote} />
  },
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.getByRole('slider', { name: 'Posição' }),
    ).toHaveAttribute('aria-valuetext', '25:20 de 105:00')
    await userEvent.click(
      canvas.getByRole('button', { name: 'Áudio 2 · Português' }),
    )
    await expect(sent.mock.calls).toEqual([
      [{ type: 'audio', nonce: 'a', value: 2 }],
    ])
  },
}

export const NextEpisode: Story = {
  args: {
    screen: { ...app, at: 'player' },
    frame: { ...playing, playing: false, countdown: true },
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
