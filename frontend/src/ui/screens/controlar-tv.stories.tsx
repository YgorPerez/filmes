import {
  liveController,
  TV_ACCEPTS,
  type Playback,
  type TvScreen,
} from '@filmes/finder/live'
import { remoteKeys, type RemoteTitle } from '@filmes/finder/remote-control'
import type { PanelAsk, PanelFrame } from '@filmes/finder/remote-panels'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ComponentProps } from 'react'
import { expect, fireEvent, fn, waitFor, within } from 'storybook/test'
import { tvPanels } from '../../../../packages/finder/story-panels'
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
  silent = false,
  direct,
  ...props
}: ComponentProps<typeof TvRemoteView> & {
  silent?: boolean
  direct?: boolean
}) {
  const [remote] = useState(() => {
    const controller = liveController((message) => {
      sent(message)
      controller.receive(frame)
    })
    controller.receive(frame)
    return controller
  })
  const [panel, setPanel] = useState<PanelFrame>()
  const [answers] = useState(() => tvPanels(setPanel, direct))
  function ask(message: PanelAsk) {
    sent(message)
    answers(message)
  }
  const [asks, setAsks] = useState(false)
  const field = { secret: true, numeric: true, label: 'PIN de Ana' }
  const screen: TvScreen = { ...app, at: 'player', ...(asks && { field }) }
  return (
    <>
      <TvRemoteView
        {...props}
        panel={panel}
        ask={silent ? none : ask}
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
    ask: none,
    keys: remoteKeys(sent, () => none),
    volume: fn(),
    write: fn(),
    submit: fn(),
    choose: fn(),
    again: fn(),
    control: fn(),
    claim: fn(),
    watchHere: fn(),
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

/** The Chromecast's qualities: what its receiver knows of each (#4672). An
 * older one says nothing, and the names stand alone. */
export const Qualities: Story = {
  ...live,
  args: {
    ...live.args,
    frame: {
      ...playing,
      qualities: [2160, 1080, 720],
      qualityProofs: ['announced', 'played', 'preparing'],
      quality: 1080,
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Qualidade' }))
    const list = within(
      await within(document.body).findByRole('dialog', { name: 'Qualidade' }),
    )
    const names = ['4K a confirmar', '1080p já tocou', '720p preparando']
    for (const name of names)
      await expect(list.getByRole('button', { name })).toBeVisible()
    await expect(
      list.getByRole('button', { name: '1080p já tocou' }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

/** A drag seeks once, as she lets go, and never from beside the mark; the
 * arrows on the bar are its own. She lets go within the hold of 2 points and
 * not at its edge, which a fraction of a pixel crosses at some widths: the
 * edge is in seek-drag-golden.json. */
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
      mouse('', mark + 1),
      mouse('[/MouseLeft]', mark + 1),
    ])
    await expect(sent).not.toHaveBeenCalled()
    await userEvent.pointer([
      mouse('[MouseLeft>]', mark),
      mouse('', mark + 40),
      mouse('', to),
    ])
    await expect(canvas.getByText('52:30')).toBeVisible()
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

/** The thumb stays where she let go: the TV here says the old place once
 * more, and never the new one. */
export const LetGo: Story = {
  ...live,
  play: async ({ canvas, userEvent }) => {
    const bar = canvas.getByRole('slider', { name: 'Posição' }).parentElement!
    const { left, top, width, height } = bar.getBoundingClientRect()
    const at = (part: number) => ({
      target: bar,
      coords: { clientX: left + width * part, clientY: top + height / 2 },
    })
    await userEvent.pointer([
      { keys: '[MouseLeft>]', ...at(1 / 4) },
      at(1 / 2),
      { keys: '[/MouseLeft]', ...at(1 / 2) },
    ])
    await expect(canvas.getByText('−52:30')).toBeVisible()
    await new Promise((later) => setTimeout(later, 500))
    await expect(canvas.getByText('−52:30')).toBeVisible()
  },
}

/** The TV looks for the title, or changes its source: the picture and the
 * name stay, with nothing to control yet. */
export const Loading: Story = {
  args: {
    title: show,
    screen: { ...app, at: 'player' },
    frame: {
      type: 'idle',
      loading: {
        film: episode.film,
        episodeId: 'tt9050712',
        season: 1,
        episode: 2,
        choices: ['Assistir em outro idioma', 'Cancelar'],
      },
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    const player = canvas.getByRole('region', { name: 'Player da TV' })
    const loads = 'Carregando na TV da sala…'
    await expect(within(player).getByText(loads)).toBeVisible()
    // What the TV's own loading screen offers (#3999).
    for (const name of ['Assistir em outro idioma', 'Cancelar']) {
      await userEvent.click(within(player).getByRole('button', { name }))
      await expect(args.choose).toHaveBeenLastCalledWith(name)
    }
    // A computer has the keys beside it.
    if (!matchMedia(PHONE).matches) return
    await expect(pad(canvas)).toBeNull()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Controle completo' }),
    )
    await expect(pad(canvas)).toBeVisible()
    await userEvent.click(
      canvas.getByRole('button', { name: 'Voltar ao player' }),
    )
  },
}

/** The only file of the title still loads: one player, which still pauses and
 * moves, with what the TV offers in it (#6050). */
export const WaitsForItsFile: Story = {
  args: {
    title: film,
    screen: { ...app, at: 'player' },
    frame: {
      type: 'idle',
      loading: {
        film: playing.film,
        choices: ['Escolher fonte', 'Cancelar'],
        held: { ...playing, buffering: true },
      },
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    const once = async (name: string) => {
      await expect(canvas.getAllByRole('button', { name })).toHaveLength(1)
      await userEvent.click(canvas.getByRole('button', { name }))
      await expect(args.choose).toHaveBeenLastCalledWith(name)
    }
    const titles = () => canvas.getAllByRole('heading', { name: film.title })
    const player = canvas.getByRole('region', { name: 'Player da TV' })
    await expect(
      within(player).getByText('Carregando na TV da sala…'),
    ).toBeVisible()
    await expect(within(player).getByRole('slider')).toBeInTheDocument()
    await expect(pause(canvas)).toBeVisible()
    await expect(titles()).toHaveLength(1)
    await once('Escolher fonte')
    await once('Cancelar')
    // A computer has the keys beside it.
    if (!matchMedia(PHONE).matches) return
    await userEvent.click(
      canvas.getByRole('button', { name: 'Controle completo' }),
    )
    await expect(pad(canvas)).toBeVisible()
    await expect(titles()).toHaveLength(1)
    await once('Escolher fonte')
    await once('Cancelar')
    await userEvent.click(
      canvas.getByRole('button', { name: 'Voltar ao player' }),
    )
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

/** A TV that opens its panels here (#3765, #3766). */
const panels: Story = {
  ...live,
  args: { title: film, frame: playing, accepts: TV_ACCEPTS },
}
const series: Story = {
  ...live,
  args: { title: show, frame: episode, accepts: TV_ACCEPTS },
}
const row = (name: string | RegExp) =>
  within(document.body).findByRole('button', { name })

/** Voz is the player's own, and the check follows the row she took. */
export const Voice: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Voz' }))
    await expect(await row('Inglês (original), 5.1')).toHaveFocus()
    await userEvent.click(await row('Português, estéreo'))
    await waitFor(async () =>
      expect(await row('Português, estéreo')).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    )
    await expect(sent.mock.calls).toEqual([
      [{ type: 'panel', name: 'voice', do: 'open' }],
      [{ type: 'panel', name: 'voice', do: 'take', sample: 1, row: 1 }],
    ])
  },
}

/** Sixty subtitles: a line for each language, the versions behind its arrow,
 * and a page goes back to the one under it. */
export const Subtitles: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    await userEvent.click(await row('Versões: Português'))
    await expect(await row('Português 20')).toBeInTheDocument()
    await userEvent.click(await row('Voltar a Legenda'))
    await userEvent.click(await row('Inglês'))
    await userEvent.click(await row('Versões: Inglês'))
    await expect(await row('Inglês 20')).toBeInTheDocument()
    await userEvent.click(await row('Voltar a Legenda'))
    await expect(await row('Desligada')).toBeVisible()
  },
}

export const SubtitleTime: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    await userEvent.click(await row(/^Legenda fora de tempo/))
    await userEvent.click(await row('Atrasar a legenda 0,1 segundo'))
    await userEvent.click(await row('Atrasar a legenda 0,1 segundo'))
    const page = within(await within(document.body).findByRole('dialog'))
    await expect(await page.findByText('+0,2 s')).toBeVisible()
  },
}

export const SubtitleLook: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    await userEvent.click(await row(/^Aparência/))
    await userEvent.click(await row('Amarelo clássico'))
    const slider = await within(document.body).findByRole('slider', {
      name: 'Altura da legenda',
    })
    sent.mockClear()
    await fireEvent.change(slider, { target: { value: '40' } })
    await expect(sent).not.toHaveBeenCalled()
    await fireEvent.pointerUp(slider)
    await expect(sent.mock.calls).toEqual([
      [expect.objectContaining({ do: 'take', value: 40 })],
    ])
    await waitFor(() => expect(slider).toHaveValue('40'))
  },
}

