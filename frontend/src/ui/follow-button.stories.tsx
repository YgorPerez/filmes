// The follow button on another's Perfil: before she follows, once she
// does (with the note the POST brings back), and a failed POST.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FollowButton } from './follow-button'
import { FOLLOW } from './follow.copy'

const meta = {
  component: FollowButton,
  args: { handle: 'beto', name: 'Beto', following: false },
} satisfies Meta<typeof FollowButton>

export default meta

type Story = StoryObj<typeof meta>

const actionOf = (button: HTMLElement) =>
  button.closest('form')?.querySelector<HTMLInputElement>('input[name="acao"]')
    ?.value

export const NotFollowing: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: FOLLOW.follow }),
    ).toBeVisible()
    const button = within(canvasElement).getByRole('button', {
      name: FOLLOW.follow,
    })
    const form = button.closest('form')
    await expect(form?.getAttribute('action')).toBe('/u/beto/seguir')
    await expect(form?.getAttribute('aria-label')).toBe('Seguir Beto')
    await expect(actionOf(button)).toBe('seguir')
  },
}

/** Right after Deixar de seguir, the answer sits over Seguir (#1044). */
export const JustUnfollowed: Story = {
  args: { notice: 'deixou' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('status').textContent).toBe(
      'Você deixou de seguir Beto.',
    )
    await expect(
      page.getByRole('button', { name: FOLLOW.follow }),
    ).toBeVisible()
  },
}

export const JustFollowed: Story = {
  args: { following: true, notice: 'seguindo' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    // One confirmation, not the answer and the state line both (#929).
    await expect(page.getByRole('status')).toHaveTextContent(
      FOLLOW.notices.seguindo('Beto'),
    )
    await expect(page.queryByText(FOLLOW.youFollow('Beto'))).toBeNull()
    await expect(
      page.getByRole('button', { name: FOLLOW.unfollow }),
    ).toBeVisible()
    await expect(page.getByRole('status').textContent).toMatch(
      /^Você segue Beto\. .*seu Feed/,
    )
    await expect(page.getAllByText(/Você segue Beto\./)).toHaveLength(1)
    await expect(
      actionOf(page.getByRole('button', { name: FOLLOW.unfollow })),
    ).toBe('deixar')
  },
}

export const Following: Story = {
  args: { following: true },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(FOLLOW.youFollow('Beto'))).toBeVisible()
    await expect(page.queryByRole('status')).toBeNull()
    await expect(
      page.getByRole('button', { name: FOLLOW.unfollow }),
    ).toBeVisible()
  },
}

export const Failed: Story = {
  args: { notice: 'falha' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toBeVisible()
    await expect(within(canvasElement).getByRole('alert').textContent).toMatch(
      /Não deu/,
    )
  },
}
