// The tag picker's words (#588). The tags' names and pt-BR labels come
// from the engine (`searchTags`, `popularTags`), never from here.

export const TAG_PICKER = {
  label: 'Subgênero ou tag',
  placeholder: 'assalto, loop temporal, distopia…',
  hint: 'Puxa a ordem. Para ficar só com uma tag, ou tirar uma, use os Filtros.',
  popular: 'Populares',
  searching: 'buscando…',
  none: 'Nenhuma tag com esse nome.',
  short: 'Digite pelo menos 2 letras.',
  failed: 'Não deu para buscar as tags agora. Tente de novo daqui a pouco.',
  add: (label: string) => `Pôr ${label}`,
  remove: (label: string) => `Tirar ${label}`,
} as const