export const Quality: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Qualidade' }))
    await expect(await row('720p, 1,8 GB · só em inglês')).toBeVisible()
    await userEvent.click(await row(/^Ver todas as fontes/))
    await expect(await row('1080p, 4,1 GB')).toBeVisible()
  },
}

/** The Temporada, then the episode in it: the TV plays it. */
export const Episodes: Story = {
  ...series,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Episódios' }))
    await expect(await row('T1E2 · Plataforma 2')).toHaveFocus()
    await userEvent.click(await row('Próxima temporada'))
    await userEvent.click(await row('T2E1 · Plataforma 1'))
    await expect(sent.mock.calls).toEqual([
      [{ type: 'panel', name: 'episodes', do: 'open' }],
      [
        {
          type: 'panel',
          name: 'episodes',
          do: 'take',
          sample: 1,
          row: 0,
          by: 1,
        },
      ],
      [{ type: 'panel', name: 'episodes', do: 'take', sample: 1, row: 1 }],
    ])
  },
}

/** Detalhes as the player has it, and the way to the title's page. */
export const Details: Story = {
  ...series,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Detalhes' }))
    const page = within(await within(document.body).findByRole('dialog'))
    await expect(
      await page.findByRole('link', { name: 'Ver mais detalhes' }),
    ).toHaveAttribute('href', '/serie/tt9050701')
    await expect(page.getByRole('img', { name: /14/ })).toBeVisible()
    await expect(
      page.getByText('1080p, 4,1 GB, áudio em inglês, 5.1'),
    ).toBeInTheDocument()
  },
}

