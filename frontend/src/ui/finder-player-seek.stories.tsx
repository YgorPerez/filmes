import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import film from '../../e2e/long.webm?url'
import { dark } from './ds/theme-decorators'
import FinderPlayer from './finder-player'
import { hold, wholeBar } from './player-device.fixture'
import { profile, storyPlayer } from './player.fixture'

// A drag on the player's bar (#3762), over a film of 42 minutes stopped at 15:37. A real mouse and a real finger are in
// `playback-controls.e2e.ts`.

const idle = () => undefined
const MARK = 937

const meta = {
  title: 'Finder/Web player/Seek bar',
  component: FinderPlayer,
  decorators: [dark],
  beforeEach: wholeBar,
  args: {
    film: 'story',
    player: storyPlayer,
    wait: { setCut: idle, show: idle, over: idle, leave: idle },
    source: { url: film, next: 1, sources: [1, 2, 3] },
    profile,
    details: { title: 'O Farol de Areia' },
  },
} satisfies Meta<typeof FinderPlayer>
export default meta
type Story = StoryObj<typeof meta>

/** What the page asked the device to vibrate, in one story. */
let buzzes: unknown[] = []
function hearBuzzes() {
  buzzes = []
  const own = Object.getOwnPropertyDescriptor(navigator, 'vibrate')
  Object.defineProperty(navigator, 'vibrate', {
    configurable: true,
    value: (pattern: unknown) => buzzes.push(pattern) > 0,
  })
  return () => {
    if (own) Object.defineProperty(navigator, 'vibrate', own)
    else Reflect.deleteProperty(navigator, 'vibrate')
  }
}

/** The bar with the film at the mark, and a pointer that goes to a second of
 * the film, some pixels beside it. */
async function atTheMark(canvas: HTMLElement, pointerType = 'mouse') {
  const slider = await within(canvas).findByRole(
    'slider',
    { name: 'Buscar' },
    { timeout: 10_000 },
  )
  const video = canvas.querySelector('video')!
  await waitFor(() => expect(video.duration).toBeGreaterThan(MARK), {
    timeout: 10_000,
  })
  video.currentTime = MARK
  await waitFor(() =>
    expect(Number(slider.getAttribute('aria-valuenow'))).toBe(MARK),
  )
  await waitFor(() => expect(video.seeking).toBe(false))
  const bar = slider.parentElement!
  const seeks: number[] = []
  video.addEventListener('seeking', () => seeks.push(video.currentTime))
  const x = (second: number, beside = 0) => {
    const { left, width } = bar.getBoundingClientRect()
    // In the middle of the second, or at the mark: away from where it turns.
    const time = second === MARK ? second : second + 0.5
    return left + (time / video.duration) * width + beside
  }
  const send = (
    type: string,
    clientX: number,
    buttons: number,
    // The browser's own mouse, the one pointer a page may capture here.
    pointerId = 1,
  ) => {
    const { top, height } = bar.getBoundingClientRect()
    bar.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId,
        pointerType,
        clientX,
        clientY: top + height / 2,
        buttons,
      }),
    )
  }
  let last = 0
  return {
    bar,
    slider,
    video,
    seeks,
    center: (element: Element) => {
      const { left, width } = element.getBoundingClientRect()
      return left + width / 2
    },
    x,
    press: (second: number, beside = 0) =>
      send('pointerdown', (last = x(second, beside)), 1),
    move: (second: number, beside = 0) =>
      send('pointermove', (last = x(second, beside)), 1),
    release: () => {
      send('pointerup', last, 0)
      send('lostpointercapture', last, 0)
    },
    /** Lets go at another place than the last move's. */
    releaseAt: (second: number, beside = 0) => {
      last = x(second, beside)
      send('pointerup', last, 0)
      send('lostpointercapture', last, 0)
    },
    /** Another finger that comes to the bar and leaves it. */
    otherFinger: () => {
      send('pointermove', x(2000), 1, 2)
      send('pointerout', x(2000), 0, 2)
    },
    cancel: () => {
      send('pointercancel', last, 0)
      send('lostpointercapture', last, 0)
    },
    mark: () => bar.querySelector('[data-seek-mark]'),
    says: (text: string | RegExp) =>
      waitFor(() =>
        expect(bar.querySelector('output')).toHaveTextContent(text),
      ),
  }
}

