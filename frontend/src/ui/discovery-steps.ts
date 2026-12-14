import type { PanelSlider } from '@filmes/engine'
import { DJ_PANEL } from './dj-panel-moods'

// The Painel's Conhecido do gosto ↔ Descoberta (#488) said in films of the
// list, not in a share (#1424): "Arriscar: 2 de 5 filmes", not "40% de
// apostas". The engine gives `round(share × films asked)` slots to the
// Apostas, the half up, and its default step keeps the one Aposta of
// always; the first step, none, keeps its own words.

/** How many films a Recomendação lists when the request does not say:
 * `[recommendation] size` of config/weights.toml. */
const DEFAULT_SIZE = 5

/** The films the form asks: its "Quantos filmes", or the default. */
export function listSizeOf(data: FormData | null): number {
  const asked = Number(data?.get('quantos'))
  return Number.isInteger(asked) && asked > 0 ? asked : DEFAULT_SIZE
}

/** The sliders with the discovery's steps said for a list of `size`. */
export function withListSize(
  sliders: readonly PanelSlider[],
  size: number,
): PanelSlider[] {
  return sliders.map((slider) =>
    slider.name !== 'discovery'
      ? slider
      : {
          ...slider,
          steps: slider.steps.map((step, i) => {
            if (step.value === 0) return step
            const bets =
              i + 1 === slider.defaultStep
                ? 1
                : Math.floor(step.value * size + 0.5)
            return { ...step, label: DJ_PANEL.risk(Math.min(bets, size), size) }
          }),
        },
  )
}
