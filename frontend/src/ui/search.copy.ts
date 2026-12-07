// The words of the top bar's search box and of `/buscar` (#476).

export const SEARCH = {
  label: 'Buscar filmes, séries e pessoas',
  placeholder: 'Buscar',
  /** The key that brings the box from anywhere on the page. */
  shortcut: 'Atalho: tecla /',
  list: 'Sugestões',
  all: (query: string) => `Ver tudo para “${query}”`,
  title: 'Buscar',
  submit: 'Buscar',
  fieldPlaceholder: 'Filme, série ou pessoa',
  emptyTitle: 'O que você procura?',
  empty: 'Escreva um título ou um nome para buscar.',
  noneHint: 'Confira a grafia, ou busque por outro título ou nome.',
  results: (query: string) => `Resultado para “${query}”`,
  /** The last searches and opened films, with the box empty (#659). */
  recent: {
    list: 'Buscas recentes',
    clear: 'Limpar',
  },
} as const
