import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PosterCard } from './poster-card'
import { SAMPLE_FILMS } from './sample-films'
import { ShelfItem, ShelfRow, ShelfRowSkeleton } from './shelf-row'
import { dark, light } from './theme-decorators'

function Shelf() {
  return (
    <ShelfRow title="Para você">
      {SAMPLE_FILMS.slice(0, 6).map((film) => (
        <ShelfItem key={film.id}>
          <PosterCard film={film} href={`#${film.id}`} />
        </ShelfItem>
      ))}
    </ShelfRow>
  )
}

const meta = {
  title: 'Design system/Shelf row',
  component: Shelf,
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
} satisfies Meta<typeof Shelf>

export default meta

type Story = StoryObj<typeof meta>

/** The shelf is a titled list of links, one card each. */
export const Row: Story = {
  play: async ({ canvasElement }) => {
    const shelf = within(canvasElement).getByRole('region', {
      name: 'Para você',
    })
    await expect(within(shelf).getAllByRole('link')).toHaveLength(6)
  },
}

export const Dark: Story = { decorators: [dark] }

export const Loading: Story = { render: () => <ShelfRowSkeleton /> }
