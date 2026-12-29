import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import FinderPlayer from './finder-player'
import { useWait } from './player-loading'
import clip from '../../e2e/fixture.webm?url'
import { preparingNote } from '@filmes/finder/preparation-words'
import { choicesLabel } from './player-choices'
import { profile, storyPlayer } from './player.fixture'
import { hold, turn } from './player-device.fixture'
import { dark } from './ds/theme-decorators'

// The shapes a panel takes (#3647): a window over its button under a mouse, the side of the picture on a phone held
// sideways, a sheet under it on an upright phone. Each story holds its device whatever the browser it runs in.

function Player(props: Omit<ComponentProps<typeof FinderPlayer>, 'wait'>) {
  return <FinderPlayer {...props} wait={useWait()} />
}

const meta = {
  title: 'Finder/Panel shapes',
  component: Player,
  decorators: [dark],
  args: {
    film: 'story',
    player: storyPlayer,
    source: { url: '/sem-video.mp4', next: 1, sources: [1, 2, 3] },
    profile,
    details: {
      title: 'Vila Serena',
      synopsis: 'Na cidade pequena, a chegada de uma família muda o verão.',
    },
  },
} satisfies Meta<typeof Player>
export default meta
type Story = StoryObj<typeof meta>

const button = (canvas: HTMLElement, name: string) =>
  within(canvas).getByRole('button', { name })
const panel = (name: string) =>
  within(document.body).findByRole('dialog', { name })
const box = (element: Element) => element.getBoundingClientRect()

async function open(canvas: HTMLElement, name: string) {
  const small = within(canvas).queryByRole('button', { name: choicesLabel })
  if (small) {
    // The small player's one button, and the line of the panel (#3654).
    await userEvent.click(small)
    const choices = await panel(choicesLabel)
    await userEvent.click(
      within(choices).getByRole('button', { name: (n) => n.startsWith(name) }),
    )
  } else await userEvent.click(button(canvas, name))
  const dialog = await panel(name)
  return {
    dialog,
    picture: canvas.querySelector('video')!,
    frame: canvas.querySelector('[data-player]')!,
  }
}

async function expectInside(inner: DOMRect, outer: DOMRect) {
  await expect(inner.left).toBeGreaterThanOrEqual(outer.left)
  await expect(inner.right).toBeLessThanOrEqual(outer.right)
  await expect(inner.top).toBeGreaterThanOrEqual(outer.top)
  await expect(inner.bottom).toBeLessThanOrEqual(outer.bottom)
}

/** On a computer: over the button that opened it, inside the frame. The
 * picture stays as it is. */
export const OverItsButton: Story = {
  beforeEach: hold('computer'),
  play: async ({ canvasElement }) => {
    const { dialog, picture, frame } = await open(canvasElement, 'Voz')
    await expectInside(box(dialog), box(frame))
    await expect(box(dialog).height).toBeLessThan(box(frame).height)
    await expect(dialog.scrollHeight).toBeGreaterThan(dialog.clientHeight)
    await expect(box(picture).width).toBeCloseTo(box(frame).width, 0)
    const opener = box(button(canvasElement, 'Voz'))
    const middle = (opener.left + opener.right) / 2
    await expect(box(dialog).left).toBeLessThanOrEqual(middle)
    await expect(box(dialog).right).toBeGreaterThanOrEqual(middle)
    // The choice in use has the focus, in sight.
    const choice = within(dialog).getByRole('radio', { checked: true })
    await expect(choice).toHaveFocus()
    await expectInside(box(choice), box(dialog))

    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    await expect(button(canvasElement, 'Voz')).toHaveFocus()
  },
}

/** Detalhes is at the top: its window opens under it, at the right. */
export const UnderATopButton: Story = {
  beforeEach: hold('computer'),
  play: async ({ canvasElement }) => {
    const { dialog, frame } = await open(canvasElement, 'Detalhes')
    await expectInside(box(dialog), box(frame))
    const middle = (box(frame).left + box(frame).right) / 2
    const opener = box(button(canvasElement, 'Detalhes'))
    await expect(opener.left).toBeGreaterThan(middle)
    await expect(box(dialog).right).toBeGreaterThanOrEqual(opener.left)
    await userEvent.click(button(dialog, 'Fechar'))
    await expect(button(canvasElement, 'Detalhes')).toHaveFocus()
  },
}

