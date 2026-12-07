// The Painel (#493): the sliders the engine gives, in words with the
// default marked (#933), the tag picker and the Grade de sementes, and
// "Ajustar o Painel", which opens it (a sheet on a phone, Pronto at its
// foot).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { DjPanel, PanelButton, usePanel } from './dj-panel'
import { DJ_PANEL } from './dj-panel.copy'
import { ERA, POPULARITY, DISCOVERY } from './dj-panel.fixture'
import type { ChosenFilm } from './film-lookup'
import { movedSteps } from './preset-summary'
import { SEED_GRID } from './seed-grid.copy'
import { SeedGrid, useSeedGrid } from './seed-grid'
import { fixtureLoaders } from './seed-grid.fixture'
import { startingTags, tagsSummary } from './tag-chips'
import { POPULAR_TAGS, searchFixtureTags } from './tag-picker.fixture'

/** The panel and its button, the state held here as the form holds it. */
function Held({
  panel,
  moods,
  tags,
}: {
  panel?: Record<string, number>
  moods?: string[]
  tags?: { tags?: string[]; onlyTags?: string[] }
}) {
  const [similar, setSimilar] = useState<readonly ChosenFilm[]>([])
  const [loaders] = useState(fixtureLoaders)
  const grid = useSeedGrid({
    attendees: ['bruno'],
    chosen: similar,
    take: (film) => setSimilar((now) => [...now, film]),
    drop: (id) => setSimilar((now) => now.filter((f) => f.id !== id)),
    loaders,
  })
  const sliders = [POPULARITY, ERA, DISCOVERY]
  const state = usePanel(sliders, panel, moods, () =>
    startingTags(tags ?? {}, POPULAR_TAGS),
  )
  const names = similar.map((film) => film.label ?? film.id)
  return (
    <form aria-label="Painel" className="flex flex-col gap-lg pb-30">
      <PanelButton
        panel="painel"
        summary={[
          ...movedSteps(sliders, state.steps),
          ...tagsSummary(state.chips.chips),
          ...(names.length > 0 ? [SEED_GRID.summary(names)] : []),
        ]}
        onOpen={state.onOpen}
      />
      <DjPanel
        id="painel"
        sliders={sliders}
        tags={{ popular: POPULAR_TAGS, search: searchFixtureTags }}
        panel={state}
        live
        seeds={<SeedGrid {...grid} chosen={similar} />}
      />
    </form>
  )
}

const meta = {
  component: Held,
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

const button = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('link', { name: DJ_PANEL.adjust })

const summary = (canvasElement: HTMLElement) =>
  button(canvasElement).nextElementSibling

/** Everything at its default: the button says so; it opens the panel on a
 * phone and points at it on a desktop. Words only, never the engine's
 * numbers, and Pronto closes the sheet (#933). */
export const AllDefault: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(summary(canvasElement)).toHaveTextContent(DJ_PANEL.allDefault)
    await userEvent.click(button(canvasElement))
    const slider = canvas.getByRole('slider', {
      name: 'Conhecido ou Desconhecido',
    })
    await expect(slider).toBeVisible()
    await expect(slider).toHaveAttribute(
      'aria-valuetext',
      `Tanto faz, ${DJ_PANEL.defaultStep}`,
    )
    await expect(canvas.queryByText(/[+−]\d/u)).toBeNull()
  },
}

/** Moved off the default: the button's line lists only those. */
export const Moved: Story = {
  args: { panel: { popularity: 4, era: 4 } },
  play: async ({ canvasElement }) => {
    await expect(summary(canvasElement)).toHaveTextContent(
      'Desconhecido · Clássico',
    )
  },
}

/** A Clima that is a step of a slider is no chip (#933): it puts the
 * slider at that step. */
export const MoodAsStep: Story = {
  args: { moods: ['desconhecido'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('button', { name: 'desconhecido' }),
    ).toBeNull()
    await userEvent.click(button(canvasElement))
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ou Desconhecido' }),
    ).toHaveAttribute('aria-valuetext', 'Desconhecido')
  },
}

/** Tags picked (#588): the line lists them, a "só" one as "só X". */
export const WithTags: Story = {
  args: { tags: { tags: ['heist'], onlyTags: ['time loop'] } },
  play: async ({ canvasElement }) => {
    await expect(summary(canvasElement)).toHaveTextContent(
      'assalto · só time loop',
    )
  },
}

/** Films picked in the Grade de sementes (#499): the line names them. */
export const WithSeeds: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(button(canvasElement))
    await userEvent.click(
      await canvas.findByRole('button', { name: /^O Farol de Areia/u }),
    )
    await userEvent.click(canvas.getByRole('button', { name: /^Maré Baixa/u }))
    await expect(summary(canvasElement)).toHaveTextContent(
      'parecidos com O Farol de Areia (2012) e Maré Baixa (2015)',
    )
  },
}
