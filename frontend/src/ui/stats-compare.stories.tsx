// The taste comparison of two Pessoas (#622): close tastes, too few Notas
// in common, from Meu gosto, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { CompareScreen } from './stats-compare'
import { CLOSE, FEW, LONG } from './stats-compare.fixture'

const meta = {
  component: CompareScreen,
  parameters: { layout: 'fullscreen', axe: true },
  args: { slug: 'bruno', own: false, page: CLOSE },
} satisfies Meta<typeof CompareScreen>

export default meta

type Story = StoryObj<typeof meta>

const items = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    .map((row) => row.textContent)

/** The two named, the way back to the first, and the tiles. */
export const Close: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('heading', { level: 1, name: 'Bruno e Quim' }),
    ).toBeVisible()
    await expect(canvas.getByRole('link', { name: 'Bruno' })).toHaveAttribute(
      'href',
      '/pessoas/bruno',
    )
    for (const [value, label] of [
      ['72%', 'de acordo'],
      ['31', 'filmes vistos em comum'],
      ['18', 'filmes com nota em comum'],
    ] as const)
      await expect(canvas.getByText(value).nextSibling?.textContent).toBe(label)
    const each = within(canvas.getByRole('region', { name: 'Cada Pessoa' }))
    await expect(each.getByText('7,5').nextSibling?.textContent).toBe(
      'média das Notas',
    )
  },
}

/** The films both loved, the disagreements, and a column per Pessoa. */
export const Lists: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const region = (name: string) => canvas.getByRole('region', { name })
    await expect(items(region('Adorados em comum'))).toEqual([
      'Ponte Aérea (2016)Bruno 9 · Quim 10',
      'Maré Baixa (2015)Bruno 9 · Quim 9',
    ])
    await expect(items(region('Onde mais discordam'))).toEqual([
      'Barulho (2013)Bruno 2 · Quim 9',
      'FronteiraBruno 10 · Quim 4',
    ])
    // Both on one list and one scale: each one's share of her films (#1233).
    const genres = within(region('Gêneros'))
    await expect(
      items(genres.getByRole('list', { name: 'Gêneros dos dois' })),
    ).toEqual([
      'DramaBBruno: 57%QQuim: 10%',
      'ComédiaBBruno: 23%QQuim: 16%',
      'SuspenseBBruno: 14%QQuim: –fora dos mais vistos',
    ])
    await expect(items(within(region('Décadas')).getByRole('list'))).toEqual([
      // One empty mark, the same as outside the most watched (#1455).
      '1990BBruno: 19%QQuim: –nenhum filme',
      '2000BBruno: –nenhum filmeQQuim: 21%',
      '2010BBruno: 57%QQuim: –nenhum filme',
    ])
    // Directors at 3% and 1%: nothing stands out, no section (#1428).
    await expect(canvas.queryByRole('region', { name: 'Diretores' })).toBeNull()
    await expect(within(region('Notas')).getByRole('table')).toHaveTextContent(
      'Quim',
    )
  },
}

/** Too few Notas in common, from her own page: the way back is Meu gosto. */
export const FewInCommon: Story = {
  args: { page: FEW, own: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Meu gosto' }),
    ).toHaveAttribute('href', '/meu-gosto')
    // No agreement yet, and Iara without Notas: no "–" tile (#1428).
    await expect(canvas.queryByText('de acordo')).toBeNull()
    await expect(canvas.getAllByText('média das Notas')).toHaveLength(1)
    // An empty list is one line, not a card (#1455).
    await expect(
      canvas.getByText(
        'Onde mais discordam: aparece a partir de 10 filmes com nota em comum.',
      ),
    ).toBeVisible()
    await expect(
      canvas.getByText(
        'Adorados em comum: ainda nenhum filme com nota alta em comum.',
      ),
    ).toBeVisible()
    await expect(
      canvas.queryByRole('region', { name: 'Onde mais discordam' }),
    ).toBeNull()
  },
}

/** From Meu gosto: the Dono who looks is "Você" (#1096). */
export const FromMyTaste: Story = {
  args: { own: true, viewer: 'bruno' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: 'Você e Quim',
      }),
    ).toBeVisible()
    await expect(
      within(canvasElement).getByText(/^O seu gosto ao lado do de Quim/),
    ).toBeVisible()
    // "Você" in the body too, never her own name (#1233).
    const canvas = within(canvasElement)
    await expect(
      within(canvas.getByRole('region', { name: 'Cada Pessoa' })).getByRole(
        'heading',
        { level: 3, name: 'B Você' },
      ),
    ).toBeVisible()
    await expect(
      within(canvas.getByRole('region', { name: 'Adorados em comum' }))
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toContain('Ponte Aérea (2016)Você 9 · Quim 10')
    await expect(canvas.queryByText(/Bruno/)).toBeNull()
  },
}

/** The other one looks: still "Você", first. */
export const FromTheOtherSide: Story = {
  args: { viewer: 'quim' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: 'Você e Bruno',
      }),
    ).toBeVisible()
  },
}

export const Unavailable: Story = {
  args: { page: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Não deu para ler a comparação agora. Tente de novo daqui a pouco.',
      ),
    ).toBeVisible()
  },
}

/** A long list shows its first five and "Ver todos" for the rest (#1289). */
export const LongLists: Story = {
  args: { page: LONG },
  play: async ({ canvasElement }) => {
    const loved = within(
      within(canvasElement).getByRole('region', { name: 'Adorados em comum' }),
    )
    await expect(loved.getByText('Filme 5 (2014)')).toBeVisible()
    await expect(loved.getByText('Filme 6 (2015)')).not.toBeVisible()
    await userEvent.click(loved.getByText('Ver todos os 8'))
    await expect(loved.getByText('Filme 8 (2017)')).toBeVisible()
  },
}