export const TechnicalDetails: Story = {
  ...series,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Detalhes' }))
    await userEvent.click(await row(/^Dados técnicos/))
    const page = within(await within(document.body).findByRole('dialog'))
    await expect(
      await page.findByText('no lugar de uma fonte que não abriu'),
    ).toBeVisible()
    await expect(page.queryByRole('link')).toBeNull()
  },
}

export const Options: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole('button', { name: 'Episódios' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
    await userEvent.click(await row(/^Velocidade/))
    await userEvent.click(await row('1,5×'))
    await userEvent.click(await row('Voltar a Opções'))
    await expect(
      within(await row(/^Velocidade/)).getByText('1,5×'),
    ).toBeVisible()
  },
}

/** Ver aqui (#3767): she watches there, so it goes on in her place at once. */
export const WatchHere: Story = {
  ...panels,
  args: { ...panels.args, frame: { ...playing, mine: true } },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
    await userEvent.click(await row('Ver aqui'))
    await expect(args.watchHere).toHaveBeenCalledWith({
      film: 'tt9000102',
      position: 1_520_000,
    })
  },
}

/** Others watch there: it asks before it writes in her profile. */
export const WatchHereAsks: Story = {
  ...series,
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
    await userEvent.click(await row('Ver aqui'))
    await expect(args.watchHere).not.toHaveBeenCalled()
    const confirm = await row('Ver aqui no meu perfil')
    await expect(confirm).toHaveFocus()
    await userEvent.click(confirm)
    await expect(args.watchHere).toHaveBeenCalledWith({
      film: 'tt9050701',
      episodeId: 'tt9050712',
      season: 1,
      episode: 2,
      position: 1_520_000,
    })
  },
}

/** One from before it offers nothing. */
export const WatchHereOlderTv: Story = {
  ...panels,
  args: {
    ...panels.args,
    accepts: TV_ACCEPTS.filter((name) => name !== 'here'),
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
    await row(/^Velocidade/)
    await expect(
      within(document.body).queryByRole('button', { name: 'Ver aqui' }),
    ).toBeNull()
  },
}

export const FilmVolume: Story = {
  ...panels,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
    await userEvent.click(await row(/^Volume do filme/))
    await userEvent.click(await row('Mudo'))
    const slider = within(document.body).getByRole('slider', {
      name: 'Volume do filme',
    })
    await waitFor(() => expect(slider).toHaveValue('0'))
    await userEvent.click(await row('Voltar a 100%'))
    await waitFor(() => expect(slider).toHaveValue('100'))
  },
}

