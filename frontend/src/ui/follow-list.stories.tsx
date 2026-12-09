// `/u/<handle>/seguidores` and `/seguindo`: a list with names and days, an
// empty one, and a long one that asks for its next page (#895).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FollowListScreen, FollowListSkeleton } from './follow-list'
import { dark } from './ds/theme-decorators'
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
    await expect(page.getByRole('link', { name: /^Ana/ })).toHaveAttribute(
      'href',
      '/u/ana',
    )
  },
}

export const FollowingNoOne: Story = {
  args: {
    side: 'following',
    list: { total: 0, more: false, people: [] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(FOLLOW_LIST.following.empty('Beto')),
    ).toBeVisible()
    // Another's list has no people search, and leads back to her Perfil.
    await expect(within(canvasElement).queryByRole('search')).toBeNull()
    await expect(
      within(canvasElement).getByRole('link', { name: 'Perfil de Beto' }),
    ).toHaveAttribute('href', '/u/beto')
  },
}

/** Her own empty Seguindo (#1039): said to her, with the people search. */
export const OwnFollowingNoOne: Story = {
  args: {
    side: 'following',
    own: true,
    list: { total: 0, more: false, people: [] },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(FOLLOW_LIST.own.following.empty)).toBeVisible()
    await expect(page.getByRole('search')).toHaveAttribute('action', '/feed')
    await expect(
      page.getByRole('heading', { level: 1, name: 'Quem você segue' }),
    ).toBeVisible()
  },
}

export const LongList: Story = {
  args: {
    list: {
      total: 120,
      more: true,
      people: [person('eva', 'Eva', '2026-09-01')],
    },
    more: { more: fn(), loading: false, failed: false },
  },
  play: async ({ canvasElement, args }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', {
        name: FOLLOW_LIST.pages.more,
      }),
    )
    await expect(args.more?.more).toHaveBeenCalled()
  },
}

/** While it loads: the screen's own shape, no spinner. */
export const Loading: Story = {
  render: () => <FollowListSkeleton />,
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy]')).toBeTruthy()
  },
}

export const Dark: Story = { decorators: [dark] }
