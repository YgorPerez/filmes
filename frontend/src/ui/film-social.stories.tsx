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
    // Each Lista is a row to its page, with whose it is.
    const rows = within(
      block.getByRole('list', { name: 'Em 7 Listas' }),
    ).getAllByRole('link')
    await expect(rows.map((row) => row.textContent)).toEqual([
      'Filmes de marde Beto · 12 filmes · numerada',
      'Para ver de novode Caio · 1 filme',
    ])
    await expect(rows[0]).toHaveAttribute('href', '/u/beto/lista/0a1b2c3d4e')
    await expect(block.getByRole('radio', { name: 'Amigos' })).toBeChecked()
    await expect(block.queryByRole('link', { name: 'Dani' })).toBeNull()
    const names = (label: string) =>
      within(block.getByRole('list', { name: label, hidden: true }))
        .getAllByRole('link', { hidden: true })
        .map((link) => `${link.textContent} ${link.getAttribute('href')}`)
    await expect(names('Amigos')).toEqual(['Beto /u/beto'])
    await expect(names('Todos')).toEqual([
      'Beto /u/beto',
      'Caio /u/caio',
      'Dani /u/dani',
    ])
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
    await expect(canvasElement.textContent).toBe('')
  },
}

/** On a Série de TV's page the Listas are the show's. */
export const Show: Story = {
  args: { kind: 'show' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Ver as 7 Listas' }),
    ).toHaveAttribute('href', '/serie/tt9000101/listas')
  },
}

/** And nobody she follows has "esta série". */
export const ShowNobodySheFollows: Story = {
  args: { kind: 'show', social: FILM_SOCIAL_STRANGERS },
  play: async ({ canvasElement }) => {
    const block = within(canvasElement)
    await expect(block.getByRole('radio', { name: 'Todos' })).toBeChecked()
    await userEvent.click(block.getByText('Amigos'))
    await expect(
      block.getByText('Ninguém que você segue tem esta série nos Favoritos.'),
    ).toBeVisible()
  },
}
