// The Painel's words (#493). The sliders' names and steps come from the
// engine (`panelSliders`, `config/panel.toml`), never from here.

export const DJ_PANEL = {
  title: 'Painel',
  lead: 'Empurra a ordem, nunca tira um filme.',
  moods: 'Clima',
  /** The mark under the default step. */
  defaultStep: 'padrão',
  /** The summary line when everything is at its default. */
  allDefault: 'Tudo no padrão',
  /** What the summary line does, for the screen reader. */
  open: (summary: string) => `Painel: ${summary}. Abrir o Painel`,
  done: 'Pronto',
} as const
