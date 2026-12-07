import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { SocialPage } from './social-page'

const meta = {
  title: 'Amigos/Social page',
  component: SocialPage,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  args: {
    title: 'Quem segue Ana',
    lead: '3 pessoas',
    back: { href: '/u/ana', label: 'Ana' },
    children: <p>O que a tela mostra.</p>,
  },
} satisfies Meta<typeof SocialPage>

export default meta

type Story = StoryObj<typeof meta>

/** One step down: the way back, then the title. */
export const WithBack: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Ana' })).toHaveAttribute(
      'href',
      '/u/ana',
    )
    await expect(
      page.getByRole('heading', { level: 1, name: 'Quem segue Ana' }),
    ).toBeVisible()
  },
}

/** While it loads: the reader hears it once. */
export const Busy: Story = {
  args: { busy: true, back: undefined },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('main')).toHaveAttribute(
      'aria-busy',
      'true',
    )
  },
}

export const Dark: Story = { decorators: [dark] }
