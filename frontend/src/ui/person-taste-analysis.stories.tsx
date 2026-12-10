// The taste analysis on the Pessoa page (#404): what she rates above her
// own median, each item a fold with its films.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { TasteAnalysisSlip } from './person-taste-analysis'
import { TASTE_ANALYSIS } from './person-taste-analysis.copy'
import { ANALYSIS, NOTHING_ABOVE } from './person-taste-analysis.fixture'

const meta = {
  component: TasteAnalysisSlip,
  parameters: { layout: 'padded' },
  args: { analysis: ANALYSIS, own: false, name: 'Bruno' },
} satisfies Meta<typeof TasteAnalysisSlip>

export default meta

type Story = StoryObj<typeof meta>

export const AnotherPessoa: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = within(
      canvas.getByRole('region', { name: 'Do que Bruno mais gosta' }),
    )
    await expect(
      region.getByText(
        'Gêneros, diretores, atores e décadas a que Bruno dá nota acima da própria mediana (7 de 10), nas 120 Notas.',
      ),
    ).toBeVisible()
    await expect(
      region.getAllByRole('heading', { level: 3 }).map((h) => h.textContent),
      // Décadas still has its section: it sits inside "Ver todos" (#1364).
    ).toEqual(['Gêneros', 'Diretores', 'Atores', 'Décadas'])
    const item = canvas.getByText(TASTE_ANALYSIS.item('Helena Prado', 4.5, 3))
    await userEvent.click(item)
    // The same film can sit under several items: look inside this one.
    const fold = item.closest('details')
    if (fold === null) throw new Error('the item is not a fold')
    await expect(
      within(fold).getByText('O Farol de Areia (2012)'),
    ).toBeVisible()
    await expect(
      within(fold)
        .getAllByRole('listitem')
        .map((film) => film.textContent)
        .slice(0, 3),
    ).toEqual([
      'O Farol de Areia (2012)nota 10 de 10',
      'Maré Baixa (2015)nota 9 de 10',
      'Cidade de Vidro (2018)nota 8 de 10',
    ])
    // An item says how many films it has beyond the ten it shows, and a
    // decade is named.
    const genres = within(canvas.getByRole('region', { name: 'Gêneros' }))
    await expect(
      genres.getByText('Drama · média 8,2 de 10 em 14 filmes'),
    ).toBeVisible()
    await expect(genres.getByText('e mais 4 filmes')).toBeInTheDocument()
    // Past the first five items, the rest wait behind "Ver todos" (#1364).
    const decade = canvas.getByText('Anos 2010 · média 8,7 de 10 em 3 filmes')
    await expect(decade).not.toBeVisible()
    await userEvent.click(canvas.getByText(TASTE_ANALYSIS.seeAll(6)))
    await expect(decade).toBeVisible()
  },
}

/** On Meu gosto it speaks to her. */
export const MyTaste: Story = {
  args: { own: true },
  play: async ({ canvasElement }) => {
    const region = within(canvasElement).getByRole('region', {
      name: 'Do que você mais gosta',
    })
    await expect(within(region).getByText(/a que você dá nota/u)).toBeVisible()
  },
}

export const NothingAbove: Story = {
  args: { analysis: NOTHING_ABOVE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(TASTE_ANALYSIS.empty)).toBeVisible()
    await expect(canvas.queryAllByRole('heading', { level: 3 })).toEqual([])
  },
}
