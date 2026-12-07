import type { PanelSlider } from '@filmes/engine'

/** The step whose label is the Clima `mood`, if a slider has one. */
export const stepOfMood = (sliders: readonly PanelSlider[], mood: string) => {
  for (const slider of sliders) {
    const at = slider.steps.find((s) => s.label === mood)
    if (at) return { slider: slider.name, step: at.step }
  }
  return null
}

/** The Climas the chips show: every one but those a slider has as a
 * step. */
export const chipMoods = (
  sliders: readonly PanelSlider[],
  moods: readonly string[],
) => moods.filter((mood) => stepOfMood(sliders, mood) === null)
