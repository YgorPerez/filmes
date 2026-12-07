import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Button } from './button'
import { EmptyState } from './empty-state'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Empty state',
  parameters: { axe: true, tapTargets: true },
  component: EmptyState,
  args: {
    icon: 'filter',
    title: 'Nenhum filme com esses filtros',
    children:
      'Tire um dos filtros acima, ou limpe todos para ver o catálogo inteiro.',
    action: <Button variant="secondary">Limpar filtros</Button>,
  },
  decorators: [light],
} satisfies Meta<typeof EmptyState>

export default meta

type Story = StoryObj<typeof meta>

export const NoResults: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('heading', { name: 'Nenhum filme com esses filtros' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Limpar filtros' }),
    ).toBeVisible()
  },
}

export const NoFriendsDark: Story = {
  decorators: [dark],
  args: {
    icon: 'friends',
    title: 'Você ainda não segue ninguém',
    children:
      'Siga quem esteve nas suas Sessões para ver o que elas andam vendo.',
    action: <Button>Encontrar pessoas</Button>,
  },
}
