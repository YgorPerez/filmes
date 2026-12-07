// The tokens on one page, in both themes: what the owner approves (#986).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Specimen } from './specimen'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Specimen',
  component: Specimen,
  parameters: { layout: 'fullscreen', axe: true },
} satisfies Meta<typeof Specimen>

export default meta

type Story = StoryObj<typeof meta>

export const Light: Story = {
  decorators: [light],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('Poltrona: ação principal, incluído'),
    ).toBeVisible()
    await expect(page.getByText('Ainda Estou Aqui')).toBeVisible()
  },
}

export const Dark: Story = { decorators: [dark] }
