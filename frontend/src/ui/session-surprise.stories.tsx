// Surpreenda-me (#652): before the Dono asks, a film drawn (in a sheet,
// with its poster and Motivo, #935), and once "Outro" drew the whole list.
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
    look: { poster: null, reason: 'Porque você e Iara gostam de Rui Tavares' },
  },
} satisfies Meta<typeof SessionSurprise>

export default meta

type Story = StoryObj<typeof meta>

export const Drawn: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const sheet = page.getByRole('dialog', { name: 'Surpresa' })
    await expect(sheet).toBeVisible()
    await expect(
      within(sheet).getByText('A Volta do Mar', { selector: 'p' }),
    ).toBeVisible()
    await expect(
      page.getByText('Porque você e Iara gostam de Rui Tavares'),
    ).toBeVisible()
    await expect(
      page.getByText(
        'Sorteado entre os filmes da lista: os primeiros têm mais chance.',
      ),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Hoje é este' }),
    ).toBeVisible()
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

/** The first draw on its way (#1041): the sheet's shape, and its X the
 * one way out (#1457). */
export const Drawing: Story = {
  args: { surprise: { after: [], draw: null, drawing: true } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const sheet = page.getByRole('dialog', { name: 'Surpresa' })
    await expect(within(sheet).getByText('Sorteando…')).toBeInTheDocument()
    await expect(
      within(sheet).getByRole('button', { name: 'Fechar' }),
    ).toBeVisible()
    await expect(
      within(sheet).queryByRole('link', { name: 'Deixa pra lá' }),
    ).toBeNull()
  },
}

/** "Outro" on its way: the film before stays, faded, until the next. */
export const DrawingAnother: Story = {
  args: {
    surprise: {
      after: ['tt9000101'],
      draw: { film: 'tt9000403', title: 'A Volta do Mar', left: 3 },
      drawing: true,
    },
  },
  play: async ({ canvasElement }) => {
    const sheet = within(canvasElement).getByRole('dialog', {
      name: 'Surpresa',
    })
    await expect(
      within(sheet).getByText('A Volta do Mar', { selector: 'p' }),
    ).toBeVisible()
  },
}
