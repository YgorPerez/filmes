// A section card, open by default (#1044), that a tap on its head folds:
// the Casa's Serviços, Coleção and Estatísticas.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FoldSection } from './fold-section'

const meta = {
  component: FoldSection,
  args: {
    id: 'servicos',
    title: 'Serviços',
    summary: 'Netflix, Globoplay',
    children: (
      <p className="text-meta text-ink-2">Os streamings que a Casa tem.</p>
    ),
  },
  decorators: [
    (Story) => (
      <div className="max-w-[720px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof FoldSection>

export default meta

type Story = StoryObj<typeof meta>

/** Folded, it is still a region named by its title, with what it holds
 * under it; a tap on the head opens it. */
export const Folded: Story = {
  args: { open: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = canvas.getByRole('region', { name: 'Serviços' })
    await expect(region).toHaveTextContent('Netflix, Globoplay')
    const body = canvas.getByText('Os streamings que a Casa tem.')
    await expect(body).not.toBeVisible()
    const head = canvas.getByText('Serviços').closest('summary')!
    await expect(head.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await userEvent.click(head)
    await expect(body).toBeVisible()
  },
}

/** Open, the default (#1044). */
export const Open: Story = {}

/** No card: its insides are cards of their own. */
export const Bare: Story = {
  args: { id: 'estatisticas', title: 'Estatísticas da Casa', boxed: false },
}
