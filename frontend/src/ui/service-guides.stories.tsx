// How to get each site's file (#1490): on a Pessoa's import page and on
// the guest's "Traga o seu gosto", one folded list per site.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { PERSON_IMPORTS } from './imports.copy'
import { ServiceGuides } from './service-guides'

const meta = { component: ServiceGuides } satisfies Meta<typeof ServiceGuides>

export default meta

type Story = StoryObj<typeof meta>

export const Guides: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(PERSON_IMPORTS.other.how('IMDb')))
    await expect(
      canvas.getByText(PERSON_IMPORTS.other.services[0]!.steps[1]!),
    ).toBeVisible()
  },
}
