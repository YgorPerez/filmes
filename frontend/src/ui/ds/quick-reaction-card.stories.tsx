import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { QuickReactionCard } from './quick-reaction-card'
import { dark } from './theme-decorators'
import { QUICK_REACTION } from '../quick-reaction-labels'

// The Como foi link's preview (#1998, map #1993): the question about the film beside its poster, and the scale she
// taps. The poster here is the spine a poster that did not come shows: the stories run without TMDB.

const { preview } = QUICK_REACTION

const meta = {
  title: 'Design system/Link card/Como foi',
  component: QuickReactionCard,
  parameters: { axe: true },
  args: {
    title: preview.title('Cais 2'),
    line: preview.description,
    film: { title: 'Cais 2', poster: null },
  },
  decorators: [dark],
} satisfies Meta<typeof QuickReactionCard>

export default meta

type Story = StoryObj<typeof meta>

/** The film's question, its spine and the scale's five stars. */
export const Film: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: 'Como foi Cais 2?: Dá a nota em 1 toque',
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(1)
    await expect(card.querySelectorAll('g[fill="none"] path')).toHaveLength(5)
  },
}

/** A long title breaks into at most three lines, the last cut with "…". */
export const LongTitle: Story = {
  args: {
    title: preview.title(
      'O Farol de Areia e as Horas Lentas do Jardim Suspenso na Maré Baixa do Porão Escuro de Vila Serena',
    ),
    film: { title: 'O Farol de Areia', poster: null },
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /^Como foi O Farol de Areia/u,
    })
    const lines = [...card.querySelectorAll('text')].filter(
      (text) => text.getAttribute('font-size') === '76',
    )
    await expect(lines).toHaveLength(3)
    await expect(lines.at(-1)?.textContent).toMatch(/…$/u)
  },
}
