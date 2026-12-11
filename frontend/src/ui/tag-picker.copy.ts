// The tag picker's words (#588). The tags' names and pt-BR labels come
// from the engine (`searchTags`, `popularTags`), never from here.

export const TAG_PICKER = {
  label: 'Subgênero ou tag',
  placeholder: 'assalto, loop temporal, distopia…',
  /** Under the field: what a tag picked here does. */
  hint: 'Puxa a ordem.',
  /** In Pedir filme's Tags step (#1556), over the Tag group of the list
   * filters, which keeps only a tag or takes one out. */
  stepHint:
    'Puxa a ordem. Para ficar só com uma tag, ou tirar uma, toque nela em Tag, logo abaixo.',
  popular: 'Populares',
  searching: 'buscando…',
  none: 'Nenhuma tag com esse nome.',
  short: 'Digite pelo menos 2 letras.',
  failed: 'Não deu para buscar as tags agora. Tente de novo daqui a pouco.',
  add: (label: string) => `Pôr ${label}`,
  remove: (label: string) => `Tirar ${label}`,
} as const
