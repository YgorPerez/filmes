import type { PanelSlider } from '@filmes/engine'

// The Painel's sliders as `config/panel.toml` gives them (#481), for the
// tests and the stories: the popularity one, and a second to show more
// than one.

export const POPULARITY: PanelSlider = {
  name: 'popularity',
  label: 'Conhecido ↔ Desconhecido',
  defaultStep: 3,
  steps: [
    { step: 1, label: 'bem conhecido', value: 2 },
    { step: 2, label: 'conhecido', value: 1 },
    { step: 3, label: 'tanto faz', value: 0 },
    { step: 4, label: 'desconhecido', value: -1 },
    { step: 5, label: 'bem desconhecido', value: -2 },
  ],
}

/** A slider the engine may add later (#486): the UI shows it unchanged. */
export const ERA = {
  name: 'era',
  label: 'Novo ↔ Clássico',
  defaultStep: 3,
  steps: [
    { step: 1, label: 'bem novo', value: 0.2 },
    { step: 2, label: 'novo', value: 0.1 },
    { step: 3, label: 'tanto faz', value: 0 },
    { step: 4, label: 'clássico', value: 0.1 },
    { step: 5, label: 'bem clássico', value: 0.2 },
  ],
} as unknown as PanelSlider

/** A slider whose default is an end step (#491, the Variados): the
 * engine's sliders may have the default anywhere. */
export const VARIETY = {
  name: 'variety',
  label: 'Parecidos entre si ↔ Variados',
  defaultStep: 1,
  steps: [
    { step: 1, label: 'tanto faz', value: 1 },
    { step: 2, label: 'um pouco variados', value: 0.95 },
    { step: 3, label: 'variados', value: 0.9 },
    { step: 4, label: 'bem variados', value: 0.85 },
    { step: 5, label: 'o mais variado possível', value: 0.8 },
  ],
} as unknown as PanelSlider