export const FilmVolumeDirect: Story = {
  ...panels,
  render: (args) => <Live {...args} direct />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
    await userEvent.click(await row(/^Volume do filme/))
    await expect(
      await within(document.body).findByText(/^O som vai direto/),
    ).toBeVisible()
  },
}

const toReport: Story['play'] = async ({ canvas, userEvent }) => {
  await userEvent.click(canvas.getByRole('button', { name: 'Opções' }))
  await userEvent.click(await row(/^Relatar problema/))
  await expect(await row('Enviar')).toBeVisible()
}
export const Report: Story = { ...series, play: toReport }

export const ReportSent: Story = {
  ...series,
  play: async (context) => {
    await toReport?.(context)
    await context.userEvent.click(await row('Enviar'))
    await expect(
      await within(document.body).findByText('Problema enviado. Obrigado!'),
    ).toBeVisible()
  },
}

/** The mark the TV's player offers, over the picture or beside the words. */
export const SkipIntro: Story = {
  ...live,
  args: {
    title: show,
    accepts: TV_ACCEPTS,
    frame: {
      ...episode,
      skip: { label: 'Pular abertura', to: 1_600_000 },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole('button', { name: 'Pular abertura' }),
    )
    await expect(sent.mock.calls).toEqual([
      [{ type: 'seek', nonce: 'a', position: 1_600_000 }],
    ])
  },
}

/** What the TV says of a pick (#3911), in the place of where it plays. */
export const PickUnderWay: Story = {
  ...live,
  args: {
    ...panels.args,
    frame: { ...playing, pick: 'Mudando para 1080p…' },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Mudando para 1080p…')).toBeVisible()
    await expect(canvas.queryByText('Tocando na TV da sala')).toBeNull()
  },
}

/** The TV has not answered yet. */
export const PanelWaiting: Story = {
  ...panels,
  render: (args) => <Live {...args} silent />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    const page = within(await within(document.body).findByRole('dialog'))
    await expect(page.getByRole('status')).toBeVisible()
  },
}

/** An older TV: Voz, Legenda and Fonte open from a button, with the names it
 * says and the line to update it, and the keyboard is the list's while it is
 * open. */
export const Lists: Story = {
  ...live,
  args: { title: show, frame: episode },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole('button', { name: 'Português' })).toBeNull()
    await userEvent.click(canvas.getByRole('button', { name: 'Voz' }))
    const voice = await canvas.findByRole('dialog', { name: 'Voz' })
    await expect(
      within(voice).getByText(/^Atualize o Finder na TV/),
    ).toBeVisible()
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

/** A Chromecast has no buttons: what the server moved is undone here (#5449). */
export const CastSubtitleSynced: Story = {
  ...live,
  args: {
    frame: {
      ...playing,
      subtitleSettings: { scale: 100, delay: 0, synced: true },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    await userEvent.click(await row('Voltar ao tempo original'))
    await expect(sent.mock.calls).toEqual([
      [{ type: 'subtitleUndo', nonce: 'a' }],
    ])
  },
}

/** The one before may come back the same way (#5462). */
export const CastSubtitleReplaced: Story = {
  ...live,
  args: {
    frame: {
      ...playing,
      subtitleSettings: { scale: 100, delay: 0, synced: true, replaced: true },
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Legenda' }))
    await userEvent.click(await row('Voltar à legenda anterior'))
    await expect(sent.mock.calls).toEqual([
      [{ type: 'subtitleUndo', nonce: 'a' }],
    ])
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

/** The title did not open on the TV: the page says why, and sends it again
 * (#4174). */
export const Failed: Story = {
  args: {
    screen: { ...app, at: 'player' },
    frame: {
      type: 'idle',
      failed: {
        film: 'tt9000102',
        why: 'O serviço de debrid está preparando o arquivo. Tente de novo em instantes.',
      },
    },
  },
  play: async ({ args, canvas, userEvent }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'está preparando o arquivo',
    )
    await userEvent.click(
      canvas.getByRole('button', { name: 'Tentar de novo' }),
    )
    await expect(args.again).toHaveBeenCalledWith(
      expect.objectContaining({ film: 'tt9000102' }),
    )
  },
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
