// A Casa's Serviços (#494): the most common services of Brazil as logo
// toggles, the rest found by name, and the Casa's own when TMDB's list
// did not open.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { HouseholdServicesSection } from './household-services'
import { HOUSEHOLD, STREAMING_SERVICES } from './households.fixture'

const meta = {
  component: HouseholdServicesSection,
  args: { household: HOUSEHOLD.household, services: HOUSEHOLD.services },
} satisfies Meta<typeof HouseholdServicesSection>

export default meta

type Story = StoryObj<typeof meta>

/** Folded by default (#938): a tap on its head opens it. */
const openFold = async (canvasElement: HTMLElement) => {
  await userEvent.click(
    within(canvasElement).getByRole('heading', { name: 'Serviços' }),
  )
}

/** Folded, its head names the Casa's services. */
export const Folded: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Netflix, Globoplay, Telecine Play'),
    ).toBeVisible()
  },
}

/** The Casa has Netflix, Globoplay and Telecine Play: the last one is
 * no common one, so it shows under the search. */
export const Picker: Story = {
  play: async ({ canvasElement }) => {
    await openFold(canvasElement)
    const canvas = within(canvasElement)
    const netflix = canvas.getByRole('checkbox', { name: 'Netflix' })
    await expect(netflix).toBeChecked()
    const toggle = netflix.closest('label')
    await expect(toggle?.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      44,
    )
    await expect(
      canvas.getByRole('checkbox', { name: 'Telecine Play' }),
    ).toBeChecked()
  },
}

/** Typing finds a service that is not among the common ones. */
export const Search: Story = {
  args: { services: { chosen: [], offered: STREAMING_SERVICES } },
  play: async ({ canvasElement, userEvent }) => {
    await openFold(canvasElement)
    const canvas = within(canvasElement)
    await userEvent.type(canvas.getByRole('searchbox'), 'look')
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Looke' }))
    await expect(canvas.getByRole('checkbox', { name: 'Looke' })).toBeChecked()
  },
}

export const NoMatch: Story = {
  args: { services: { chosen: [], offered: STREAMING_SERVICES } },
  play: async ({ canvasElement, userEvent }) => {
    await openFold(canvasElement)
    const canvas = within(canvasElement)
    await userEvent.type(canvas.getByRole('searchbox'), 'xyz')
    await expect(canvas.getByText(/Nenhum serviço do Brasil/)).toBeVisible()
  },
}

/** TMDB's list did not open: the Casa's own can only be taken out. */
export const Offline: Story = {
  play: async ({ canvasElement }) => openFold(canvasElement),
  args: {
    services: {
      chosen: [STREAMING_SERVICES[0], { id: 9001, name: null, logo: null }],
      offered: null,
    },
  },
}

export const OfflineEmpty: Story = {
  args: { services: { chosen: [], offered: null } },
}
