import type { Meta, StoryObj } from '@storybook/react-vite'
import type { ComponentProps } from 'react'
import { expect, fn, userEvent, waitFor, within } from 'storybook/test'
import clip from '../../e2e/fixture.webm?url'
import { dark } from './ds/theme-decorators'
import FinderPlayer from './finder-player'
import { hold } from './player-device.fixture'
import { useWait } from './player-loading'
import { profile, storyPlayer } from './player.fixture'
import { WholePlayer } from './whole-player'

// The player over the whole screen where the browser refuses it (#3779): it fills the page, and asks for the one tap the
// browser wants. And the low picture of a phone held sideways, whose controls keep clear of each other.

function Player({
  width,
  ...props
}: Omit<ComponentProps<typeof FinderPlayer>, 'wait'> & { width?: number }) {
  const wait = useWait()
  return (
    <div style={{ width }}>
      <WholePlayer plays={() => true} covered={wait.panel !== undefined}>
        <FinderPlayer {...props} wait={wait} />
      </WholePlayer>
    </div>
  )
}

const TURNED = '(pointer: coarse) and (orientation: landscape)'
let turning: EventTarget & { matches: boolean }

/** A phone held sideways, which `turning` tells of, and a browser that
 * refuses full screen. */
function refusing() {
  const letGo = hold('sideways')()
  const held = window.matchMedia
  turning = Object.assign(new EventTarget(), { matches: false })
  window.matchMedia = (query) =>
    query === TURNED ? (turning as MediaQueryList) : held.call(window, query)
  const own = Object.getOwnPropertyDescriptor(
    Element.prototype,
    'requestFullscreen',
  )!
  Element.prototype.requestFullscreen = fn(() =>
    Promise.reject(new TypeError('Permissions check failed')),
  )
  return () => {
    Object.defineProperty(Element.prototype, 'requestFullscreen', own)
    letGo()
  }
}

const meta = {
  title: 'Finder/Whole player',
  component: Player,
  decorators: [dark],
  beforeEach: refusing,
  args: {
    film: 'story',
    player: storyPlayer,
    source: { url: clip, next: 1, sources: [1] },
    profile,
    details: { title: 'O Farol de Areia' },
  },
} satisfies Meta<typeof Player>
export default meta
type Story = StoryObj<typeof meta>

const overlap = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** What the button `name` is over, of every other one. */
function under(canvas: HTMLElement, name: string) {
  const buttons = within(canvas).getAllByRole('button')
  const named = (button: HTMLElement) =>
    button.getAttribute('aria-label') ?? button.textContent
  const at = buttons.find((button) => named(button) === name)!
  return buttons
    .filter((button) => button !== at)
    .filter((button) =>
      overlap(at.getBoundingClientRect(), button.getBoundingClientRect()),
    )
    .map(named)
}

const PILL = 'Toque para tela cheia'

async function turnRefused(canvas: HTMLElement) {
  await within(canvas).findByRole(
    'button',
    { name: 'Tela cheia' },
    { timeout: 10_000 },
  )
  turning.matches = true
  turning.dispatchEvent(new Event('change'))
  await within(canvas).findByRole('button', { name: PILL })
  const frame = canvas.querySelector('[data-player]')!
  await waitFor(() => {
    const { x, y, width, height } = frame.getBoundingClientRect()
    return expect([x, y, width, height]).toEqual([
      0,
      0,
      innerWidth,
      innerHeight,
    ])
  })
}

export const RefusedWhileLoading: Story = {
  args: { source: undefined },
  play: async ({ canvasElement }) => {
    await turnRefused(canvasElement)
    await expect(under(canvasElement, PILL)).toEqual([])
    // Clear of the title in the middle too.
    const canvas = within(canvasElement)
    await expect(
      overlap(
        canvas.getByRole('button', { name: PILL }).getBoundingClientRect(),
        canvas.getByText('O Farol de Areia').getBoundingClientRect(),
      ),
    ).toBe(false)
    // Refused again, it fills the page as before and asks no more.
    await userEvent.click(canvas.getByRole('button', { name: PILL }))
    await waitFor(() =>
      expect(canvas.queryByRole('button', { name: PILL })).toBeNull(),
    )
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-expanded]')).not.toBeNull(),
    )
  },
}

export const RefusedOverTheFilm: Story = {
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole('group', { name: 'Controles' })
    await turnRefused(canvasElement)
    await expect(under(canvasElement, PILL)).toEqual([])
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Voltar' }),
    )
    await waitFor(() =>
      expect(canvasElement.querySelector('[data-expanded]')).toBeNull(),
    )
    await waitFor(() =>
      expect(
        within(canvasElement).queryByRole('button', { name: PILL }),
      ).toBeNull(),
    )
  },
}

/** A phone 260 to 280 px high, sideways, with the browser's bars. */
const low = (width: number): Story => ({
  args: { width },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await canvas.findByRole('group', { name: 'Controles' })
    const box = (part: string) =>
      canvasElement
        .querySelector(`[data-controls-${part}]`)!
        .getBoundingClientRect()
    await expect(
      canvas.getByRole('button', { name: 'Reproduzir' }),
    ).toBeVisible()
    await expect(box('middle').bottom).toBeLessThanOrEqual(box('bottom').top)
    for (const name of ['Voltar', 'Detalhes', 'Fechar o player'])
      await expect(under(canvasElement, name)).toEqual([])
  },
})
export const LowPicture = low(313)
export const LowestPicture = low(277)
