// "Em N Listas" and "Nos Favoritos de" (#1174): the Listas with the way to
// all of them and the tabs opening on Amigos; nobody she follows, so the
// tabs open on Todos; and a film in no Lista and nobody's Favoritos.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FilmSocial } from './film-social'
import {
  FILM_SOCIAL_NONE,
  FILM_SOCIAL_SAMPLE,
  FILM_SOCIAL_STRANGERS,
} from './film-social.fixture'

const meta = {
  component: FilmSocial,
  parameters: { tapTargets: true },
  args: { social: FILM_SOCIAL_SAMPLE },
  decorators: [
    (Story) => (
      <div className="flex max-w-[720px] flex-col gap-8 bg-canvas p-4 font-ui text-fg">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FilmSocial>

export default meta

type Story = StoryObj<typeof meta>

export const ListsAndFriends: Story = {
  play: async ({ canvasElement }) => {
    const block = within(canvasElement)
    await expect(
      block.getByRole('heading', { name: 'Em 7 Listas' }),
    ).toBeVisible()
    await expect(
      block.getByRole('link', { name: 'Ver as 7 Listas' }),
    ).toHaveAttribute('href', '/filme/tt9000101/listas')
    await expect(block.getByRole('radio', { name: 'Amigos' })).toBeChecked()
    await expect(block.queryByRole('link', { name: 'Dani' })).toBeNull()
    await userEvent.click(block.getByText('Todos'))
    await expect(block.getByRole('link', { name: 'Dani' })).toBeVisible()
    await expect(block.getByText('e mais 1 pessoa')).toBeVisible()
  },
}

export const NobodySheFollows: Story = {
  args: { social: FILM_SOCIAL_STRANGERS },
  play: async ({ canvasElement }) => {
    const block = within(canvasElement)
    await expect(block.getByRole('radio', { name: 'Todos' })).toBeChecked()
    await expect(block.getByRole('link', { name: 'Caio' })).toBeVisible()
    await expect(block.queryByRole('link', { name: /Ver as/ })).toBeNull()
    await userEvent.click(block.getByText('Amigos'))
    await expect(
      block.getByText('Ninguém que você segue tem este filme nos Favoritos.'),
    ).toBeVisible()
  },
}

export const Nothing: Story = {
  args: { social: FILM_SOCIAL_NONE },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('heading')).toBeNull()
  },
}
