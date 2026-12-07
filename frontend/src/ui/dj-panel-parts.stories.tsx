// The Painel's sliders as the Cartaz and the Casa's Padrões show them too
// (#495, #933): words only, the ends' words whole and the default marked
// where its step sits, the same on a slider whose default is an end.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { DjSummary, SliderRow } from './dj-panel-parts'
import { DJ_PANEL } from './dj-panel.copy'
import { ERA, POPULARITY, VARIETY } from './dj-panel.fixture'

const SLIDERS = [POPULARITY, ERA, VARIETY]

/** The sliders and the Cartaz's line, the steps held here. */
function Sliders({ panel }: { panel?: Record<string, number> }) {
  const [steps, setSteps] = useState<Record<string, number>>(() => ({
    ...panel,
  }))
  return (
    <div className="flex max-w-[390px] flex-col gap-xl">
      <DjSummary panel="painel" sliders={SLIDERS} steps={steps} moods={[]} />
      {SLIDERS.map((slider) => (
        <SliderRow
          key={slider.name}
          slider={slider}
          step={steps[slider.name] ?? slider.defaultStep}
          form={false}
          onStep={(name, step) => setSteps((now) => ({ ...now, [name]: step }))}
        />
      ))}
    </div>
  )
}

const meta = { component: Sliders } satisfies Meta<typeof Sliders>

export default meta

type Story = StoryObj<typeof meta>

/** Every slider at its default: each says "padrão", none a number. */
export const AtDefault: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('slider', { name: 'Parecidos entre si ou Variados' }),
    ).toHaveAttribute('aria-valuetext', `Tanto faz, ${DJ_PANEL.defaultStep}`)
    await expect(canvas.queryByText(/[+−]\d/u)).toBeNull()
  },
}

/** Off the default: the line on top lists the steps moved, and the ink
 * runs from the default's step to the chosen one, not from the left
 * (#971). */
export const Moved: Story = {
  args: { panel: { popularity: 5, era: 1, variety: 3 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: /^Painel:/u }),
    ).toHaveTextContent('Painel: Bem desconhecido · Bem novo · Variados')
    const fill = (name: string) => {
      const { style } = canvas.getByRole('slider', { name })
      return [
        style.getPropertyValue('--fill-from'),
        style.getPropertyValue('--fill-to'),
      ]
    }
    await expect(fill('Conhecido ou Desconhecido')).toEqual(['0.5', '1'])
    await expect(fill('Novo ou Clássico')).toEqual(['0', '0.5'])
  },
}
