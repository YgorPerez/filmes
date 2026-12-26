import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import type { SeedLoaders } from '#/content/people'
import type { GridTile } from '#/platform/people'
import type { RequestOptions } from '#/platform/sessions'
import { SeedLine, useSeedGrid } from './adjust'
import type { ChosenFilm } from './film-lookup'
import farolPoster from './fixture-posters/tt9000101.svg?url'
import milagresPoster from './fixture-posters/tt9000601.svg?url'
import { NewSession } from './new-session'

// O que assistir? on the site (#3759): the Casa's chip among the people, the foot that says the request, and the
// covers that suggest a Parecido com. No server answers here, so the whole screen has no tiles and finds no name.

const person = (slug: string, name: string, owner = false) => ({
  person: slug,
  name,
  owner,
  ratings: 40,
})

const OPTIONS: RequestOptions = {
  people: [
    person('ana', 'Ana', true),
    person('iara', 'Iara'),
    person('teodoro', 'Teodoro'),
  ],
  moods: ['leve', 'tenso'],
  noMoods: [],
  presets: [],
  sliders: [],
  popularTags: [],
  households: [
    {
      household: 'casa-escala',
      name: 'Casa escala as dores',
      members: ['ana', 'iara', 'teodoro'],
      memberNames: ['Ana', 'Iara', 'Teodoro'],
      defaults: {},
      services: [],
    },
  ],
  today: null,
}

const meta = {
  title: 'Screens/O que assistir',
  component: NewSession,
  parameters: { layout: 'fullscreen' },
  args: {
    options: OPTIONS,
    attendees: ['ana', 'iara', 'teodoro'],
  },
} satisfies Meta<typeof NewSession>
export default meta
type Story = StoryObj<typeof meta>

/** The Casa's chip holds its icon and its name on one line, and the next
 * chips come after it. */
export const LongHouseholdName: Story = {
  play: async ({ canvasElement }) => {
    const chip = within(canvasElement).getByRole('button', {
      name: 'Casa escala as dores',
    })
    await expect(chip.scrollWidth).toBeLessThanOrEqual(chip.clientWidth)
    const words = document.createRange()
    words.selectNodeContents(chip)
    await expect(words.getClientRects()).toHaveLength(2)
    const line = chip.closest<HTMLElement>('div:not([role=group])')!
    const ana = within(line).getByText('Ana').closest('label')!
    await expect(ana.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      chip.getBoundingClientRect().right,
    )
  },
}

/** The titles a link brought, before their names come: counted, and never
 * by their codes. */
export const PicksWithNoNameYet: Story = {
  args: { similar: 'tt0944947,tt1520211' },
  play: async ({ canvasElement }) => {
    const foot = canvasElement.querySelector('[data-action-bar]')
    await waitFor(() =>
      expect(foot).toHaveTextContent('parecidos com 2 títulos'),
    )
    await expect(canvasElement).not.toHaveTextContent(/tt\d/u)
  },
}

const tile = (id: string, title: string, year: number): GridTile => ({
  id,
  title,
  year,
  poster: null,
  newToThem: false,
})

const TILES = [
  tile('tt9000101', 'O Farol de Areia', 2012),
  tile('tt9000102', 'Fronteira', 2008),
  tile('tt9000103', 'Ponte Aérea', 2016),
  tile('tt9000104', 'Maré Baixa', 2003),
  tile('tt9000105', 'Noite Curta', 2021),
]

const COVERS: Readonly<Record<string, string>> = {
  tt9000101: farolPoster,
  tt9000601: milagresPoster,
}

/** The covers come after the tiles, as the server sends them. */
const lateCovers = (): SeedLoaders => ({
  grid: async () => ({ tiles: TILES, maxPicks: 5 }),
  covers: async ({ films }) => {
    await new Promise((later) => setTimeout(later, 50))
    return Object.fromEntries(films.map((id) => [id, COVERS[id] ?? null]))
  },
  expand: async () => ({ tiles: [] }),
})

const PRESENT = ['ana']

function Suggested({ picked }: { picked: readonly ChosenFilm[] }) {
  const [loaders] = useState(lateCovers)
  const [chosen, setChosen] = useState(picked)
  const grid = useSeedGrid({
    attendees: PRESENT,
    chosen,
    take: (film) => setChosen((films) => [...films, film]),
    drop: (id) => setChosen((films) => films.filter((f) => f.id !== id)),
    loaders,
  })
  return (
    <div className="overflow-hidden p-gutter">
      <h2 className="mb-2 text-title-s">Parecido com</h2>
      <SeedLine grid={grid} chosen={chosen} />
    </div>
  )
}

const coverIn = (button: HTMLElement) => button.querySelector('img')

/** A pick of a kept draft that the suggestions do not have comes first, with
 * its cover, and its ring is whole at the page's edge. */
export const PickOutsideTheSuggestions: Story = {
  render: () => (
    <Suggested picked={[{ id: 'tt9000601', label: 'Pequenos Milagres' }]} />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const pick = await canvas.findByRole('button', {
      name: 'Pequenos Milagres',
    })
    await expect(pick).toHaveAttribute('aria-pressed', 'true')
    // Each cover shows as it comes, with nothing touched.
    await waitFor(() => expect(coverIn(pick)).toBeVisible())
    const farol = canvas.getByRole('button', {
      name: 'O Farol de Areia (2012)',
    })
    await waitFor(() => expect(coverIn(farol)).toBeVisible())
    // In line with the title, with the ring's 4px and its 2px gap in the
    // room of what scrolls.
    const { left } = pick.getBoundingClientRect()
    const title = canvas.getByRole('heading', { name: 'Parecido com' })
    await expect(left).toBe(title.getBoundingClientRect().left)
    const room = pick.closest('ul')!.parentElement!
    for (const box of [room, pick.closest('ul')!])
      await expect(left - box.getBoundingClientRect().left).toBeGreaterThan(5)
    await userEvent.click(farol)
    await expect(farol).toHaveAttribute('aria-pressed', 'true')
  },
}
