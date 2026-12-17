import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ContinueRow } from './continue-row'
import type { HomeFilm } from './finder-home'

const length = 120 * 60_000

const unfinished: HomeFilm[] = [
  {
    id: 'tt0317248',
    title: 'Cidade de Deus',
    year: 2002,
    position: 48 * 60_000,
    lengthMs: length,
  },
  {
    id: 'tt9050701',
    title: 'Vila Serena',
    year: 2019,
    kind: 'show',
    position: 0,
    episode: { code: 'T2E5', episode: 'tt9050725' },
  },
  // Under 3%, past 95% and taken out: never in the row, as on the Finder.
  {
    id: 'tt0140888',
    title: 'Central do Brasil',
    year: 1998,
    position: 60_000,
    lengthMs: length,
  },
  {
    id: 'tt0091203',
    title: 'Eu Sei que Vou Te Amar',
    year: 1986,
    position: 118 * 60_000,
    lengthMs: length,
  },
  {
    id: 'tt0386030',
    title: 'Lavoura Arcaica',
    year: 2001,
    position: 60 * 60_000,
    lengthMs: length,
    dismissed: true,
  },
]

const meta = {
  title: 'Design system/Continuar assistindo',
  component: ContinueRow,
  parameters: { axe: true, tapTargets: true },
  args: {
    unfinished,
    href: (film: HomeFilm) =>
      (film.kind === 'show' ? '/serie/' : '/filme/') +
      film.id +
      (film.episode?.episode ? '#' + film.episode.episode : ''),
  },
} satisfies Meta<typeof ContinueRow>

export default meta
type Story = StoryObj<typeof meta>

/** The row the Finder would draw: the film at 40% and the series' next
 * episode, each card a link to its page. */
export const InProgress: Story = {
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('region', {
      name: 'Continuar assistindo',
    })
    const links = within(row).getAllByRole('link')
    await expect(links.map((l) => l.getAttribute('aria-label'))).toEqual([
      'Cidade de Deus (2002), visto 40%, continuar assistindo',
      'Vila Serena (2019), T2E5, continuar assistindo',
    ])
    await expect(links[0]).toHaveAttribute('href', '/filme/tt0317248')
    await expect(links[1]).toHaveAttribute('href', '/serie/tt9050701#tt9050725')
  },
}

/** Many titles: the arrows of the other shelves walk the row. */
export const Many: Story = {
  args: {
    unfinished: Array.from({ length: 12 }, (_, i) => ({
      ...unfinished[0]!,
      id: 'tt00000' + String(i).padStart(2, '0'),
      title: 'Filme ' + (i + 1),
      position: (10 + i * 5) * 60_000,
    })),
  },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByRole('region', {
      name: 'Continuar assistindo',
    })
    await expect(within(row).getAllByRole('link')).toHaveLength(12)
    await expect(
      await within(row).findByRole('button', {
        name: 'Próximos',
        hidden: true,
      }),
    ).toBeEnabled()
  },
}

/** Nothing in progress: no row at all. */
export const Nothing: Story = {
  args: { unfinished: unfinished.slice(2) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('region', {
        name: 'Continuar assistindo',
      }),
    ).toBeNull()
  },
}
