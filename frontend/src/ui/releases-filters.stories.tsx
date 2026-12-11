// The Lançamentos' filter row (#1543): Gênero, Onde assistir, Nota prevista
// mínima, Na minha lista, Já vi as the toggle triplo, and Ordenar.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { ReleasesFilters } from './releases-filters'
import { RELEASES_BOTH } from './releases.fixture'

const meta = {
  component: ReleasesFilters,
  parameters: { axe: true, tapTargets: true },
  args: { page: RELEASES_BOTH, search: {}, go: fn() },
  decorators: [
    (Story) => (
      <div className="relative min-h-[28rem] bg-canvas p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ReleasesFilters>

export default meta

type Story = StoryObj<typeof meta>

/** Nothing on: a choice of a menu goes there in place. */
export const Off: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Onde assistir'))
    const menu = page.getByRole('list', { name: 'Onde assistir' })
    await userEvent.click(within(menu).getByRole('link', { name: 'Netflix' }))
    await expect(args.go).toHaveBeenCalledWith({ onde: '8' })
  },
}

/** Filters on: each chip says what, the toggle on Já vi. */
export const On: Story = {
  args: {
    search: {
      genero: 'Drama',
      onde: 'cinema,8',
      prevista: 7,
      lista: 'sim',
      visto: 'sim',
      ordem: 'nota',
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Gênero: Drama')).toBeVisible()
    await expect(page.getByText('Onde assistir · 2')).toBeVisible()
    await expect(page.getByText('Prevista 7+')).toBeVisible()
    await expect(page.getByText('Ordenar: Nota prevista')).toBeVisible()
    await expect(
      within(page.getByRole('group', { name: 'Já vi' })).getByRole('link', {
        name: 'Já vi',
      }),
    ).toHaveAttribute('aria-current', 'true')
  },
}
