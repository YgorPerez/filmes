// Pedir filme's live count (#1634): the line under a step and on the
// Resumo, the warning when few pass, and the count it could not give.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { LiveCount } from './live-count'

const meta = {
  title: 'Sessões/Pedir filme/Contagem ao vivo',
  component: LiveCount,
  args: {
    count: { total: 312, uncounted: [], narrowing: ['genero'] },
    stale: false,
    asked: 5,
    show: false,
  },
  parameters: { axe: true },
} satisfies Meta<typeof LiveCount>
export default meta

type Story = StoryObj<typeof meta>

/** Many pass: the count alone. */
export const Count: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('312 filmes passam.')).toBeVisible()
    await expect(canvas.queryByText(/Afrouxe/u)).toBeNull()
  },
}

/** What the number cannot read, said after it. */
export const WithoutSome: Story = {
  args: {
    count: {
      total: 1204,
      uncounted: ['duration', 'services'],
      narrowing: [],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        '1.204 filmes passam, sem contar a duração e os serviços.',
      ),
    ).toBeVisible()
  },
}

/** Fewer than the list asks: the warning names the steps to loosen. */
export const Few: Story = {
  args: {
    count: { total: 3, uncounted: [], narrowing: ['genero', 'origem'] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Sobram poucos filmes: só 3, e a lista pede 5. Afrouxe Gênero ou Origem.',
      ),
    ).toBeVisible()
  },
}

/** Séries de TV, none left. */
export const NoneSeries: Story = {
  args: {
    count: { total: 0, uncounted: [], narrowing: ['clima'] },
    show: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Nenhuma série passa.')).toBeVisible()
    await expect(
      canvas.getByText('Assim não sobra nenhuma série. Afrouxe Clima.'),
    ).toBeVisible()
  },
}

/** The engine could not count: said, with no number. */
export const Unknown: Story = {
  args: { count: { total: null, uncounted: [], narrowing: [] } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Não deu para contar os filmes agora.'),
    ).toBeVisible()
  },
}

/** A new count on its way: the last one stays, in italics, busy. */
export const Stale: Story = {
  args: { stale: true },
  play: async ({ canvasElement }) => {
    const line = within(canvasElement).getByText('312 filmes passam.')
    await expect(line.parentElement).toHaveAttribute('aria-busy', 'true')
  },
}
