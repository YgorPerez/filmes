import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { CUT_WORDS } from '@filmes/finder/cut-game'
import { pickTold } from '@filmes/finder/player-pick'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import clip from '../../e2e/fixture.webm?url'
import { dark } from './ds/theme-decorators'
import FinderPlayer from './finder-player'
import { choicesLabel } from './player-choices'
import { hold, turn } from './player-device.fixture'
import { useWait } from './player-loading'
import { Searching } from './player-loading-screen'
import { useUpright } from './player-panel-shape'
import { RefusedOverFilm } from './player-failure'
import { profile, storyPlayer } from './player.fixture'
import { StuckPlayer } from './stuck-player'

// The small player of an upright phone (#3654): at the top of the page while it scrolls, with play, the two jumps, the
// bar, mute, one button for the choices and full screen, the way back and the × (#3780). The page around it is `playback-layout.e2e.ts`'.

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

function Search(props: Omit<ComponentProps<typeof Searching>, 'wait'>) {
  return <Searching {...props} wait={useWait()} />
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
      'Voltar',
      'Fechar o player',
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

/** A change of source that failed, over the film with the most ways on it has
 * (#3777): whole in the narrowest phone's picture, clear of Voltar and the ×. */
export const RefusedSwitch: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 360 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    refused: (
      <RefusedOverFilm
        player={storyPlayer}
        failure={{
          mediaFailed: false,
          actions: ['settings', 'retry'],
          message:
            'Nenhuma fonte deste episódio combina com o áudio, a qualidade e a reprodução do perfil.',
        }}
        household="casa-do-bruno"
        episode="T1E2"
        gone={() => undefined}
      />
    ),
  },
  play: async ({ canvasElement }) => {
    await controls(canvasElement)
    const inside = within(player(canvasElement))
    const box = (element: Element) => element.getBoundingClientRect()
    const said = inside.getByRole('alert')
    const notice = box(said.closest('[data-refused]')!)
    await expect(notice.bottom).toBeLessThanOrEqual(
      box(player(canvasElement)).bottom,
    )
    await expect(notice.left).toBeGreaterThanOrEqual(
      box(inside.getByRole('button', { name: 'Voltar' })).right,
    )
    await expect(notice.right).toBeLessThanOrEqual(
      box(inside.getByRole('button', { name: 'Fechar o player' })).left,
    )
    for (const way of [
      inside.getByRole('link', { name: 'Você › Reprodução' }),
      inside.getByRole('button', { name: 'Tentar novamente' }),
    ])
      await expect(box(way).height).toBeGreaterThanOrEqual(44)
  },
}

/** The ways out of a slow search are at the left of the bottom row, in the
 * narrowest phone too, and nothing is over anything else (#3780). */
const slow = (width: number): Story => ({
  decorators: [
    (Story) => (
      <div style={{ width }}>
        <Story />
      </div>
    ),
  ],
  args: {
    source: undefined,
    player: {
      ...storyPlayer,
      pending: true,
      recovering:
        'Procurando em 6 fontes em alemão ao mesmo tempo · 1 descartada',
      watchAnotherLanguage: () => undefined,
      source: { url: '', next: 1, sources: [1, 2] },
    },
  },
  render: (args) => <Search {...args} />,
  play: async ({ canvasElement }) => {
    const frame = player(canvasElement)
    const picture = frame.getBoundingClientRect()
    await expect(picture.width).toBe(width)
    const boxes = [
      ...within(frame).getAllByRole('button'),
      within(frame).getByText('T1E2 · Plataforma 2'),
      within(frame).getByRole('status'),
    ].map((element) => ({
      name: element.getAttribute('aria-label') ?? element.textContent,
      box: element.getBoundingClientRect(),
    }))
    await expect(boxes).toHaveLength(9)
    const together = boxes.flatMap(({ name, box: a }, i) =>
      boxes
        .slice(i + 1)
        .filter(
          ({ box: b }) =>
            a.left < b.right &&
            b.left < a.right &&
            a.top < b.bottom &&
            b.top < a.bottom,
        )
        .map((other) => [name, other.name]),
    )
    await expect(together).toEqual([])
    const foot = boxes.slice(2, 7)
    for (const { box } of foot) {
      await expect(box.bottom).toBeCloseTo(picture.bottom, 0)
      await expect(box.width).toBeGreaterThanOrEqual(44)
      await expect(box.height).toBeCloseTo(44, 0)
    }
    await expect(foot[0]!.box.left).toBeGreaterThanOrEqual(picture.left)
    await expect(foot.at(-1)!.box.right).toBeLessThanOrEqual(picture.right)
  },
})
export const SlowSearch = slow(360)
export const SlowSearchNarrowest = slow(320)

/** Paused, with every control it has, at the top while the page scrolls. The
 * page makes room for it, and nothing in it moves. */
export const Paused: Story = {
  play: async ({ canvasElement }) => {
    const row = await controls(canvasElement)
    // Under a mouse, play and the jumps are at the bar's left.
    await expect(names(player(canvasElement)).sort()).toEqual([
      'Avançar 10 segundos',
      'Fechar o player',
      choicesLabel,
      'Reproduzir',
      'Retroceder 10 segundos',
      'Silenciar',
      'Tela cheia',
      'Voltar',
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

/** A pick whose file still opens (#3914): the mark is on the one button, the
 * notice over the film, and the sheet's line says what she asked for. */
export const Changing: Story = {
  args: {
    player: {
      ...storyPlayer,
      pending: true,
      pick: {
        kind: 'quality',
        told: pickTold(
          { kind: 'quality', asked: { quality: 1080 }, playing: {} },
          'asked',
        ),
      },
    },
  },
  play: async ({ canvasElement }) => {
    await controls(canvasElement)
    const inside = within(player(canvasElement))
    const opener = inside.getByRole('button', {
      name: choicesLabel + ', mudando',
    })
    await expect(opener.querySelector('[data-changing]')).toBeVisible()
    await expect(await inside.findByText('Mudando para 1080p…')).toBeVisible()
    await userEvent.click(opener)
    await expect(
      within(await sheet(choicesLabel)).getByRole('button', {
        name: /^Qualidade.*1080p/,
      }),
    ).toBeVisible()
    await userEvent.keyboard('{Escape}')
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