/** Nothing moved the film: a seek is asked for in the same moment. */
const stays = async (bar: Awaited<ReturnType<typeof atTheMark>>) => {
  await new Promise(requestAnimationFrame)
  await expect(bar.seeks).toEqual([])
}

/** The film stays while she drags and goes there once, when she lets go. The
 * mark is where she was. */
export const Dragging: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement)
    bar.press(MARK)
    for (const second of [900, 700, 500, 420]) bar.move(second)
    await bar.says('7:00 (−8:37)')
    await expect(bar.center(bar.mark()!)).toBeCloseTo(bar.x(MARK), 0)
    await expect(bar.center(bar.slider)).toBeCloseTo(bar.x(420), 0)
    const spoken = bar.slider.getAttribute('aria-valuetext')
    await expect(spoken).toBe('7 minutos de 42 minutos')
    await stays(bar)
    bar.release()
    await waitFor(() => expect(bar.video.currentTime).toBeCloseTo(420.5, 0))
    await expect(bar.seeks).toHaveLength(1)
    await waitFor(() => expect(bar.mark()).toBeNull())
    // Video.js's own words for the same place.
    await waitFor(() =>
      expect(bar.slider).toHaveAttribute('aria-valuetext', spoken),
    )
    bar.press(420)
    bar.move(63)
    await waitFor(() =>
      expect(bar.slider).toHaveAttribute(
        'aria-valuetext',
        '1 minuto e 3 segundos de 42 minutos',
      ),
    )
    bar.cancel()
  },
}

/** Where she lets go counts, also with no move there. */
export const LettingGo: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement)
    bar.press(MARK)
    bar.releaseAt(MARK, 10)
    await stays(bar)
    bar.press(MARK)
    bar.move(1500)
    bar.move(MARK)
    await bar.says(/^15:37$/)
    const to = MARK + (40 / bar.bar.clientWidth) * bar.video.duration
    bar.releaseAt(MARK, 40)
    await waitFor(() => expect(bar.video.currentTime).toBeCloseTo(to, 0))
    await expect(bar.seeks).toHaveLength(1)
  },
}

/** Another finger on the bar changes nothing of the drag. */
export const SecondFinger: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement, 'touch')
    bar.press(MARK)
    bar.move(420)
    await bar.says('7:00 (−8:37)')
    bar.otherFinger()
    await new Promise(requestAnimationFrame)
    await bar.says('7:00 (−8:37)')
    await expect(bar.bar).toHaveAttribute('data-pointing')
    bar.cancel()
    await waitFor(() => expect(bar.bar).not.toHaveAttribute('data-pointing'))
  },
}

/** The file opens again under the finger, as after a failure: the drag was of
 * the film that went away, and letting go does not move the one that came. */
export const OpenedAgain: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement)
    bar.press(MARK)
    bar.move(420)
    await bar.says('7:00 (−8:37)')
    bar.video.load()
    await waitFor(() => expect(bar.mark()).toBeNull())
    await waitFor(() => expect(bar.video.duration).toBeGreaterThan(MARK), {
      timeout: 10_000,
    })
    await waitFor(() => expect(bar.slider).not.toHaveAttribute('aria-disabled'))
    bar.move(500)
    await expect(bar.mark()).toBeNull()
    bar.release()
    await stays(bar)
  },
}

/** Back at the mark the thumb holds, the device vibrates once, and letting go
 * there does not seek. */
