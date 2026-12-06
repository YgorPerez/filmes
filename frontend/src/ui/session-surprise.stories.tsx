// Surpreenda-me (#652): before the Dono asks, a film drawn, and once
// "Outro" drew the whole list.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { SessionSurprise } from './session-surprise'

const meta = {
  component: SessionSurprise,
  args: {
    page: '/sessoes/2026-11-20-iara',
    confirm: { action: '/sessoes/2026-11-20-iara/hoje' },
    surprise: {
      after: ['tt9000101'],
      draw: { film: 'tt9000403', title: 'A Volta do Mar', left: 3 },
    },
  },
} satisfies Meta<typeof SessionSurprise>

export default meta

type Story = StoryObj<typeof meta>

export const Drawn: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('A Volta do Mar')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Confirmar' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Outro' })).toHaveAttribute(
      'href',
      '/sessoes/2026-11-20-iara?surpresa=tt9000101,tt9000403',
    )
  },
}

export const Ask: Story = {
  args: { surprise: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Surpreenda-me' }),
    ).toBeVisible()
  },
}

export const AllDrawn: Story = {
  args: { surprise: { after: ['tt9000101', 'tt9000403'], draw: null } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByText('Todos os filmes da lista já saíram no sorteio.'),
    ).toBeVisible()
    await expect(
      page.getByRole('link', { name: 'Sortear de novo' }),
    ).toBeVisible()
  },
}
