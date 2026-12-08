// The taste comparison of two Pessoas (#622): close tastes, too few Notas
// in common, from Meu gosto, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CompareScreen } from './stats-compare'
import { CLOSE, FEW } from './stats-compare.fixture'

const meta = {
  component: CompareScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, page: CLOSE },
} satisfies Meta<typeof CompareScreen>

export default meta

type Story = StoryObj<typeof meta>

export const Close: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('72%')).toBeVisible()
    const genres = within(canvas.getByRole('region', { name: 'Gêneros' }))
    await expect(
      genres.getByRole('list', { name: 'Gêneros de Quim' }),
    ).toBeVisible()
  },
}

export const FewInCommon: Story = { args: { page: FEW } }

/** From Meu gosto: the Dono who looks is "Você" (#1096). */
export const FromMyTaste: Story = {
  args: { own: true, viewer: 'bruno' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: 'Você e Quim',
      }),
    ).toBeVisible()
  },
}

export const Unavailable: Story = { args: { page: null } }
