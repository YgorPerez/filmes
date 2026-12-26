import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { SlimHeader } from './slim-header'

// The bar at the top with the brand and her face (#3674). What it covers clears it: the plays scroll to an anchor, and
// put an action bar on the page.

const meta = {
  title: 'Design system/SlimHeader',
  component: SlimHeader,
  parameters: { axe: true, layout: 'fullscreen' },
  args: {
    column: 'max-w-page',
    children: (
      <>
        <span className="text-title-s">Finder</span>
        <button type="button" className="min-h-11 px-3">
          Bruno
        </button>
      </>
    ),
  },
  render: (args) => (
    <div className="flex flex-col bg-canvas">
      <SlimHeader {...args} />
      <main className="flex flex-col gap-section p-gutter">
        <div
          className="sticky top-(--page-top,0px) bg-canvas"
          data-testid="tabs"
        >
          As abas de um título
        </div>
        <div className="h-[60rem]" />
        <a href="#parte" id="parte">
          Uma parte da página
        </a>
        <div className="h-[60rem]" />
      </main>
    </div>
  ),
} satisfies Meta<typeof SlimHeader>

export default meta
type Story = StoryObj<typeof meta>

const top = (piece: Element) => Math.round(piece.getBoundingClientRect().top)
const bottomOf = (piece: Element) =>
  Math.round(piece.getBoundingClientRect().bottom)
const isPhone = () => !window.matchMedia('(min-width: 900px)').matches

/** What sticks goes under it, and an anchor stops below it. */
export const Stays: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const bar = page.getByRole('banner')
    const part = page.getByRole('link', { name: 'Uma parte da página' })
    part.scrollIntoView({ block: 'start' })
    await waitFor(() => expect(top(bar)).toBe(0))
    await expect(top(page.getByTestId('tabs'))).toBe(bottomOf(bar))
    if (isPhone()) await expect(top(part)).toBe(bottomOf(bar))
    // Its own controls are in sight already: the page keeps its place.
    const before = window.scrollY
    page.getByRole('button', { name: 'Bruno' }).focus()
    await expect(window.scrollY).toBe(before)
    window.scrollTo(0, 0)
  },
}

/** Only on the phone, where the tabs' bar is at the foot. */
export const Phone: Story = {
  args: { phone: true },
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('header')!
    await expect(getComputedStyle(bar).display).toBe(
      isPhone() ? 'block' : 'none',
    )
    if (!isPhone())
      await expect(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--page-top',
        ),
      ).toBe('')
  },
}

/** A phone's page with an action bar has no bar at the top. */
export const UnderActionBar: Story = {
  render: (args) => (
    <div className="flex flex-col bg-canvas">
      <SlimHeader {...args} />
      <main className="p-gutter">
        <div data-action-bar="">Votar</div>
      </main>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const bar = canvasElement.querySelector('header')!
    await expect(getComputedStyle(bar).display).toBe(
      isPhone() ? 'none' : 'block',
    )
  },
}
