import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { STATS_KINDS } from '@filmes/finder/stats-page'
import { YearInReviewCard } from '../year-in-review-card'
import { light } from '../ds/theme-decorators'
import { COVERS, HIGHLIGHTS } from './stats-highlights-samples.fixture'
import { MANY_TITLES, NO_TITLES } from './stats-opening-samples.fixture'

// The Retrospectiva's image to share and its link's preview (#628, #3324), with the props the server draws it from: a
// full 2025 of each kind, a year without Notas and a kind with nothing in it.

const COVERED = Object.fromEntries(
  Object.entries(COVERS).flatMap(([id, poster]) =>
    poster ? [[id, poster]] : [],
  ),
)

const told = (kind: 'all' | 'films' | 'shows' | 'anime') => ({
  kind,
  values: MANY_TITLES(kind, 2025).values,
  highlights: HIGHLIGHTS(kind),
})

const meta = {
  title: 'Screens/RetrospectivaImagem',
  component: YearInReviewCard,
  parameters: { axe: true },
  args: {
    ...told('all'),
    name: 'Olga',
    year: 2025,
    wall: [...new Set(Object.values(COVERED))],
    format: 'og',
    posters: COVERED,
    address: 'finder.temestudo.cloud/u/olga/retrospectiva/2025',
  },
  decorators: [light],
} satisfies Meta<typeof YearInReviewCard>

export default meta

type Story = StoryObj<typeof meta>

/** The texts of the card. */
const texts = (card: Element) =>
  [...card.querySelectorAll('text')].map((text) => text.textContent ?? '')

/** Each kind at 1200×630, under its own name; Tudo needs none. */
export const Preview: Story = {
  render: (args) => (
    <div className="flex flex-col gap-4">
      {STATS_KINDS.map(({ kind }) => (
        <YearInReviewCard key={kind} {...args} {...told(kind)} />
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const cards = within(canvasElement).getAllByRole('img')
    await expect(cards.map((card) => texts(card)[2])).toEqual([
      'RETROSPECTIVA',
      'RETROSPECTIVA · FILMES',
      'RETROSPECTIVA · SÉRIES',
      'RETROSPECTIVA · ANIME',
    ])
    const [all, , shows] = cards
    if (!all || !shows) throw new Error('no card')
    await expect(all).toHaveAttribute('viewBox', '0 0 1200 630')
    await expect(all).toHaveAccessibleName(
      /^Retrospectiva de 2025 de Olga: 612 h na frente da tela, 187 filmes, 24 séries, /u,
    )
    // The time first, then the kind's counts and its 3 highest Notas.
    await expect(texts(shows).slice(0, 2)).toEqual([
      '612 h',
      'na frente da tela',
    ])
    await expect(texts(shows)).toEqual(
      expect.arrayContaining(['24', 'séries', '1.260', 'episódios']),
    )
    await expect(texts(shows)).not.toContain('filmes')
    await expect(texts(shows)).toContain('AS MAIORES NOTAS')
    await expect(texts(shows)).toContain('Vila Serena')
  },
}

/** A phone's story: the five highest Notas, films and Séries together. */
export const PhoneStory: Story = {
  args: { format: 'story', name: 'Maria Antonieta das Neves Figueiredo Prado' },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    await expect(card).toHaveAttribute('viewBox', '0 0 1080 1920')
    await expect(card.querySelectorAll('rect[rx="6"]')).toHaveLength(5)
    await expect(texts(card)).toEqual(
      expect.arrayContaining([
        'O Farol de Areia',
        'Vila Serena',
        'finder.temestudo.cloud/u/olga/retrospectiva/2025',
        'Pôsteres: TMDB',
      ]),
    )
    await expect(texts(card).some((text) => text.endsWith('…'))).toBe(true)
  },
}

/** Without a Nota, the first and the last of the year; without a poster, no
 * credit. */
export const WithoutNotas: Story = {
  args: {
    ...told('shows'),
    highlights: { ...HIGHLIGHTS('shows'), top: [] },
    wall: [],
    posters: {},
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img')
    await expect(texts(card)).toContain('O PRIMEIRO E O ÚLTIMO')
    await expect(texts(card)).not.toContain('Pôsteres: TMDB')
  },
}

/** A kind with nothing in the year, which a link may still name. */
export const Nothing: Story = {
  args: {
    kind: 'anime',
    values: NO_TITLES.values,
    highlights: { top: [], first: null, last: null, milestones: [] },
    wall: [],
    posters: {},
  },
  play: async ({ canvasElement }) => {
    const card = within(canvasElement).getByRole('img', {
      name: 'Retrospectiva de 2025 de Olga, Anime: Olga não tem nenhum anime com data em 2025.',
    })
    await expect(texts(card)).toContain(
      'Olga não tem nenhum anime com data em 2025.',
    )
  },
}
