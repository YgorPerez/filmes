import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farolBackdrop from '../fixture-posters/tt9000101-backdrop.svg?url'
import { FinderHero, FinderHeroSkeleton } from './finder-hero'
import { dark, light } from './theme-decorators'

// The hero in Início's column (#2830). The Casa's, from edge to edge, is in
// `finder-home.stories.tsx`.

const meta = {
  title: 'Design system/Finder hero',
  component: FinderHero,
  parameters: { axe: true, tapTargets: true },
  decorators: [dark],
  args: {
    frame: 'column',
    title: 'Para você',
    film: {
      id: 'tt9000101',
      title: 'O Farol de Areia',
      year: 2012,
      runtimeMinutes: 104,
      imdbRating: 7.6,
      backdrop: farolBackdrop,
      synopsis:
        'Numa praia do litoral cearense, a faroleira Ilda percebe que a luz do farol apaga sempre na mesma hora, e só ela parece notar.',
    },
    href: '/filme/tt9000101#continuar',
  },
} satisfies Meta<typeof FinderHero>

export default meta
type Story = StoryObj<typeof meta>

export const Column: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Assistir' }),
    ).toHaveClass('bg-brand')
  },
}

export const ColumnLight: Story = { decorators: [light] }

/** Beside the first visit's guide, which has the velvet (#2731). */
export const Secondary: Story = {
  args: { primary: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Assistir' }),
    ).not.toHaveClass('bg-brand')
  },
}

/** While the film is chosen: the same box. */
export const Loading: Story = { render: () => <FinderHeroSkeleton /> }
