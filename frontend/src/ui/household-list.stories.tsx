// The Lista da Casa on the Casa's page (#502): the films the Casa wants to
// see, each with who put it there and Tirar, and the search that puts more.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HouseholdListPanel } from './household-list'
import { WANTED_COPY } from './household-list.copy'
import { LIST_SECTION, SEARCHED } from './household-list.fixture'

const meta = {
  component: HouseholdListPanel,
  args: { household: 'casa-do-bruno', section: LIST_SECTION, query: '' },
} satisfies Meta<typeof HouseholdListPanel>

export default meta

type Story = StoryObj<typeof meta>

export const Films: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Teo pôs em 20 nov 2026')).toBeVisible()
    const remove = canvas.getByRole('button', {
      name: WANTED_COPY.removeLabel('Piada Pronta'),
    })
    await expect(remove.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
  },
}

/** With the JavaScript: the Catálogo combobox and "Pôr na lista" for the
 * film picked. The page's own search results only show before it. */
export const Searched: Story = {
  args: { section: { ...LIST_SECTION, search: SEARCHED }, query: 'jardim' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const form = canvas.getByRole('form', { name: WANTED_COPY.addForm })
    await expect(
      within(form).getByRole('combobox', { name: WANTED_COPY.search }),
    ).toBeVisible()
    await expect(
      within(form).getByRole('button', { name: WANTED_COPY.add }),
    ).toBeVisible()
    await expect(canvas.queryByText(WANTED_COPY.listed)).toBeNull()
  },
}

export const Empty: Story = {
  args: { section: { films: [], search: null } },
}

export const Added: Story = { args: { notice: 'posto' } }

export const Failed: Story = { args: { notice: 'falha' } }

export const Unavailable: Story = { args: { section: null } }
