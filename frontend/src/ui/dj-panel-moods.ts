import type { PanelSlider } from '@filmes/engine'

// The Painel's words (#493). The sliders' names and steps come from the
// engine (`panelSliders`, `config/panel.toml`), never from here, but for
// the discovery's, said in films of the list (#1424).

export const DJ_PANEL = {
  title: 'Painel',
  lead: 'Empurra a ordem, nunca tira um filme.',
  /** The button by the Clima chips that opens the Painel (#933). */
  adjust: 'Ajustar o Painel',
  /** The mark under the default step. */
  defaultStep: 'padrão',
  /** Beside "Ajustar o Painel", and on the Cartaz's line, when everything
   * is at its default. */
  allDefault: 'tudo no padrão',
  /** What the summary line does, for the screen reader. */
  open: (summary: string) => `Painel: ${summary}. Abrir o Painel`,
  /** The line itself: "Painel: Até 1979" (#966). */
  summary: (summary: string) => `Painel: ${summary}`,
  done: 'Pronto',
  /** A step of Conhecido do gosto ↔ Descoberta in the list's films
   * (#1424): "Arriscar: 2 de 5 filmes". */
  risk: (bets: number, size: number) =>
    `Arriscar: ${bets} de ${size} ${size === 1 ? 'filme' : 'filmes'}`,
} as const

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
