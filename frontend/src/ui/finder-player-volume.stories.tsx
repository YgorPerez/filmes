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
    await expect(row.queryByRole('slider', { name: 'Volume' })).toBeNull()
  },
}

/** A browser that keeps the volume to itself, as an iPhone's: mute alone, in
 * a wide frame too. */
export const LevelOutOfReach: Story = {
  decorators: [width('w-[640px]')],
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
    await expect(row.queryByRole('slider', { name: 'Volume' })).toBeNull()
  },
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
  args: {
    advance: () => undefined,
    episode: { episodeId: 'tt9000601', season: 1, episode: 2, code: 'T1E2' },
    source: {
      url: clip,
      next: 1,
      sources: [1, 2, 3],
      nextEpisode: episode,
      seasonEpisodes: [{ ...episode, label: 'T1E3', current: false }],
    },
  },
  play: async ({ canvasElement }) => {
    const row = await bar(canvasElement)
    await row.findByRole('button', { name: 'Silenciar' })
    const frame = canvasElement
      .querySelector('[data-player]')!
      .getBoundingClientRect()
    const boxes = row
      .getAllByRole('button')
      .map((button) => button.getBoundingClientRect())
    await expect(boxes).toHaveLength(7)
    await waitFor(() => expect(frame.width).toBe(320))
    for (const box of boxes) {
      await expect(box.width).toBeGreaterThanOrEqual(44)
      await expect(box.left).toBeGreaterThanOrEqual(frame.left)
      await expect(box.right).toBeLessThanOrEqual(frame.right)
    }
  },
}
