// The Lista da Casa on the Casa's page (#502): the films the Casa wants to
// see, each with who put it there and Tirar, and the Catálogo search that
// puts more, the same as the Coleção's (#938).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { HouseholdListPanel } from './household-list'
import { WANTED_COPY } from './household-list.copy'
import { LIST_SECTION } from './household-list.fixture'

const meta = {
  component: HouseholdListPanel,
  args: { household: 'casa-do-bruno', section: LIST_SECTION },
} satisfies Meta<typeof HouseholdListPanel>

export default meta

type Story = StoryObj<typeof meta>

export const Films: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Teo pôs em 20 nov 2026')).toBeVisible()
    // The row's Tirar is quiet; the confirmation under it removes (#1428).
    await userEvent.click(canvas.getAllByText('Tirar')[0] as HTMLElement)
    const remove = canvas.getByRole('button', {
      name: WANTED_COPY.removeLabel('Piada Pronta'),
    })
    await expect(remove.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
  },
}

/** The search to put one more is the Coleção's: a "Filme" search box
 * and "Pôr na lista". */
export const Search: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('form', { name: WANTED_COPY.addForm }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: WANTED_COPY.add }),
    ).toBeVisible()
  },
}

export const Empty: Story = {
  args: { section: { films: [] } },
}

export const Added: Story = { args: { notice: 'posto' } }

export const Failed: Story = { args: { notice: 'falha' } }

/** "Pôr na lista" with no film picked from the search. */
export const NoFilm: Story = { args: { notice: 'filme' } }

export const Unavailable: Story = { args: { section: null } }
