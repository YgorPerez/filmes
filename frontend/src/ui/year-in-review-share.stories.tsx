// The Retrospectiva's image to share (#628): "Compartilhar" after the
// script, and "Baixar imagem", a link that saves the PNG.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { YearInReviewShare } from './year-in-review-share'

const meta = {
  component: YearInReviewShare,
  parameters: { axe: true },
  args: {
    href: '/u/bruno/retrospectiva/2025/imagem.png?formato=story',
    fileName: 'retrospectiva-2025-bruno.png',
    title: 'Retrospectiva de 2025 de Bruno',
  },
} satisfies Meta<typeof YearInReviewShare>

export default meta

type Story = StoryObj<typeof meta>

export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()
    const download = canvas.getByRole('link', { name: 'Baixar imagem' })
    await expect(download).toHaveAttribute(
      'href',
      '/u/bruno/retrospectiva/2025/imagem.png?formato=story',
    )
    await expect(download).toHaveAttribute(
      'download',
      'retrospectiva-2025-bruno.png',
    )
  },
}
