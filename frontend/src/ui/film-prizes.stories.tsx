import {
  EVERY_PRIZE,
  SCORES,
  SOME_PRIZES,
} from '../../../packages/finder/story-prizes'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { dark, light } from './ds/theme-decorators'
import { TitlePrizes } from './film-prizes'

// "Prêmios e crítica" on a title's page (#4526): a seal for each prize or list, a meter for each critics' score, and what
// the page has when one of the two is missing.

const meta = {
  title: 'Title page/Prizes',
  component: TitlePrizes,
  decorators: [dark],
  args: { prizes: SOME_PRIZES, scores: SCORES },
  parameters: { axe: true },
} satisfies Meta<typeof TitlePrizes>
export default meta
type Story = StoryObj<typeof meta>

export const PrizesAndScores: Story = {
  play: async ({ canvasElement }) => {
    const strip = within(canvasElement).getByRole('region', {
      name: 'Prêmios e crítica',
    })
    const tiles = within(strip).getAllByRole('listitem')
    await expect(tiles.map((tile) => tile.innerText.split(/\n+/))).toEqual([
      ['Venceu', 'Palma de Ouro'],
      ['Indicação', 'Oscar de melhor filme internacional'],
      ['Lista', 'Criterion Collection'],
      ['93%', 'de 0 a 100%', 'Rotten Tomatoes'],
      ['8', 'de 0 a 100', 'Metacritic'],
    ])
  },
}

export const Light: Story = { decorators: [light] }

export const EverySeal: Story = { args: { prizes: EVERY_PRIZE } }

export const OnlyPrizes: Story = {
  args: { scores: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading')).toHaveTextContent(
      'Prêmios e listas',
    )
  },
}

export const OnlyScores: Story = {
  args: { prizes: [] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('heading')).toHaveTextContent('Crítica')
  },
}

export const Neither: Story = {
  args: { prizes: [], scores: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('heading')).toBeNull()
  },
}
