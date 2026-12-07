// "Pular para o conteúdo" (#1060): out of sight until the Tab key reaches
// it, then over the bars at the top left; it lands on the page.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { SkipLink, SkipTarget } from './skip-link'

const meta = {
  component: SkipLink,
  parameters: { layout: 'fullscreen', axe: true, tapTargets: true },
  render: () => (
    <div className="bg-canvas font-ui text-fg">
      <SkipLink />
      <nav aria-label="Principal" className="border-b border-line p-4">
        <a href="/" className="inline-flex min-h-11 items-center px-2">
          Hoje
        </a>
      </nav>
      <SkipTarget>
        <main className="p-4">A página.</main>
      </SkipTarget>
    </div>
  ),
} satisfies Meta<typeof SkipLink>

export default meta

type Story = StoryObj<typeof meta>

/** The first Tab shows it; following it puts the focus on the page. */
export const Focused: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.tab()
    const link = page.getByRole('link', { name: 'Pular para o conteúdo' })
    await expect(link).toHaveFocus()
    await expect(link).toBeVisible()
    await expect(link).toHaveAttribute('href', '#conteudo')
  },
}
