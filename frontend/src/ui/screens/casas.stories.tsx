import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HouseholdList } from '../household'
import { HOUSEHOLDS } from './household-samples.fixture'
import { onScreen } from './screen.fixture'

// `/casas`, the Casas Bruno is in (#487): the Casa do Bruno, with Iara and
// Teo.

export default {
  title: 'Screens/Casas',
  component: HouseholdList,
  ...onScreen('/casas'),
  args: { households: HOUSEHOLDS },
} satisfies Meta<typeof HouseholdList>

export const Web: StoryObj<typeof HouseholdList> = {}

/** In a profile opened by someone else (#3671): no new Casa, and why. */
export const Borrowed: StoryObj<typeof HouseholdList> = {
  args: { borrowed: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(/^Só quem entra com a própria conta cria/),
    ).toBeVisible()
    await expect(canvas.queryByRole('link', { name: 'Nova Casa' })).toBeNull()
  },
}
