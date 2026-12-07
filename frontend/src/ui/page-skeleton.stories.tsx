// Each page's shape while it opens (#995), in the app shell as the router
// shows it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { OPENING, PageSkeleton } from './page-skeleton'
import { AppShell } from './shell'

const meta = {
  component: PageSkeleton,
  parameters: { layout: 'fullscreen' },
  render: (args) => (
    <AppShell
      owner={{
        name: 'Vera',
        person: 'vera',
        admin: false,
        email: 'vera@example.org',
      }}
      path="/"
      alert={null}
    >
      <PageSkeleton {...args} />
    </AppShell>
  ),
} satisfies Meta<typeof PageSkeleton>

export default meta

type Story = StoryObj<typeof meta>

/** The reader hears the page opening once; nothing on screen says it. */
export const Home: Story = {
  args: { shape: 'home' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('status').textContent).toBe(OPENING)
    await expect(
      canvasElement.querySelector('main[aria-busy="true"]'),
    ).not.toBeNull()
  },
}

export const List: Story = { args: { shape: 'list' } }

export const Grid: Story = { args: { shape: 'grid' } }

export const Film: Story = { args: { shape: 'film' } }

export const Person: Story = { args: { shape: 'person' } }

export const Stats: Story = { args: { shape: 'stats' } }

export const Text: Story = { args: { shape: 'text' } }
