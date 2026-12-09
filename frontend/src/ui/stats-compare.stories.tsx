// The taste comparison of two Pessoas (#622): close tastes, too few Notas
// in common, from Meu gosto, and the engine out.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { CompareScreen } from './stats-compare'
import { CLOSE, FEW } from './stats-compare.fixture'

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
    const genres = within(region('Gêneros'))
    await expect(
      items(genres.getByRole('list', { name: 'Gêneros de Bruno' })),
    ).toEqual(['Drama120', 'Comédia48', 'Suspense30'])
    await expect(
      items(genres.getByRole('list', { name: 'Gêneros de Quim' })),
    ).toEqual(['Comédia9', 'Drama6'])
    await expect(
      within(region('Diretores')).getByText('Nada de Quim aqui ainda.'),
    ).toBeVisible()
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
    const region = (name: string) => canvas.getByRole('region', { name })
    await expect(canvas.getByRole('link', { name: 'Bruno' })).toHaveAttribute(
      'href',
      '/meu-gosto',
    )
    await expect(canvas.getAllByText('–')[0]?.nextSibling?.textContent).toBe(
      'de acordo a partir de 10 filmes com nota em comum',
    )
    await expect(
      within(region('Onde mais discordam')).getByText(
        'Aparece a partir de 10 filmes com nota em comum.',
      ),
    ).toBeVisible()
    await expect(
      within(region('Adorados em comum')).getByText(
        'Ainda nenhum filme com nota alta em comum.',
      ),
    ).toBeVisible()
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
