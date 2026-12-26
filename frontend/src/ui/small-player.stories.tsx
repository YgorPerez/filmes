import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { CUT_WORDS } from '@filmes/finder/cut-game'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import clip from '../../e2e/fixture.webm?url'
import { dark } from './ds/theme-decorators'
import FinderPlayer from './finder-player'
import { choicesLabel } from './player-choices'
import { hold, turn } from './player-device.fixture'
import { useWait } from './player-loading'
import { useUpright } from './player-panel-shape'
import { profile, storyPlayer } from './player.fixture'
import { StuckPlayer } from './stuck-player'

// The small player of an upright phone (#3654): at the top of the page while it scrolls, with play, the two jumps, the
// bar, mute, one button for the choices and full screen. The page around it is `playback-layout.e2e.ts`'.

function Player(props: Omit<ComponentProps<typeof FinderPlayer>, 'wait'>) {
  const wait = useWait()
  return (
    <div style={{ minHeight: '200vh' }}>
      <button type="button">Antes do player</button>
      <StuckPlayer stuck={useUpright()}>
        <FinderPlayer {...props} wait={wait} />
      </StuckPlayer>
    </div>
  )
}

const source = { url: clip, next: 1, sources: [1, 2, 3] }

const meta = {
  title: 'Finder/Small player',
  component: Player,
  decorators: [dark],
  beforeEach: hold('upright'),
  args: {
    film: 'story',
    player: storyPlayer,
    source,
    profile,
    episode: { season: 1, episode: 2, code: 'T1E2', episodeId: 'tt9050732' },
    details: { title: 'Estação Norte', episodeTitle: 'Plataforma 2' },
  },
} satisfies Meta<typeof Player>
export default meta
type Story = StoryObj<typeof meta>

const player = (canvas: HTMLElement) =>
  canvas.querySelector<HTMLElement>('[data-player]')!
const controls = (canvas: HTMLElement) =>
  within(canvas).findByRole('group', { name: 'Controles' }, { timeout: 10_000 })
const names = (within_: HTMLElement) =>
  within(within_)
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent)
const sheet = (name: string) =>
  within(document.body).findByRole('dialog', { name })

/** The title, the bar and the step, the ways out of a slow search, and no
 * game; over the whole screen the game is there. */
export const Loading: Story = {
  args: {
    source: undefined,
    player: {
      ...storyPlayer,
      pending: true,
      recovering: 'Procurando em outras fontes',
      watchAnotherLanguage: () => undefined,
    },
  },
  play: async ({ canvasElement }) => {
    const screen = within(canvasElement)
    await expect(screen.getByText('T1E2 · Plataforma 2')).toBeVisible()
    await expect(screen.getByRole('status')).toHaveTextContent(
      'Procurando em outras fontes',
    )
    await expect(names(player(canvasElement))).toEqual([
      'Cancelar',
      'Assistir em outro idioma',
      choicesLabel,
      'Tela cheia',
    ])
    await userEvent.keyboard(' ')
    await expect(screen.queryByText(CUT_WORDS.prompt.web)).toBeNull()

    player(canvasElement).dataset.expanded = 'true'
    turn('upright')
    await screen.findByRole('button', { name: 'Detalhes' })
    await userEvent.keyboard(' ')
    await expect(await screen.findByText(CUT_WORDS.prompt.web)).toBeVisible()
    delete player(canvasElement).dataset.expanded
    turn('upright')
    await waitFor(() =>
      expect(screen.queryByText(CUT_WORDS.prompt.web)).toBeNull(),
    )
  },
}

/** Paused, with every control it has, at the top while the page scrolls. The
 * page makes room for it, and nothing in it moves. */
export const Paused: Story = {
  play: async ({ canvasElement }) => {
    const row = await controls(canvasElement)
    // Under a mouse, play and the jumps are at the bar's left.
    await expect(names(player(canvasElement)).sort()).toEqual([
      'Avançar 10 segundos',
      choicesLabel,
      'Reproduzir',
      'Retroceder 10 segundos',
      'Silenciar',
      'Tela cheia',
    ])
    await expect(row).toHaveTextContent('T1E2 · Estação Norte')
    const picture = player(canvasElement).getBoundingClientRect()
    await expect(picture.width).toBe(document.documentElement.clientWidth)
    await expect(picture.top).toBe(0)
    const before = within(canvasElement).getByText('Antes do player')
    before.scrollIntoView({ block: 'start' })
    await expect(before.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      Math.floor(picture.bottom),
    )
    window.scrollTo({ top: 400, behavior: 'instant' })
    await expect(player(canvasElement).getBoundingClientRect().top).toBe(0)
  },
}

export const Playing: Story = {
  play: async ({ canvasElement }) => {
    await controls(canvasElement)
    const video = canvasElement.querySelector('video')!
    video.muted = true
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Reproduzir' }),
    )
    await waitFor(() => expect(video.currentTime).toBeGreaterThan(0))
    // Turned sideways and back, it is the same video, still playing.
    turn('sideways')
    await within(canvasElement).findByRole('button', { name: 'Voz' })
    turn('upright')
    await within(canvasElement).findByRole('button', { name: choicesLabel })
    await expect(canvasElement.querySelector('video')).toBe(video)
    await expect(video.paused).toBe(false)
  },
}

/** One button for the choices: each line says what is chosen, opens its panel,
 * and is where the way back returns. */
export const Choices: Story = {
  play: async ({ canvasElement }) => {
    await controls(canvasElement)
    const opener = within(canvasElement).getByRole('button', {
      name: choicesLabel,
    })
    await userEvent.click(opener)
    const lines = names(await sheet(choicesLabel))
    const order = ['Fechar', 'Qualidade', 'Voz', 'Legenda', 'Opções']
    await expect(lines).toHaveLength(order.length)
    await expect(order.filter((name, i) => lines[i]?.startsWith(name))).toEqual(
      order,
    )
    for (const name of ['Qualidade', 'Voz', 'Legenda', 'Opções']) {
      const line = within(await sheet(choicesLabel)).getByRole('button', {
        name: new RegExp(`^${name}`),
      })
      await userEvent.click(line)
      await userEvent.click(
        within(await sheet(name)).getByRole('button', {
          name: 'Voltar ao menu',
        }),
      )
      await expect(
        within(await sheet(choicesLabel)).getByRole('button', {
          name: new RegExp(`^${name}`),
        }),
      ).toHaveFocus()
    }
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(within(document.body).queryByRole('dialog')).toBeNull(),
    )
    await expect(opener).toHaveFocus()
  },
}
