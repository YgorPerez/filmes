// A Casa's page (#487): who is in it, putting one more in and taking one
// out, and renaming and deleting it at the bottom.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { POPULARITY } from './dj-panel.fixture'
import { HouseholdScreen } from './household'
import { HOUSEHOLD } from './households.fixture'
import { HOUSEHOLDS } from './households.copy'
import { LIST_SECTION } from './household-list.fixture'
import { TWO } from './group-stats.fixture'

const meta = {
  component: HouseholdScreen,
  args: { household: HOUSEHOLD, self: 'bruno' },
} satisfies Meta<typeof HouseholdScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Members: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const remove = canvas.getByRole('button', {
      name: HOUSEHOLDS.page.removeLabel('Iara'),
    })
    await expect(remove).toBeVisible()
    await expect(remove.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
  },
}

/** The delete asks first: it sits in a fold with what stays. */
export const Delete: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(HOUSEHOLDS.page.delete))
    await expect(
      canvas.getByRole('button', {
        name: HOUSEHOLDS.page.deleteConfirm(HOUSEHOLD.name),
      }),
    ).toBeVisible()
  },
}

export const Added: Story = { args: { notice: 'posta' } }

export const NameRefused: Story = { args: { refusal: 'nome-longo' } }

export const LastOwner: Story = { args: { refusal: 'ultimo-dono' } }

export const Everyone: Story = {
  args: { household: { ...HOUSEHOLD, others: [] } },
}

export const Unavailable: Story = { args: { household: null } }

/** The Padrões (#489), between the members and the bottom folds. */
export const WithDefaults: Story = {
  args: {
    defaults: {
      choices: {
        moods: ['leve', 'pra rir'],
        noMoods: ['assustador'],
        sliders: [POPULARITY],
      },
      saved: true,
    },
  },
}

/** With the Lista da Casa between the members and the folds (#502). */
export const WithList: Story = {
  args: { list: { section: LIST_SECTION, query: '' } },
}

/** The Casa's Estatísticas (#626) after its Sessões. */
export const WithStats: Story = {
  args: { stats: TWO },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: 'Estatísticas da Casa',
      }),
    ).toBeVisible()
  },
}
