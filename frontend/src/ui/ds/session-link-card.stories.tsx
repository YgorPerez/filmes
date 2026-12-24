import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { SessionLinkCard } from './session-link-card'
import { dark } from './theme-decorators'
import { PARTICIPATION } from '../billboard-lines'

// The Link da Sessão's preview (#1997, map #1993): who calls over tonight's posters. A short list shows every
// poster; a long one keeps the last place for how many more. The posters here are the spines a poster that did not
// come shows: the stories run without TMDB.

const TITLES = [
  'Cais 2',
  'Sal e Ferrugem',
  'Deserto Branco',
  'Pequenos Milagres',
  'O Farol de Areia',
  'As Horas Lentas',
  'Jardim Suspenso',
  'Maré Baixa',
  'Porão Escuro',
  'Vila Serena',
]

const films = (count: number) =>
  TITLES.slice(0, count).map((title, i) => ({
    id: `tt900010${i}`,
    title,
    poster: null,
  }))

const meta = {
  title: 'Design system/Link card/Link da Sessão',
  component: SessionLinkCard,
  parameters: { axe: true },
  args: {
    title: PARTICIPATION.preview('Bruno', []).title,
    count: PARTICIPATION.cardCount(3),
    films: films(3),
  },
  decorators: [dark],
} satisfies Meta<typeof SessionLinkCard>

export default meta

type Story = StoryObj<typeof meta>

/** Three films: each poster, and who calls. */
export const ThreeFilms: Story = {
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: 'Bruno chamou você pra escolher o que ver: 3 títulos na lista',
    })
    await expect(card).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(3)
  },
}

/** Ten films: four posters and "+6" in the fifth place. */
export const TenFilms: Story = {
  args: { count: PARTICIPATION.cardCount(10), films: films(10) },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: /: 10 títulos na lista$/u,
    })
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(5)
    const more = [...card.querySelectorAll('text')].find(
      (text) => text.textContent === '+6',
    )
    await expect(more).toBeDefined()
    // The row stays inside the card.
    for (const rect of card.querySelectorAll('rect[rx="6"]'))
      await expect(
        Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')),
      ).toBeLessThanOrEqual(1136)
  },
}

/** A link with no Dono's name: the page's own title. */
export const WithoutOwner: Story = {
  args: { title: PARTICIPATION.preview(null, []).title },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('img', {
        name: /^Escolha o que vocês vão ver: /u,
      }),
    ).toBeVisible()
  },
}
