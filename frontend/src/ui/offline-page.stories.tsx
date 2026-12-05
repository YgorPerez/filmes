// The page a navigation without network shows (#576).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { OfflinePage } from './offline-page'

const meta = {
  component: OfflinePage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof OfflinePage>

export default meta

type Story = StoryObj<typeof meta>

export const Offline: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { level: 1, name: 'Sem conexão' }),
    ).toBeVisible()
    await expect(
      page.getByText('O filmes volta quando a internet voltar.'),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Tentar de novo' }),
    ).toHaveAttribute('type', 'submit')
  },
}