/** On a phone held sideways: beside the picture, which shrinks to fit. */
export const BesideThePicture: Story = {
  beforeEach: hold('sideways'),
  play: async ({ canvasElement }) => {
    const { dialog, picture, frame } = await open(canvasElement, 'Voz')
    await expect(box(dialog).right).toBeCloseTo(box(frame).right, 0)
    await expect(box(dialog).height).toBeCloseTo(box(frame).height, 0)
    await expect(box(picture).left).toBeCloseTo(box(frame).left, 0)
    await expect(box(picture).right).toBeCloseTo(box(dialog).left, 0)
    await expect(picture).toHaveStyle({ objectFit: 'contain' })
    await expect(
      within(dialog).getByRole('radio', { checked: true }),
    ).toHaveFocus()
    await userEvent.click(button(dialog, 'Fechar'))
    await expect(box(picture).width).toBeCloseTo(box(frame).width, 0)
    await expect(button(canvasElement, 'Voz')).toHaveFocus()
  },
}

/** What is said over the film stays on the film (#4669): the panel hides no word
 * of the longest one. */
export const SaidBesideThePanel: Story = {
  args: {
    source: { url: clip, next: 1, sources: [1] },
    player: {
      ...storyPlayer,
      pending: true,
      pick: {
        kind: 'quality',
        told: {
          changing: true,
          notice: preparingNote('playing'),
        },
      },
    },
  },
  beforeEach: hold('sideways'),
  play: async ({ canvasElement }) => {
    // It is said once the loading screen leaves.
    await within(canvasElement).findByRole(
      'group',
      { name: 'Controles' },
      { timeout: 5000 },
    )
    const said = await within(canvasElement).findByText(
      preparingNote('playing'),
    )
    const { dialog, frame } = await open(canvasElement, 'Voz')
    await expect(box(said).right).toBeLessThanOrEqual(box(dialog).left)
    await expectInside(box(said), box(frame))
  },
}

/** On an upright phone: a sheet under the picture. */
export const UnderThePicture: Story = {
  beforeEach: hold('upright'),
  decorators: [
    (Story) => (
      <div className="max-w-96">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const { dialog, picture } = await open(canvasElement, 'Voz')
    await expect(box(dialog).top).toBeGreaterThanOrEqual(
      Math.floor(box(picture).bottom),
    )
    await expect(box(dialog).bottom).toBeCloseTo(innerHeight, 0)
    await expect(
      within(dialog).getByRole('radio', { checked: true }),
    ).toHaveFocus()
  },
}

/** Turned with a panel open, the phone keeps the panel, the focus and the very
 * same video. */
export const Turned: Story = {
  beforeEach: hold('upright'),
  play: async ({ canvasElement }) => {
    const { dialog, picture } = await open(canvasElement, 'Voz')
    turn('sideways')
    await waitFor(() => expect(dialog).not.toBeInTheDocument())
    const side = await panel('Voz')
    await expect(box(picture).right).toBeCloseTo(box(side).left, 0)
    await expect(canvasElement.querySelector('video')).toBe(picture)
    await expect(
      within(side).getByRole('radio', { checked: true }),
    ).toHaveFocus()
  },
}

/** Legenda's pages in every shape: the open one stays through a turn, its way
 * back finds the line it came from, and Esc closes it (#3551). */
export const TurnedOnAPage: Story = {
  args: { source: { url: clip, next: 1, sources: [1] } },
  beforeEach: hold('computer'),
  play: async ({ canvasElement }) => {
    // Its subtitles come with the film, once the loading screen leaves.
    await within(canvasElement).findByRole(
      'group',
      { name: 'Controles' },
      { timeout: 10_000 },
    )
    canvasElement
      .querySelector('video')!
      .addTextTrack('subtitles', 'Português', 'pt-BR').mode = 'showing'
    const name = 'Legenda fora de tempo?'
    const { dialog } = await open(canvasElement, 'Legenda')
    await userEvent.click(
      await within(dialog).findByRole('button', {
        name: 'Legenda fora de tempo?',
      }),
    )
    for (const next of ['sideways', 'upright', 'computer'] as const) {
      const shape = { sideways: 'side', upright: 'sheet', computer: 'window' }
      turn(next)
      await waitFor(async () =>
        expect(await panel(name)).toHaveAttribute('data-shape', shape[next]),
      )
      const page = await panel(name)
      await expect(button(page, 'Adiantar a legenda 0,1 segundo')).toHaveFocus()
      await userEvent.click(button(page, 'Voltar ao menu'))
      const line = button(await panel('Legenda'), name)
      await expect(line).toHaveFocus()
      await userEvent.keyboard('{ArrowRight}')
      await panel(name)
    }
    await userEvent.keyboard('{Escape}')
    await waitFor(() =>
      expect(within(document.body).queryByRole('dialog')).toBeNull(),
    )
    await expect(button(canvasElement, 'Legenda')).toHaveFocus()
  },
}
