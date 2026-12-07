import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PageHeader } from './page-header'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Page header',
  component: PageHeader,
  args: {
    title: 'Lançamentos',
    lead: 'Nos cinemas e estreando nos próximos três meses.',
    back: { href: '#explorar', label: 'Explorar' },
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof PageHeader>

export default meta

type Story = StoryObj<typeof meta>

/** The way back leads to the tab's landing; the title is the page's one
 * heading. */
export const WithBack: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Explorar' })).toHaveAttribute(
      'href',
      '#explorar',
    )
    await expect(
      page.getByRole('heading', { level: 1, name: 'Lançamentos' }),
    ).toBeVisible()
  },
}

export const Dark: Story = { decorators: [dark] }

/** A long name, with a count beside it. */
export const LongTitle: Story = {
  args: {
    title: 'Apichatpong Weerasethakul',
    lead: undefined,
    aside: <span className="text-caption text-fg-2">12 filmes</span>,
  },
}
