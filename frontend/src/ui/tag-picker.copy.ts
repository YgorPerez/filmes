// The tag picker's words (#588). The tags' names and pt-BR labels come
// from the engine (`searchTags`, `popularTags`), never from here.

export const TAG_PICKER = {
  label: 'Subgênero ou tag',
  placeholder: 'assalto, loop temporal, distopia…',
  hint: 'Puxa a ordem; com “só”, ficam só os filmes dela.',
  popular: 'Populares',
  searching: 'buscando…',
  none: 'Nenhuma tag com esse nome.',
  short: 'Digite pelo menos 2 letras.',
  failed: 'A busca de tags não respondeu. Tente de novo.',
  pull: 'puxa',
  only: 'só',
  /** The summary line's item for a "só" chip. */
  onlyItem: (label: string) => `só ${label}`,
  add: (label: string) => `Pôr ${label}`,
  remove: (label: string) => `Tirar ${label}`,
  mode: (label: string) => `Como ${label} pesa`,
} as const