export const Holding: Story = {
  beforeEach: hearBuzzes,
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement, 'touch')
    bar.press(MARK)
    bar.move(1500)
    await bar.says('25:00 (+9:23)')
    await expect(buzzes).toEqual([])
    bar.move(MARK, 6)
    bar.move(MARK, -5)
    await bar.says(/^15:37$/)
    await expect(bar.center(bar.slider)).toBeCloseTo(bar.x(MARK), 0)
    await expect(buzzes).toHaveLength(1)
    bar.release()
    await waitFor(() => expect(bar.mark()).toBeNull())
    await stays(bar)
  },
}

/** She takes the thumb, moves a little and lets go: the film stays, and
 * nothing vibrates. Farther, the thumb follows the finger. */
export const SmallSlip: Story = {
  beforeEach: hearBuzzes,
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement, 'touch')
    bar.press(MARK)
    bar.move(MARK, 6)
    await bar.says(/^15:37$/)
    await expect(bar.center(bar.slider)).toBeCloseTo(bar.x(MARK), 0)
    bar.release()
    await waitFor(() => expect(bar.mark()).toBeNull())
    await stays(bar)
    await expect(buzzes).toEqual([])
    bar.press(MARK)
    bar.move(MARK, 6)
    bar.move(MARK, 20)
    await waitFor(() =>
      expect(bar.center(bar.slider)).toBeCloseTo(bar.x(MARK, 20), 0),
    )
    bar.release()
    await waitFor(() => expect(bar.seeks).toHaveLength(1))
  },
}

/** A click goes there, however near the mark, and with a hand that shakes. */
export const Clicking: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement)
    const to = MARK + (5 / bar.bar.clientWidth) * bar.video.duration
    bar.press(MARK, 3)
    bar.move(MARK, 5)
    bar.release()
    await waitFor(() => expect(bar.video.currentTime).toBeCloseTo(to, 0))
    await expect(bar.seeks).toHaveLength(1)
  },
}

/** A drag the browser takes away does not seek, and the next one works. */
export const Cancelled: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement, 'touch')
    bar.press(MARK)
    bar.move(300)
    await bar.says(/−/)
    bar.cancel()
    await waitFor(() => expect(bar.mark()).toBeNull())
    await stays(bar)
    bar.press(MARK)
    bar.move(300)
    bar.release()
    await waitFor(() => expect(bar.video.currentTime).toBeCloseTo(300.5, 0))
  },
}

const insideAtBothEnds: Story['play'] = async ({ canvasElement }) => {
  const bar = await atTheMark(canvasElement, 'touch')
  const frame = canvasElement
    .querySelector('[data-player]')!
    .getBoundingClientRect()
  bar.press(MARK)
  for (const [second, text] of [
    [0, '0:00 (−15:37)'],
    [2520, '42:00 (+26:23)'],
  ] as const) {
    bar.move(second, second ? 200 : -200)
    await bar.says(text)
    const said = bar.bar.querySelector('output')!.getBoundingClientRect()
    await expect(said.left).toBeGreaterThanOrEqual(frame.left)
    await expect(said.right).toBeLessThanOrEqual(frame.right)
    await expect(said.height).toBeLessThan(30)
  }
  bar.move(600)
  await bar.says('10:00 (−5:37)')
  // Nothing of the middle is over the text.
  const middle = canvasElement.querySelector('[data-controls-middle]')!
  await waitFor(() => expect(middle).not.toBeVisible())
  bar.cancel()
  await waitFor(() =>
    expect(getComputedStyle(middle).visibility).toBe('visible'),
  )
}

/** The text stays inside the picture at both ends. */
export const Ends: Story = { play: insideAtBothEnds }

export const SmallPlayer: Story = {
  beforeEach: hold('upright'),
  play: insideAtBothEnds,
}

/** The keys go there at once, as before the drag had a mark. */
export const Keys: Story = {
  play: async ({ canvasElement }) => {
    const bar = await atTheMark(canvasElement)
    bar.slider.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'PageUp', bubbles: true }),
    )
    await waitFor(() => expect(bar.video.currentTime).toBe(MARK + 10))
    await expect(bar.mark()).toBeNull()
  },
}
