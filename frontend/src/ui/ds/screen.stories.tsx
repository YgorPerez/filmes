import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { buttonClass } from './button-class'
import { LinkList } from './link-list'
import { Screen } from './screen'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Screen',
  component: Screen,
  args: {
    title: 'Listas',
    lead: 'Filmes que você junta para ver depois ou mostrar a alguém.',
    back: { href: '#voce', label: 'Você' },
    actions: (
      <a href="#nova" className={buttonClass({ variant: 'secondary' })}>
        Nova lista
      </a>
    ),
    children: (
      <LinkList
        items={[
          { href: '#terror', label: 'Terror de domingo', hint: '12 filmes' },
          { href: '#natal', label: 'Natal', hint: '4 filmes' },
        ]}
      />
    ),
  },
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof Screen>

export default meta

type Story = StoryObj<typeof meta>

/** The way back is a link to the tab's landing, above the title. */
export const WithBack: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('link', { name: 'Você' })).toHaveAttribute(
      'href',
      '#voce',
    )
    await expect(
      page.getByRole('heading', { level: 1, name: 'Listas' }),
    ).toBeVisible()
  },
}

export const Dark: Story = { decorators: [dark] }

/** The wide column, with no action. */
export const Wide: Story = { args: { wide: true, actions: undefined } }
