import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { AppShell } from '../shell'
import { onScreen, STORY_OWNER } from './screen.fixture'

// The strip about the Relatórios de falha (#2925), under the tabs of any
// page, for a Conta of before the policy that announced them.

export default {
  title: 'Screens/Faixa da politica',
  component: AppShell,
  ...onScreen('/voce', 'none'),
  args: {
    // Already on her screen once, so the story saves nothing on its own.
    owner: { ...STORY_OWNER, failureNotice: 'shown' },
    path: '/voce',
    alert: null,
    children: <p className="p-4">A página</p>,
  },
} satisfies Meta<typeof AppShell>

export const Web: StoryObj<typeof AppShell> = {
  play: async ({ canvasElement }) => {
    const strip = await within(canvasElement).findByRole('region', {
      name: 'Mudança na Política de privacidade',
    })
    await expect(
      within(strip).getByRole('link', { name: 'Ver ou desligar' }),
    ).toHaveAttribute('href', '/meu-gosto/conta#relatorios')
    await expect(
      within(strip).getByRole('button', { name: 'Entendi' }),
    ).toBeVisible()
  },
}
