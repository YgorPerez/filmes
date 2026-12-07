import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { TabBar } from './tab-bar'
import { dark, light } from './theme-decorators'

const HREFS = {
  today: '#hoje',
  explore: '#explorar',
  friends: '#amigos',
  you: '#voce',
}

const meta = {
  title: 'Design system/Tab bar',
  component: TabBar,
  args: { current: 'today', hrefs: HREFS },
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof TabBar>

export default meta

type Story = StoryObj<typeof meta>

/** Four places; the current one is marked for the screen reader too. */
export const Today: Story = {
  play: async ({ canvasElement }) => {
    const nav = within(canvasElement).getByRole('navigation', {
      name: 'Principal',
    })
    const links = within(nav).getAllByRole('link')
    await expect(links.map((l) => l.textContent)).toEqual([
      'Hoje',
      'Explorar',
      'Amigos',
      'Você',
    ])
    await expect(
      within(nav).getByRole('link', { name: 'Hoje' }),
    ).toHaveAttribute('aria-current', 'page')
  },
}

export const ExploreDark: Story = {
  args: { current: 'explore' },
  decorators: [dark],
}

/** A screen outside the four marks none. */
export const NoneCurrent: Story = { args: { current: undefined } }
