// "Com" (#650): the people of the Com fulano in Nova Sessão and Editar o
// pedido. No server runs here, so a person who came by QID keeps it as
// her chip's name.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { WithPeople } from './with-people'
import { WITH_PEOPLE } from './with-people.copy'

const meta = {
  component: WithPeople,
  decorators: [
    (Story) => (
      <form aria-label="Nova Sessão">
        <Story />
      </form>
    ),
  ],
} satisfies Meta<typeof WithPeople>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('searchbox')).toBeVisible()
    await expect(page.getByText(WITH_PEOPLE.none)).toBeVisible()
  },
}

export const Chosen: Story = {
  args: { initial: ['Q9000006', 'Q9000001'] },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('button', { name: WITH_PEOPLE.remove('Q9000006') }),
    ).toBeVisible()
  },
}
