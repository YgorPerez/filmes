// Todos toparam (#647): the film every Presente sent a yes to, on the
// Cartaz and on the Link da Sessão, with Confirmar for a Dono.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { SessionAllYes } from './session-all-yes'

const meta = {
  component: SessionAllYes,
  args: {
    film: 'tt9000403',
    title: 'A Volta do Mar',
    confirm: { action: '/sessoes/2026-11-20-iara/hoje' },
  },
} satisfies Meta<typeof SessionAllYes>

export default meta

type Story = StoryObj<typeof meta>

/** A Dono among the Presentes confirms it as Hoje é este. */
export const ForADono: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Todos toparam A Volta do Mar')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Confirmar' })).toBeVisible()
  },
}

/** A guest on the link: the match, and who confirms it. */
export const OnTheLink: Story = {
  args: { confirm: null },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    await expect(
      page.getByText('Um Dono entre os Presentes confirma.'),
    ).toBeVisible()
  },
}
