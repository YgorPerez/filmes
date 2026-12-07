// The Casas (#487): the Dono's list, and the new-Casa form.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HOUSEHOLD_LIST, PEOPLE } from './households.fixture'
import { HouseholdList, NewHousehold } from './households'
import { HOUSEHOLDS } from './households.copy'

const meta = {
  component: HouseholdList,
  args: { households: HOUSEHOLD_LIST },
} satisfies Meta<typeof HouseholdList>

export default meta

type Story = StoryObj<typeof meta>

export const List: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('list', { name: HOUSEHOLDS.title }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: HOUSEHOLDS.create }),
    ).toHaveAttribute('href', '/casas/nova')
  },
}

export const NoCasa: Story = { args: { households: [] } }

export const Deleted: Story = { args: { deleted: true } }

export const Gone: Story = { args: { gone: true } }

export const Unavailable: Story = { args: { households: null } }

/** The new-Casa form: the name and who else, each on a 44px row. */
export const New: Story = {
  parameters: { tapTargets: true },
  render: () => <NewHousehold people={PEOPLE} />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    const iara = canvas.getByRole('checkbox', { name: 'Iara' })
    await userEvent.click(iara)
    await expect(iara).toBeChecked()
    const row = iara.closest('label')?.getBoundingClientRect()
    await expect(row?.height).toBeGreaterThanOrEqual(44)
  },
}

export const NewRefused: Story = {
  render: () => (
    <NewHousehold people={PEOPLE} refusal="nome-longo" name="Um nome longo" />
  ),
}

export const NewAlone: Story = { render: () => <NewHousehold people={[]} /> }
