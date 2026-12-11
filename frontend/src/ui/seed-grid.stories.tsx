// The Grade de sementes (#499, map #455): poster tiles to pick "like
// tonight", the picks above, 3 similar tiles after each pick, at most 5.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import type { ChosenFilm } from './film-lookup'
import { SeedGrid, useSeedGrid } from './seed-grid'
import { SEED_GRID } from './seed-grid.copy'
import { GALLERY } from './gallery.copy'
import { SEED_LISTS, fixtureLoaders } from './seed-grid.fixture'

/** The grid with its picks held here, as the form holds "Parecido com". */
function Held({
  start = [],
  attendees = ['bruno', 'iara'],
  kind,
  waiting = false,
  filtered = false,
}: {
  start?: ChosenFilm[]
  attendees?: string[]
  kind?: 'film' | 'show'
  /** The grid never comes: its shape while it loads. */
  waiting?: boolean
  /** With the filter row, opening on Já vi, as Pedir filme has it. */
  filtered?: boolean
}) {
  const [chosen, setChosen] = useState<readonly ChosenFilm[]>(start)
  const [loaders] = useState(() =>
    waiting
      ? { ...fixtureLoaders(), grid: () => new Promise<never>(() => {}) }
      : fixtureLoaders(),
  )
  const grid = useSeedGrid({
    attendees,
    chosen,
    take: (film) => setChosen((now) => [...now, film]),
    drop: (id) => setChosen((now) => now.filter((f) => f.id !== id)),
    loaders,
    kind,
    ...(filtered && { startFilters: { seen: 'seen' as const } }),
  })
  return (
    <SeedGrid
      {...grid}
      chosen={chosen}
      lists={filtered ? SEED_LISTS : undefined}
    />
  )
}

const meta = {
  component: Held,
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

/** The tiles as they come, "novo pra vocês" under the unseen ones. */
export const Tiles: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('button', { name: /^O Farol de Areia/u }),
    ).toBeVisible()
  },
}

/** One Presente alone (#966): "novo pra você". */
export const Solo: Story = {
  args: { attendees: ['bruno'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      (await canvas.findAllByText(SEED_GRID.newTo(true)))[0],
    ).toBeVisible()
  },
}

/** A night of Séries de TV (#531): the tiles are shows. */
export const Shows: Story = {
  args: { kind: 'show' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('heading', { name: SEED_GRID.showTitle }),
    ).toBeVisible()
    await expect(
      await canvas.findByRole('button', { name: /^Vila Serena/u }),
    ).toBeVisible()
  },
}

/** A tap picks the tile, opens 3 after it and fills "Sua escolha". */
export const Picked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      await canvas.findByRole('button', { name: /^O Farol de Areia/u }),
    )
    await expect(canvas.getByText(SEED_GRID.chosen(1))).toBeVisible()
    await expect(
      await canvas.findByRole('button', { name: /^Aberto 1/u }),
    ).toBeVisible()
  },
}

/** At 5 picks the rest dim and the sentence says why. */
export const Full: Story = {
  args: {
    start: [
      { id: 'tt9000101', label: 'O Farol de Areia (2012)' },
      { id: 'tt9000102', label: 'Maré Baixa (2015)' },
      { id: 'tt9000601', label: 'Pequenos Milagres (2016)' },
      { id: 'tt9000701', label: 'Deserto Branco (2019)' },
      { id: 'tt9000801', label: 'A Ponte (2003)' },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(SEED_GRID.full(5))).toBeVisible()
    await expect(
      await canvas.findByRole('button', { name: /^Filme 1/u }),
    ).toHaveAttribute('aria-disabled', 'true')
  },
}

/** While the grid comes (#1237): a row of cover skeletons, the waiting
 * words only for the screen reader. */
export const Loading: Story = {
  args: { waiting: true },
  play: async ({ canvasElement }) => {
    const waiting = within(canvasElement).getByRole('status')
    await expect(waiting).toHaveTextContent(SEED_GRID.loading)
    await expect(waiting).toHaveClass('sr-only')
  },
}

/** No Presente checked yet: the grid asks for them. */
export const NoAttendees: Story = {
  args: { attendees: [] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(SEED_GRID.noAttendees),
    ).toBeVisible()
  },
}

/** Pedir filme's grid (#1582): Já vi, Gênero and Década over it on one
 * line, opening on the films the group has seen, and the line that says
 * so (#1646). */
export const Filtered: Story = {
  args: { filtered: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      await canvas.findByRole('button', { name: /^O Farol de Areia/u }),
    ).toBeVisible()
    const seen = canvas.getByRole('group', { name: SEED_GRID.seenLabel })
    await expect(
      within(seen).getByRole('link', { name: GALLERY.seenYes }),
    ).toHaveAttribute('aria-current', 'true')
    await expect(canvas.getByText(SEED_GRID.seenHint.seen)).toBeVisible()
    await userEvent.click(
      within(seen).getByRole('link', { name: GALLERY.seenNo }),
    )
    await expect(
      await canvas.findByRole('button', { name: /^Maré Baixa/u }),
    ).toBeVisible()
    await expect(canvas.getByText(SEED_GRID.seenHint.unseen)).toBeVisible()
  },
}
