import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { StaleSessions } from './stale-sessions'
import { STALE } from './stale-sessions.fixture'

const meta = {
  title: 'Início/Como foi',
  component: StaleSessions,
  args: { sessions: STALE, today: '2026-11-22', back: '/' },
} satisfies Meta<typeof StaleSessions>
export default meta

type Story = StoryObj<typeof meta>

export const TwoSessions: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { name: 'Como foi O Farol de Areia?' }),
    ).toBeVisible()
    await expect(
      canvas.getAllByRole('button', { name: /^Não vimos nada/ }),
    ).toHaveLength(2)
    await expect(
      canvas.getAllByRole('link', { name: 'Contar como foi' })[0],
    ).toHaveAttribute(
      'href',
      expect.stringMatching(/\/sessoes\/2026-11-21-teo\/contar$/u),
    )
    // "Não vimos nada" deletes the Sessão keeping taste, and comes back.
    const form = canvas
      .getAllByRole('button', { name: /^Não vimos nada/ })[0]!
      .closest('form')!
    await expect(form).toHaveAttribute(
      'action',
      '/sessoes/2026-11-21-teo/excluir',
    )
    await expect(Object.fromEntries(new FormData(form))).toEqual({
      modo: 'keep_taste',
      voltar: '/',
    })
  },
}

/** No stale Sessão: nothing on the page. */
export const NoSession: Story = {
  args: { sessions: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toBeEmptyDOMElement()
  },
}

export const OneSession: Story = {
  args: { sessions: STALE.slice(1) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        name: 'Como foi a Sessão de quarta?',
      }),
    ).toBeVisible()
  },
}
