// The Painel (#493): the sliders the engine gives, the Clima chips, and
// the line above Recomendar that opens it (a sheet on a phone).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { DjPanel, DjSummary, usePanel } from './dj-panel'
import { DJ_PANEL } from './dj-panel.copy'
import { ERA, POPULARITY } from './dj-panel.fixture'
import { startingTags } from './tag-picker'
import { POPULAR_TAGS, searchFixtureTags } from './tag-picker.fixture'

const MOODS = ['leve', 'pra rir', 'tenso', 'conhecido', 'desconhecido']

/** The panel and its line, the state held here as the form holds it. */
function Held({
  panel,
  moods,
  tags,
}: {
  panel?: Record<string, number>
  moods?: string[]
  tags?: { tags?: string[]; onlyTags?: string[] }
}) {
  const sliders = [POPULARITY, ERA]
  const state = usePanel(sliders, panel, moods, () =>
    startingTags(tags ?? {}, POPULAR_TAGS),
  )
  const [checked, setChecked] = useState<readonly string[]>(moods ?? [])
  return (
    <form
      aria-label="Painel"
      onChange={(e) =>
        setChecked(new FormData(e.currentTarget).getAll('climas').map(String))
      }
      className="flex flex-col gap-lg pb-30"
    >
      <DjPanel
        id="painel"
        sliders={sliders}
        moods={MOODS}
        chosen={moods}
        tags={{ popular: POPULAR_TAGS, search: searchFixtureTags }}
        panel={state}
        live
      />
      <div className="sticky bottom-0 rounded-t-panel border border-rule bg-surface px-lg py-sm">
        <DjSummary
          panel="painel"
          sliders={sliders}
          steps={state.steps}
          moods={checked}
          tags={state.chips.chips}
          onOpen={state.onOpen}
        />
      </div>
    </form>
  )
}

const meta = {
  component: Held,
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

const line = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('link', { name: /^Painel:/u })

/** Everything at its default: the line says so; the line opens the panel
 * on a phone and points at it on a desktop. */
export const AllDefault: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(line(canvasElement)).toHaveTextContent(DJ_PANEL.allDefault)
    await userEvent.click(line(canvasElement))
    const slider = canvas.getByRole('slider', {
      name: 'Conhecido ↔ Desconhecido',
    })
    await expect(slider).toBeVisible()
    await expect(slider).toHaveAttribute('aria-valuetext', 'Tanto faz')
  },
}

/** Moved off the default and a Clima picked: the line lists only those. */
export const Moved: Story = {
  args: { panel: { popularity: 4, era: 4 }, moods: ['leve'] },
  play: async ({ canvasElement }) => {
    await expect(line(canvasElement)).toHaveTextContent(
      'Desconhecido · Clássico · leve',
    )
  },
}

/** The two-ended chip: desconhecido moves the slider to its end. */
export const TwoEnded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(line(canvasElement))
    await userEvent.click(canvas.getByRole('button', { name: 'desconhecido' }))
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ↔ Desconhecido' }),
    ).toHaveAttribute('aria-valuetext', 'Desconhecido')
    await expect(line(canvasElement)).toHaveTextContent('Desconhecido')
  },
}

/** Tags picked (#588): the line lists them, a "só" one as "só X". */
export const WithTags: Story = {
  args: { tags: { tags: ['heist'], onlyTags: ['time loop'] } },
  play: async ({ canvasElement }) => {
    await expect(line(canvasElement)).toHaveTextContent(
      'assalto · só time loop',
    )
  },
}
