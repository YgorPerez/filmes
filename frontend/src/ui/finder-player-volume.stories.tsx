import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import FinderPlayer from './finder-player'
import { useWait } from './player-loading'
import clip from '../../e2e/fixture.webm?url'
import { profile, storyPlayer } from './player.fixture'
import { dark } from './ds/theme-decorators'
import { wholeBar } from './player-device.fixture'

// Volume in the bar (#3651): mute in every frame, and the level beside it where there is room and the browser lets the
// page set it. A touch screen's own layout is in `playback-controls.e2e.ts`.

function Player(props: Omit<ComponentProps<typeof FinderPlayer>, 'wait'>) {
  return <FinderPlayer {...props} wait={useWait()} />
}

const width = (className: string) => (Story: () => React.ReactNode) => (
  <div className={className}>
    <Story />
  </div>
)

const episode = {
  episode: 'tt9000602',
  season: 1,
  number: 3,
  code: 'T1E3',
  title: 'O Trem das Onze',
}

const meta = {
  title: 'Finder/Volume',
  component: Player,
  decorators: [dark],
  beforeEach: wholeBar,
  args: {
    film: 'story',
    player: storyPlayer,
    source: { url: clip, next: 1, sources: [1, 2, 3] },
    profile,
    details: { title: 'Vila Serena' },
  },
} satisfies Meta<typeof Player>
export default meta
type Story = StoryObj<typeof meta>

/** The bar, once the loading screen leaves. */
const bar = async (canvas: HTMLElement) =>
  within(
    await within(canvas).findByRole(
      'group',
      { name: 'Controles' },
      { timeout: 10_000 },
    ),
  )

const level = { name: 'Nível de volume' }

/** One tap mutes, and one tap brings back the level she had. */
export const Small: Story = {
  decorators: [width('max-w-[360px]')],
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    const video = canvasElement.querySelector('video')!
    video.volume = 0.6
    await userEvent.click(await row.findByRole('button', { name: 'Silenciar' }))
    await expect(video.muted).toBe(true)
    await userEvent.click(row.getByRole('button', { name: 'Ativar o som' }))
    await expect(video.muted).toBe(false)
    await expect(video.volume).toBeCloseTo(0.6, 2)
    await expect(row.queryByRole('slider', level)).toBeNull()
  },
}

/** The percentage shows while the level moves, by the bar or by the keys of
 * the player, and the screen reader hears it. */
export const Percent: Story = {
  decorators: [width('w-[700px]')],
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    const video = canvasElement.querySelector('video')!
    const slider = await row.findByRole('slider', level)
    const percent = () =>
      canvasElement.querySelector('[data-volume-percent]')?.textContent
    await expect(percent()).toBeUndefined()
    slider.focus()
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    await waitFor(() => expect(percent()).toBe('90%'))
    await expect(video.volume).toBeCloseTo(0.9, 2)
    await expect(slider).toHaveAttribute('aria-valuetext', '90%')
    await waitFor(() => expect(percent()).toBeUndefined(), { timeout: 3000 })
    canvasElement.querySelector<HTMLElement>('[data-player]')!.focus()
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() => expect(percent()).toMatch(/^8\d%$/))
    const said = percent()!
    await waitFor(() =>
      expect(
        within(canvasElement)
          .getAllByRole('status')
          .some((each) => each.textContent.includes(said)),
      ).toBe(true),
    )
  },
}

/** A browser that keeps the volume to itself, as an iPhone's: mute alone, in
 * a wide frame too. */
export const LevelOutOfReach: Story = {
  decorators: [width('w-[700px]')],
  beforeEach: () => {
    const own = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      'volume',
    )!
    Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
      configurable: true,
      get: () => 1,
      set() {
        // Refused in silence, as there.
      },
    })
    return () =>
      Object.defineProperty(HTMLMediaElement.prototype, 'volume', own)
  },
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    await expect(
      await row.findByRole('button', { name: 'Silenciar' }),
    ).toBeVisible()
    await expect(row.queryByRole('slider', level)).toBeNull()
  },
}

const playingEpisode = {
  advance: () => undefined,
  episode: { episodeId: 'tt9000601', season: 1, episode: 2, code: 'T1E2' },
  source: {
    url: clip,
    next: 1,
    sources: [1, 2, 3],
    nextEpisode: episode,
    seasonEpisodes: [{ ...episode, label: 'T1E3', current: false }],
  },
}

/** Every button of the bar, as wide as a finger and inside a frame of this
 * width. */
async function expectFits(canvas: HTMLElement, wide: number, buttons: number) {
  const row = await bar(canvas)
  await row.findByRole('button', { name: 'Silenciar' })
  const frame = canvas.querySelector('[data-player]')!
  await waitFor(() => expect(frame.getBoundingClientRect().width).toBe(wide))
  const { left, right } = frame.getBoundingClientRect()
  const boxes = row
    .getAllByRole('button')
    .map((button) => button.getBoundingClientRect())
  await expect(boxes).toHaveLength(buttons)
  for (const box of boxes) {
    await expect(box.width).toBeGreaterThanOrEqual(44)
    await expect(box.left).toBeGreaterThanOrEqual(left)
    await expect(box.right).toBeLessThanOrEqual(right)
  }
  return row
}

/** Every button of an episode's bar fits a 320 px phone (#3652, #3780). */
export const NarrowestPhone: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 320 }}>
        <Story />
      </div>
    ),
  ],
  args: playingEpisode,
  play: async ({ canvasElement }) => {
    await expectFits(canvasElement, 320, 7)
  },
}

/** An episode's card on a computer (#3753): the level leaves first, then
 * Velocidade, which Opções has too, and Tela cheia never leaves the frame. */
export const EpisodeCard: Story = {
  decorators: [
    (Story) => (
      <div data-card style={{ width: 612 }}>
        <Story />
      </div>
    ),
  ],
  args: playingEpisode,
  play: async ({ canvasElement }) => {
    const card = canvasElement.querySelector<HTMLElement>('[data-card]')!
    const speed = { name: 'Velocidade' }

    const row = await expectFits(canvasElement, 612, 11)
    await expect(row.getByRole('button', speed)).toBeVisible()
    await expect(row.queryByRole('slider', level)).toBeNull()

    card.style.width = '512px'
    await expectFits(canvasElement, 512, 10)
    await expect(row.queryByRole('button', speed)).toBeNull()

    card.style.width = '656px'
    await expectFits(canvasElement, 656, 11)
    await expect(row.getByRole('slider', level)).toBeVisible()
  },
}
