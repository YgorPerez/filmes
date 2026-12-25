import type { Meta, StoryObj } from '@storybook/react-vite'
import {
  expect,
  fireEvent,
  fn,
  userEvent,
  waitFor,
  within,
} from 'storybook/test'
import poster from '../fixture-posters/tt9000101.svg?url'
import PosterView from './poster-view'
import { dark, light } from './theme-decorators'

// The poster over the whole screen (#3495): what a finger, a mouse and the keys do to it. How it opens from the title
// page, and gives the focus back, is in `film-head.stories.tsx`.

const meta = {
  title: 'Design system/Poster view',
  component: PosterView,
  parameters: { axe: true, tapTargets: true },
  args: { title: 'O Farol de Areia', src: poster, onClose: fn() },
  decorators: [dark],
} satisfies Meta<typeof PosterView>
export default meta
type Story = StoryObj<typeof meta>

/** The open poster: what takes the gestures, and the picture itself. */
async function opened() {
  const dialog = await within(document.body).findByRole('dialog', {
    name: 'Pôster de O Farol de Areia',
  })
  await waitFor(() => expect(dialog).toBeVisible())
  const stage = within(dialog).getByRole('img', {
    name: 'Pôster de O Farol de Areia',
  })
  const picture = stage.querySelector('img')!
  await waitFor(() => expect(stage).toHaveFocus())
  await waitFor(() =>
    expect(picture.getBoundingClientRect().width).toBeTruthy(),
  )
  return { dialog, stage, picture }
}

const widthOf = (picture: Element) => picture.getBoundingClientRect().width

/** Waits until the picture is `times` the size it opened at. */
const grown = (picture: Element, whole: number, times: number) =>
  waitFor(() => expect(widthOf(picture) / whole).toBeCloseTo(times, 3))

const middleOf = (picture: Element) => {
  const { left, top, width, height } = picture.getBoundingClientRect()
  return { clientX: left + width / 2, clientY: top + height / 2 }
}

/** The whole poster fits the screen, in the middle of it. */
export const Whole: Story = {
  play: async () => {
    const { stage, picture } = await opened()
    const [room, box] = [stage, picture].map((el) => el.getBoundingClientRect())
    await expect(box!.width).toBeLessThanOrEqual(room!.width)
    await expect(box!.height).toBeLessThanOrEqual(room!.height)
    await waitFor(() => {
      const { clientX, clientY } = middleOf(picture)
      return expect(
        Math.hypot(clientX - room!.width / 2, clientY - room!.height / 2),
      ).toBeLessThan(2)
    })
  },
}

export const WholeLight: Story = { decorators: [light] }

/** + and − bring it closer and back, the arrows move it, 0 shows it whole. */
export const Keys: Story = {
  play: async () => {
    const { picture } = await opened()
    const whole = widthOf(picture)
    await userEvent.keyboard('+')
    await grown(picture, whole, 1.5)
    await userEvent.keyboard('+')
    await grown(picture, whole, 2)
    const { top } = picture.getBoundingClientRect()
    await userEvent.keyboard('{ArrowDown}')
    await waitFor(() =>
      expect(picture.getBoundingClientRect().top).toBeLessThan(top),
    )
    await userEvent.keyboard('-')
    await grown(picture, whole, 1.5)
    await userEvent.keyboard('0')
    await grown(picture, whole, 1)
  },
}

/** Two clicks bring it closer, and the wheel closer and back. */
export const Mouse: Story = {
  play: async () => {
    const { picture } = await opened()
    const whole = widthOf(picture)
    await userEvent.dblClick(picture)
    await grown(picture, whole, 2)
    await fireEvent.wheel(picture, { deltaY: -100, ...middleOf(picture) })
    await grown(picture, whole, 2.5)
    await fireEvent.wheel(picture, { deltaY: 300, ...middleOf(picture) })
    await grown(picture, whole, 1)
  },
}

/** Fingers on the picture, each so many pixels to the side of its middle. */
function touch(picture: Element, type: string, sides: readonly number[]) {
  const { clientX, clientY } = middleOf(picture)
  const touches = sides.map(
    (side, identifier) =>
      new Touch({
        identifier,
        target: picture,
        clientX: clientX + side,
        clientY,
        pageX: clientX + side,
        pageY: clientY,
      }),
  )
  return fireEvent(
    picture,
    new TouchEvent(type, { bubbles: true, cancelable: true, touches }),
  )
}

/** Two fingers that part. */
export const Pinch: Story = {
  play: async () => {
    const { picture } = await opened()
    const whole = widthOf(picture)
    await touch(picture, 'touchstart', [-40, 40])
    await touch(picture, 'touchmove', [-80, 80])
    await touch(picture, 'touchend', [])
    await grown(picture, whole, 2)
  },
}

/** The device of who asked for less motion. */
function lessMotion() {
  const asked = window.matchMedia
  window.matchMedia = (query) =>
    query.includes('prefers-reduced-motion')
      ? Object.assign(new EventTarget(), { matches: true } as MediaQueryList)
      : asked.call(window, query)
  return () => {
    window.matchMedia = asked
  }
}

/** Two taps bring it closer. The `dblclick` a phone may send after them does
 * not take it back, even where nothing is animated. */
export const DoubleTap: Story = {
  beforeEach: lessMotion,
  play: async () => {
    const { picture } = await opened()
    const whole = widthOf(picture)
    await touch(picture, 'touchstart', [0])
    await touch(picture, 'touchend', [])
    await touch(picture, 'touchstart', [0])
    await touch(picture, 'touchend', [])
    await grown(picture, whole, 2)
    await userEvent.pointer({ keys: '[TouchA]', target: picture })
    await fireEvent.dblClick(picture, middleOf(picture))
    await expect(widthOf(picture) / whole).toBeCloseTo(2, 3)
  },
}

/** Who asked for less motion sees the size change at once. */
export const LessMotion: Story = {
  beforeEach: lessMotion,
  play: async () => {
    const { picture } = await opened()
    const whole = widthOf(picture)
    await fireEvent.dblClick(picture, middleOf(picture))
    await expect(widthOf(picture) / whole).toBeCloseTo(2, 1)
    await fireEvent.keyDown(picture, { key: '0' })
    await expect(widthOf(picture) / whole).toBeCloseTo(1, 1)
  },
}

/** Fechar, Esc and a press around the poster close it; one on it does not. */
export const Closes: Story = {
  play: async ({ args }) => {
    const { dialog, stage, picture } = await opened()
    await fireEvent.click(picture)
    await expect(args.onClose).not.toHaveBeenCalled()
    await fireEvent.click(stage)
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Fechar' }),
    )
    await expect(args.onClose).toHaveBeenCalledTimes(2)
    await fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await expect(args.onClose).toHaveBeenCalledTimes(3)
  },
}
