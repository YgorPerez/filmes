// `/u/<handle>/seguidores` and `/seguindo`: a list with names and days, an
// empty one, and the middle page of a long one.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FollowListScreen } from './follow-list'
import { FOLLOW_LIST } from './follow.copy'

const person = (handle: string, name: string, since: string) => ({
  handle,
  name,
  since,
})

const meta = {
  component: FollowListScreen,
  parameters: { layout: 'fullscreen' },
  args: {
    side: 'followers',
    handle: 'beto',
    name: 'Beto',
    list: {
      handle: 'beto',
      page: 1,
      total: 3,
      more: false,
      people: [
        person('ana', 'Ana', '2026-11-20'),
        person('caio', 'Caio Albuquerque de Medeiros', '2026-11-12'),
        person('dora', 'Dora', '2026-10-30'),
      ],
    },
  },
} satisfies Meta<typeof FollowListScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Followers: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: FOLLOW_LIST.followers.title('Beto') }),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Ana' })).toHaveAttribute(
      'href',
      '/u/ana',
    )
  },
}

export const FollowingNoOne: Story = {
  args: {
    side: 'following',
    list: { handle: 'beto', page: 1, total: 0, more: false, people: [] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(FOLLOW_LIST.following.empty('Beto')),
    ).toBeVisible()
  },
}

export const MiddlePage: Story = {
  args: {
    list: {
      handle: 'beto',
      page: 2,
      total: 120,
      more: true,
      people: [person('eva', 'Eva', '2026-09-01')],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: FOLLOW_LIST.older }),
    ).toHaveAttribute('href', '/u/beto/seguidores?pagina=3')
  },
}
