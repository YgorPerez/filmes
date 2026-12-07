import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Button } from './button'
import { FilmRow, FilmRowSkeleton } from './film-row'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Film row',
  parameters: { axe: true, tapTargets: true },
  component: FilmRow,
  args: {
    title: 'Central do Brasil',
    facts: '1998 · Walter Salles · 1h 53',
    reason: 'Deu 10 de 10 a Ainda Estou Aqui (2024), também de Walter Salles.',
    predicted: 8.4,
    href: '#filme',
  },
  decorators: [light],
} satisfies Meta<typeof FilmRow>

export default meta

type Story = StoryObj<typeof meta>

/** The whole row opens the film. */
export const Link: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('link')).toHaveTextContent(
      'Central do Brasil',
    )
  },
}

/** An action at the end, in place of the chevron. */
export const WithAction: Story = {
  args: { end: <Button variant="secondary">Já vi</Button>, predicted: null },
}

export const NoLink: Story = { args: { href: undefined, reason: undefined } }

export const ListDark: Story = {
  decorators: [dark],
  render: (args) => (
    <div className="divide-y divide-line">
      <FilmRow {...args} />
      <FilmRowSkeleton reason />
      <FilmRowSkeleton />
    </div>
  ),
}
