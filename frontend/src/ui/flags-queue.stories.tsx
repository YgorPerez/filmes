// The admins' Denúncias in Operações (#604).
import type { FlagView } from '@filmes/engine'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FlagsQueue } from './flags-queue'
import { ModerationStatus } from './moderation-status'

const flag = (over: Partial<FlagView>): FlagView => ({
  id: '000001',
  reporter: 'ana',
  reporterName: 'Ana',
  target: 'profile:beto',
  owner: 'beto',
  ownerName: 'Beto',
  reason: 'harassment',
  text: 'xinga quem comenta nas listas dele',
  on: '2026-11-20',
  status: 'open',
  ...over,
})

const meta = {
  title: 'Moderação/Denúncias',
  component: FlagsQueue,
  args: {
    flags: [
      flag({}),
      flag({
        id: '000002',
        reporter: 'carla',
        reporterName: 'Carla',
        target: 'diary:beto/2026-11-19-1',
        reason: 'spoiler',
        text: '',
      }),
    ],
  },
} satisfies Meta<typeof FlagsQueue>
export default meta

type Story = StoryObj<typeof meta>

/** A Perfil's Denúncia has Ocultar perfil and Manter; an item's, all three. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const profile = canvas.getByRole('listitem', { name: 'Perfil de Beto' })
    await expect(
      within(profile)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Ocultar perfil', 'Manter'])
    await expect(profile).toHaveTextContent('denunciado por Ana em 20 nov 2026')
    await expect(profile).toHaveTextContent('Assédio')
    const item = canvas.getByRole('listitem', {
      name: 'diary:beto/2026-11-19-1',
    })
    await expect(
      within(item)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Ocultar', 'Ocultar perfil', 'Manter'])
  },
}

/** Nothing open, after an answer. */
export const Empty: Story = {
  args: { flags: [] },
  render: (args) => (
    <>
      <ModerationStatus notice="ocultado" />
      <FlagsQueue {...args} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Nenhuma denúncia aberta.')).toBeVisible()
    await expect(canvas.getByRole('status')).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { flags: null },
  render: (args) => (
    <>
      <ModerationStatus refusal="sumiu" />
      <FlagsQueue {...args} />
    </>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole('alert')).toHaveLength(2)
  },
}
