// A Casa's Sessões (#492): the Satisfação of each member over the Casa's
// Sessions and the Sessions, the latest first, each a link.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { HouseholdHistorySection } from './household-history'
import { HOUSEHOLD } from './households.fixture'

const meta = {
  component: HouseholdHistorySection,
  args: { household: 'casa-do-bruno', history: HOUSEHOLD.history },
} satisfies Meta<typeof HouseholdHistorySection>

export default meta

type Story = StoryObj<typeof meta>

/** An open Session, two told ones and a night when nothing was chosen. */
export const History: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const links = within(
      canvas.getByRole('list', { name: 'Sessões da Casa' }),
    ).getAllByRole('link')
    await expect(links).toHaveLength(4)
    for (const link of links)
      await expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(
        44,
      )
    // The latest first, each with the film and what each one said.
    await expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/sessoes/2026-11-27-bruno-iara-teo',
      '/sessoes/2026-11-20-bruno-iara-teo',
      '/sessoes/2026-11-13-bruno-iara',
      '/sessoes/2026-11-06-bruno-iara',
    ])
    await expect(links.map((a) => a.textContent)).toEqual([
      'Sessão abertasex, 27 nov',
      'Pequenos Milagressex, 20 nov · Bruno deu 2 de 10 · Iara deu 10 de 10 · Teo achou neutro',
      'As Horas Lentassex, 13 nov · Bruno deu 8 de 10 · Iara gostou',
      'Não viram nadasex, 6 nov · Bruno não gostou',
    ])
    const satisfaction = within(
      canvas.getByRole('list', { name: 'Satisfação nas Sessões da Casa' }),
    ).getAllByRole('listitem')
    await expect(satisfaction.map((li) => li.textContent)).toEqual([
      'Bruno: 44% nas últimas 2 Sessões da Casa',
      'Iara: 100% nas últimas 2 Sessões da Casa',
      'Teo: 75% na última Sessão da Casa',
    ])
    // The Casa's Retrospectivas on offer (#625).
    await expect(
      canvas.getByRole('link', { name: 'Retrospectiva de 2025' }),
    ).toHaveAttribute('href', '/casas/casa-do-bruno/retrospectiva/2025')
  },
}

/** Sessions, but nobody said yet what they thought. */
export const NoReaction: Story = {
  args: {
    history: {
      sessions: HOUSEHOLD.history?.sessions.slice(0, 1) ?? [],
      satisfaction: [],
      reviewYears: [],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Ninguém disse ainda o que achou/),
    ).toBeVisible()
  },
}

/** No Session started from the Casa yet. */
export const Empty: Story = {
  args: { history: { sessions: [], satisfaction: [], reviewYears: [] } },
  // Why a Session of the same people is not here, and the way to one
  // (#973).
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(/Nenhuma Sessão saiu desta Casa ainda/),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Abrir uma Sessão pela Casa' }),
    ).toHaveAttribute('href', '/sessoes/nova?casa=casa-do-bruno')
  },
}

/** The Sessions did not open. */
export const Unavailable: Story = {
  args: { history: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Não deu para carregar as Sessões da Casa',
    )
  },
}
